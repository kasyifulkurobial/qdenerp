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

    // Group items by vendorId
    const vendorGroups = new Map<string, Array<{ rule: RuleWithRelations; quantity: number }>>();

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

      const list = vendorGroups.get(vendorId) || [];
      list.push({ rule, quantity: qty });
      vendorGroups.set(vendorId, list);
    }

    const generatedRfqs: GeneratedRfqRef[] = [];

    for (const [vendorId, items] of vendorGroups) {
      const vendor = await this.prisma.contact.findFirst({
        where: { id: vendorId, tenantId, companyId },
        select: { id: true, name: true },
      });
      if (!vendor) continue;

      const orderLines = items.map((it, idx) => ({
        productId: it.rule.productId,
        uomId: it.rule.product.baseUomId,
        quantity: it.quantity,
        unitPrice: Number(it.rule.product.purchasePrice ?? 0),
        discountPercent: 0,
      }));

      const po = await this.purchaseService.createOrder(tenantId, companyId, userId || '', {
        vendorId: vendor.id,
        vendorReference: 'Replenishment / Min-Max Rule',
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
    rule: { productId: string; locationId: string },
    companyId: string,
  ): Promise<{ onHand: Prisma.Decimal; reserved: Prisma.Decimal; incoming: Prisma.Decimal; forecasted: Prisma.Decimal }> {
    const onHandMap = await this.ledger.onHandAtLocation(this.prisma, companyId, rule.locationId, [rule.productId]);
    const onHand = onHandMap.get(rule.productId) ?? ZERO;

    const reservedMap = await this.ledger.reservedAtLocation(this.prisma, companyId, rule.locationId, [rule.productId]);
    const reserved = reservedMap.get(rule.productId) ?? ZERO;

    // Incoming receipts destined for this location with DRAFT or READY status
    const incomingRows = await this.prisma.stockOperationLine.aggregate({
      _sum: { plannedQuantity: true },
      where: {
        productId: rule.productId,
        companyId,
        operation: {
          destinationLocationId: rule.locationId,
          type: 'RECEIPT',
          status: { in: ['DRAFT', 'READY'] },
        },
      },
    });

    const incoming = new Prisma.Decimal(incomingRows._sum.plannedQuantity ?? 0);
    const forecasted = onHand.sub(reserved).add(incoming);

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

