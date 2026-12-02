import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  GeneratedRfqRef,
  PaginatedResult,
  ReorderingRuleDto,
  ReplenishmentSuggestionDto,
  RunReplenishmentResultDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { PurchaseService } from '../purchase/purchase.service';
import type { InventoryActor } from './inventory-access';
import { toBaseQuantity } from './inventory.constants';
import { assertOwned } from '../../core/commercial/ownership';
import {
  CreateReorderingRuleDto,
  QueryReorderingRulesDto,
  RunReplenishmentDto,
  UpdateReorderingRuleDto,
} from './dto/inventory.dto';

const ZERO = new Prisma.Decimal(0);

const ruleInclude = {
  product: {
    select: {
      name: true,
      internalReference: true,
      productType: true,
      purchasePrice: true,
      purchaseTaxCodeId: true,
      baseUomId: true,
      baseUom: { select: { symbol: true } },
    },
  },
  location: { select: { name: true, code: true, warehouseId: true } },
  warehouse: { select: { name: true, code: true } },
  vendor: { select: { name: true } },
} satisfies Prisma.ReorderingRuleInclude;

type RuleWithRelations = Prisma.ReorderingRuleGetPayload<{ include: typeof ruleInclude }>;

@Injectable()
export class ReorderingRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerRepository,
    private readonly purchaseService: PurchaseService,
  ) {}

  async findAll(actor: InventoryActor, q: QueryReorderingRulesDto): Promise<PaginatedResult<ReorderingRuleDto>> {
    const { tenantId, companyId } = actor;
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;

    const where: Prisma.ReorderingRuleWhereInput = {
      tenantId,
      companyId,
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.locationId ? { locationId: q.locationId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search
        ? {
            OR: [
              { product: { name: { contains: q.search, mode: 'insensitive' } } },
              { product: { internalReference: { contains: q.search, mode: 'insensitive' } } },
              { location: { code: { contains: q.search, mode: 'insensitive' } } },
              { vendor: { name: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.reorderingRule.count({ where }),
      this.prisma.reorderingRule.findMany({
        where,
        include: ruleInclude,
        orderBy: [{ product: { name: 'asc' } }, { location: { code: 'asc' } }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    if (rows.length === 0) {
      return { items: [], total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
    }

    const items = await Promise.all(rows.map((r) => this.mapRuleDto(r, companyId)));
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findById(actor: InventoryActor, id: string): Promise<ReorderingRuleDto> {
    const { tenantId, companyId } = actor;
    const rule = await this.prisma.reorderingRule.findFirst({
      where: { id, tenantId, companyId },
      include: ruleInclude,
    });
    if (!rule) {
      throw new NotFoundException(`Reordering rule "${id}" was not found.`);
    }
    return this.mapRuleDto(rule, companyId);
  }

  async create(actor: InventoryActor, dto: CreateReorderingRuleDto): Promise<ReorderingRuleDto> {
    const { tenantId, companyId, userId } = actor;

    const minDecimal = new Prisma.Decimal(dto.minQuantity);
    const maxDecimal = new Prisma.Decimal(dto.maxQuantity);
    if (minDecimal.gt(maxDecimal)) {
      throw new BadRequestException('Minimum quantity cannot be greater than maximum quantity');
    }

    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId, companyId, isActive: true },
      select: { id: true, name: true, productType: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found or inactive');
    }
    if (product.productType !== 'GOODS') {
      throw new BadRequestException(`Product "${product.name}" is a service and cannot have stock reordering rules.`);
    }

    const location = await this.prisma.stockLocation.findFirst({
      where: { id: dto.locationId, tenantId, companyId, isActive: true },
      select: { id: true, type: true, warehouseId: true },
    });
    if (!location || location.type !== 'INTERNAL') {
      throw new BadRequestException('Location must be an active internal stock location of this company');
    }

    const existing = await this.prisma.reorderingRule.findUnique({
      where: {
        companyId_productId_locationId: {
          companyId,
          productId: dto.productId,
          locationId: dto.locationId,
        },
      },
    });
    if (existing) {
      throw new ConflictException('A reordering rule already exists for this product at this location.');
    }

    await assertOwned(this.prisma, { tenantId, companyId }, { warehouse: [dto.warehouseId] });
    let warehouseId = dto.warehouseId ?? location.warehouseId ?? null;
    if (dto.vendorId) {
      const vendor = await this.prisma.contact.findFirst({
        where: { id: dto.vendorId, tenantId, companyId, isActive: true },
        select: { id: true },
      });
      if (!vendor) {
        throw new BadRequestException('Preferred vendor not found or inactive');
      }
    }

    const created = await this.prisma.reorderingRule.create({
      data: {
        tenantId,
        companyId,
        productId: dto.productId,
        locationId: dto.locationId,
        warehouseId,
        vendorId: dto.vendorId ?? null,
        minQuantity: minDecimal,
        maxQuantity: maxDecimal,
        multipleQuantity: new Prisma.Decimal(dto.multipleQuantity ?? 1),
        leadTimeDays: dto.leadTimeDays ?? 0,
        isActive: true,
      },
      include: ruleInclude,
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.reordering_rule.created',
      entity: 'ReorderingRule',
      entityId: created.id,
      payload: { productId: created.productId, min: dto.minQuantity, max: dto.maxQuantity },
    });

    return this.mapRuleDto(created, companyId);
  }

  async update(actor: InventoryActor, id: string, dto: UpdateReorderingRuleDto): Promise<ReorderingRuleDto> {
    const { tenantId, companyId, userId } = actor;

    const existing = await this.prisma.reorderingRule.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Reordering rule "${id}" was not found.`);
    }

    const minDecimal = dto.minQuantity !== undefined ? new Prisma.Decimal(dto.minQuantity) : existing.minQuantity;
    const maxDecimal = dto.maxQuantity !== undefined ? new Prisma.Decimal(dto.maxQuantity) : existing.maxQuantity;
    if (minDecimal.gt(maxDecimal)) {
      throw new BadRequestException('Minimum quantity cannot be greater than maximum quantity');
    }

    if (dto.vendorId) {
      const vendor = await this.prisma.contact.findFirst({
        where: { id: dto.vendorId, tenantId, companyId, isActive: true },
        select: { id: true },
      });
      if (!vendor) {
        throw new BadRequestException('Preferred vendor not found or inactive');
      }
    }

    const updated = await this.prisma.reorderingRule.update({
      where: { id },
      data: {
        vendorId: dto.vendorId !== undefined ? dto.vendorId : undefined,
        minQuantity: dto.minQuantity !== undefined ? minDecimal : undefined,
        maxQuantity: dto.maxQuantity !== undefined ? maxDecimal : undefined,
        multipleQuantity: dto.multipleQuantity !== undefined ? new Prisma.Decimal(dto.multipleQuantity) : undefined,
        leadTimeDays: dto.leadTimeDays !== undefined ? dto.leadTimeDays : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
      },
      include: ruleInclude,
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.reordering_rule.updated',
      entity: 'ReorderingRule',
      entityId: id,
      payload: { min: updated.minQuantity.toString(), max: updated.maxQuantity.toString() },
    });

    return this.mapRuleDto(updated, companyId);
  }

  async remove(actor: InventoryActor, id: string): Promise<{ success: boolean; message: string }> {
    const { tenantId, companyId, userId } = actor;

    const existing = await this.prisma.reorderingRule.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Reordering rule "${id}" was not found.`);
    }

    await this.prisma.reorderingRule.delete({ where: { id } });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.reordering_rule.deleted',
      entity: 'ReorderingRule',
      entityId: id,
    });

    return { success: true, message: 'Reordering rule deleted.' };
  }

  async getReplenishmentSuggestions(actor: InventoryActor): Promise<ReplenishmentSuggestionDto[]> {
    const { tenantId, companyId } = actor;

    const rules = await this.prisma.reorderingRule.findMany({
      where: { tenantId, companyId, isActive: true },
      include: ruleInclude,
      orderBy: [{ product: { name: 'asc' } }, { location: { code: 'asc' } }],
    });

    if (rules.length === 0) return [];

    const suggestions: ReplenishmentSuggestionDto[] = [];

    for (const rule of rules) {
      const stock = await this.calculateStockMetrics(rule, companyId);
      if (stock.forecasted.lt(rule.minQuantity)) {
        const deficiency = rule.maxQuantity.sub(stock.forecasted);
        const multiple = rule.multipleQuantity.gt(0) ? rule.multipleQuantity : new Prisma.Decimal(1);
        const batches = Math.ceil(Number(deficiency.div(multiple)));
        const toOrder = multiple.mul(Math.max(1, batches));

        suggestions.push({
          ruleId: rule.id,
          productId: rule.productId,
          productName: rule.product.name,
          productSku: rule.product.internalReference,
          baseUomSymbol: rule.product.baseUom.symbol,
          locationId: rule.locationId,
          locationCode: rule.location.code,
          warehouseId: rule.warehouseId,
          warehouseCode: rule.warehouse?.code ?? null,
          vendorId: rule.vendorId,
          vendorName: rule.vendor?.name ?? null,
          minQuantity: rule.minQuantity.toString(),
          maxQuantity: rule.maxQuantity.toString(),
          multipleQuantity: rule.multipleQuantity.toString(),
          leadTimeDays: rule.leadTimeDays,
          onHandQuantity: stock.onHand.toString(),
          reservedQuantity: stock.reserved.toString(),
          incomingQuantity: stock.incoming.toString(),
          forecastedQuantity: stock.forecasted.toString(),
          toOrderQuantity: toOrder.toString(),
        });
      }
    }

    return suggestions;
  }

  async runReplenishment(actor: InventoryActor, dto: RunReplenishmentDto): Promise<RunReplenishmentResultDto> {
    const { tenantId, companyId, userId } = actor;

    const ruleIds = dto.items.map((i) => i.ruleId);
    const rules = await this.prisma.reorderingRule.findMany({
      where: { id: { in: ruleIds }, tenantId, companyId, isActive: true },
      include: ruleInclude,
    });

    const ruleMap = new Map(rules.map((r) => [r.id, r]));

    // One RFQ per vendor and receiving warehouse: the goods of a rule are received where the rule stocks them
    const vendorGroups = new Map<string, { vendorId: string; warehouseId: string | null; items: Array<{ rule: RuleWithRelations; quantity: number }> }>();

    for (const item of dto.items) {
      const rule = ruleMap.get(item.ruleId);
      if (!rule) continue;

      const vendorId = item.vendorId || rule.vendorId;
      if (!vendorId) {
        throw new BadRequestException(
          `Product "${rule.product.name}" has no vendor assigned. Please specify a vendor before ordering replenishment.`,
        );
      }

      let qty = item.quantity ? Number(item.quantity) : undefined;
      if (!qty || qty <= 0) {
        const stock = await this.calculateStockMetrics(rule, companyId);
        const deficiency = rule.maxQuantity.sub(stock.forecasted);
        const multiple = rule.multipleQuantity.gt(0) ? rule.multipleQuantity : new Prisma.Decimal(1);
        const batches = Math.ceil(Number(deficiency.div(multiple)));
        qty = Number(multiple.mul(Math.max(1, batches)));
      }

      const warehouseId = rule.warehouseId ?? rule.location.warehouseId ?? null;
      const key = `${vendorId}|${warehouseId ?? ''}`;
      const group = vendorGroups.get(key) ?? { vendorId, warehouseId, items: [] };
      group.items.push({ rule, quantity: qty });
      vendorGroups.set(key, group);
    }

    const generatedRfqs: GeneratedRfqRef[] = [];

    for (const { vendorId, warehouseId, items } of vendorGroups.values()) {
      const vendor = await this.prisma.contact.findFirst({
        where: { id: vendorId, tenantId, companyId },
        select: { id: true, name: true },
      });
      if (!vendor) continue;

      let maxLeadTimeDays = 0;
      const orderLines = await Promise.all(
        items.map(async (it) => {
          const suggested = await this.purchaseService.getSuggestedVendorPrice(
            tenantId,
            companyId,
            vendor.id,
            it.rule.productId,
            it.quantity,
            { uomId: it.rule.product.baseUomId },
          );
          const leadTimeDays = suggested?.leadTimeDays ?? it.rule.leadTimeDays ?? 1;
          if (leadTimeDays > maxLeadTimeDays) maxLeadTimeDays = leadTimeDays;
          return {
            productId: it.rule.productId,
            uomId: it.rule.product.baseUomId,
            quantity: it.quantity,
            unitPrice: suggested ? Number(suggested.unitPrice) : Number(it.rule.product.purchasePrice ?? 0),
            discountPercent: 0,
            leadTimeDays,
            taxCodeId: it.rule.product.purchaseTaxCodeId ?? null,
          };
        }),
      );

      const expectedArrivalDate =
        maxLeadTimeDays > 0 ? new Date(Date.now() + maxLeadTimeDays * 86_400_000).toISOString() : undefined;

      const po = await this.purchaseService.createOrder(tenantId, companyId, userId || '', {
        vendorId: vendor.id,
        vendorReference: 'Replenishment / Min-Max Rule',
        expectedArrivalDate,
        warehouseId,
        lines: orderLines,
      });

      generatedRfqs.push({
        purchaseOrderId: po.id,
        documentNumber: po.documentNumber,
        vendorName: vendor.name,
        itemCount: orderLines.length,
      });
    }

    return { generatedRfqs };
  }

  // -------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------

  private async calculateStockMetrics(
    rule: { productId: string; locationId: string; warehouseId?: string | null },
    companyId: string,
  ): Promise<{ onHand: Prisma.Decimal; reserved: Prisma.Decimal; incoming: Prisma.Decimal; forecasted: Prisma.Decimal }> {
    const onHandMap = await this.ledger.onHandAtLocation(this.prisma, companyId, rule.locationId, [rule.productId]);
    const onHand = onHandMap.get(rule.productId) ?? ZERO;

    const reservedMap = await this.ledger.reservedAtLocation(this.prisma, companyId, rule.locationId, [rule.productId]);
    const reserved = reservedMap.get(rule.productId) ?? ZERO;

    // Every quantity below is turned into the product's base unit first: a line in dozens is not the same as one in pieces
    const inBase = (quantity: Prisma.Decimal, lineFactor: Prisma.Decimal, baseFactor: Prisma.Decimal) => toBaseQuantity(quantity, lineFactor, baseFactor);
    const lineSelect = { plannedQuantity: true, uom: { select: { conversionFactor: true } }, product: { select: { baseUom: { select: { conversionFactor: true } } } } } as const;
    const sumLines = (rows: Array<{ plannedQuantity: Prisma.Decimal; uom: { conversionFactor: Prisma.Decimal }; product: { baseUom: { conversionFactor: Prisma.Decimal } } }>) =>
      rows.reduce((a, r) => a.add(inBase(r.plannedQuantity, r.uom.conversionFactor, r.product.baseUom.conversionFactor)), ZERO);

    // Open receipts and transfers into this location (a transfer into the location is stock on its way as well)
    const incomingOps = await this.prisma.stockOperationLine.findMany({
      where: {
        productId: rule.productId,
        companyId,
        operation: { destinationLocationId: rule.locationId, type: { in: ['RECEIPT', 'INTERNAL_TRANSFER'] }, status: { in: ['DRAFT', 'READY'] } },
      },
      select: lineSelect,
    });
    let incoming = sumLines(incomingOps);

    // Requests for quotation not confirmed yet, when this location is where purchases are received. Without them, running the
    // replenishment twice before confirming the first RFQ asks the vendor for the same goods twice (Odoo: "quantity in RFQ").
    const receiptType = await this.prisma.operationTypeConfig.findFirst({
      where: { companyId, type: 'RECEIPT', isActive: true },
      orderBy: { sequence: 'asc' },
      select: { defaultDestinationLocationId: true },
    });
    // An RFQ is destined for its own warehouse; one without a warehouse goes to the default receiving location
    const rfqDestination = [
      ...(receiptType?.defaultDestinationLocationId === rule.locationId ? [{ warehouseId: null }] : []),
      ...(rule.warehouseId ? [{ warehouseId: rule.warehouseId }] : []),
    ];
    if (rfqDestination.length > 0) {
      const rfqLines = await this.prisma.purchaseOrderLine.findMany({
        where: { productId: rule.productId, companyId, purchaseOrder: { status: { in: ['DRAFT', 'RFQ_SENT', 'TO_APPROVE'] }, OR: rfqDestination } },
        select: { quantity: true, uom: { select: { conversionFactor: true } }, product: { select: { baseUom: { select: { conversionFactor: true } } } } },
      });
      incoming = incoming.add(
        sumLines(rfqLines.flatMap((l) => (l.product ? [{ plannedQuantity: l.quantity, uom: l.uom, product: l.product }] : []))),
      );
    }

    // Deliveries and transfers out of this location that are still drafts (the ready ones already hold a reservation)
    const draftOut = await this.prisma.stockOperationLine.findMany({
      where: {
        productId: rule.productId,
        companyId,
        operation: { sourceLocationId: rule.locationId, type: { in: ['DELIVERY', 'INTERNAL_TRANSFER'] }, status: 'DRAFT' },
      },
      select: lineSelect,
    });
    // A waiting draft delivery may hold a partial reservation, which `reserved` already counts: only what it still lacks is subtracted
    const draftReserved = (
      await this.prisma.stockReservation.aggregate({
        where: { productId: rule.productId, companyId, status: 'ACTIVE', operationLine: { operation: { sourceLocationId: rule.locationId, type: { in: ['DELIVERY', 'INTERNAL_TRANSFER'] }, status: 'DRAFT' } } },
        _sum: { baseQuantity: true },
      })
    )._sum.baseQuantity ?? ZERO;
    const draftLack = sumLines(draftOut).sub(draftReserved);
    const forecasted = onHand.sub(reserved).sub(draftLack.gt(0) ? draftLack : ZERO).add(incoming);

    return { onHand, reserved, incoming, forecasted };
  }

  private async mapRuleDto(r: RuleWithRelations, companyId: string): Promise<ReorderingRuleDto> {
    const stock = await this.calculateStockMetrics(r, companyId);
    return {
      id: r.id,
      companyId: r.companyId,
      productId: r.productId,
      productName: r.product.name,
      productSku: r.product.internalReference,
      baseUomSymbol: r.product.baseUom.symbol,
      locationId: r.locationId,
      locationCode: r.location.code,
      locationName: r.location.name,
      warehouseId: r.warehouseId,
      warehouseCode: r.warehouse?.code ?? null,
      warehouseName: r.warehouse?.name ?? null,
      vendorId: r.vendorId,
      vendorName: r.vendor?.name ?? null,
      minQuantity: r.minQuantity.toString(),
      maxQuantity: r.maxQuantity.toString(),
      multipleQuantity: r.multipleQuantity.toString(),
      leadTimeDays: r.leadTimeDays,
      currentOnHand: stock.onHand.toString(),
      currentForecasted: stock.forecasted.toString(),
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}

