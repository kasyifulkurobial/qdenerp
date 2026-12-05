import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Prisma, ScrapStatus } from '@prisma/client';
import type { PaginatedResult, ScrapOrderDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { jakartaDay } from '../../common/date-range';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { WarehousesService } from './warehouses.service';
import { InventoryValuationService } from './inventory-valuation.service';
import { ZERO, toBaseQuantity, formatQuantity, OWNED_LOCATION_TYPES } from './inventory.constants';
import {
  CreateScrapOrderDto,
  QueryScrapOrdersDto,
  ValidateScrapOrderDto,
} from './dto/inventory.dto';
import type { InventoryActor } from './stock-operations.service';

const scrapInclude = {
  product: {
    select: {
      name: true,
      internalReference: true,
      productType: true,
      purchasePrice: true,
      trackingMethod: true,
      useExpirationDate: true,
      baseUomId: true,
      baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } },
    },
  },
  lot: { select: { id: true, lotNumber: true } },
  sourceLocation: { select: { id: true, code: true, name: true, type: true, warehouseId: true } },
  scrapLocation: { select: { id: true, code: true, name: true, type: true } },
  uom: { select: { id: true, symbol: true, categoryId: true, conversionFactor: true } },
  stockOperation: { select: { id: true, documentNumber: true } },
} satisfies Prisma.ScrapOrderInclude;

type ScrapWithRelations = Prisma.ScrapOrderGetPayload<{ include: typeof scrapInclude }>;

@Injectable()
export class ScrapService {
  private readonly logger = new Logger(ScrapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerRepository,
    private readonly warehouses: WarehousesService,
    private readonly valuation: InventoryValuationService,
  ) {}

  async findAll(actor: InventoryActor, q: QueryScrapOrdersDto): Promise<PaginatedResult<ScrapOrderDto>> {
    const { tenantId, companyId } = actor;
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;

    const where: Prisma.ScrapOrderWhereInput = {
      tenantId,
      companyId,
      ...(q.status ? { status: q.status as ScrapStatus } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.locationId ? { sourceLocationId: q.locationId } : {}),
      ...(q.search
        ? {
            OR: [
              { scrapNumber: { contains: q.search, mode: 'insensitive' } },
              { product: { name: { contains: q.search, mode: 'insensitive' } } },
              { product: { internalReference: { contains: q.search, mode: 'insensitive' } } },
              { lot: { lotNumber: { contains: q.search, mode: 'insensitive' } } },
              { reason: { contains: q.search, mode: 'insensitive' } },
              { origin: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.scrapOrder.count({ where }),
      this.prisma.scrapOrder.findMany({
        where,
        include: scrapInclude,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: rows.map((r) => this.toScrapDto(r)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findById(actor: InventoryActor, id: string): Promise<ScrapOrderDto> {
    const { tenantId, companyId } = actor;
    const row = await this.prisma.scrapOrder.findFirst({
      where: { id, tenantId, companyId },
      include: scrapInclude,
    });
    if (!row) {
      throw new NotFoundException(`Scrap order "${id}" was not found`);
    }
    return this.toScrapDto(row);
  }

  async create(actor: InventoryActor, dto: CreateScrapOrderDto): Promise<ScrapOrderDto> {
    const { tenantId, companyId, userId } = actor;

    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId, companyId },
      include: {
        baseUom: { select: { id: true, symbol: true, categoryId: true, conversionFactor: true } },
      },
    });
    if (!product) {
      throw new NotFoundException('Product not found in this company');
    }
    if (product.productType !== 'GOODS') {
      throw new BadRequestException('Only goods products can be scrapped');
    }

    const uomId = dto.uomId ?? product.baseUomId;
    const uom = await this.prisma.uom.findFirst({
      where: { id: uomId, tenantId },
      select: { id: true, symbol: true, categoryId: true, conversionFactor: true },
    });
    if (!uom || uom.categoryId !== product.baseUom.categoryId) {
      throw new BadRequestException(`Unit of measure is incompatible with product "${product.name}"`);
    }

    // Resolve source location
    let sourceLocationId = dto.sourceLocationId;
    if (!sourceLocationId) {
      const defaultLoc = await this.prisma.stockLocation.findFirst({
        where: { tenantId, companyId, type: 'INTERNAL', isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (!defaultLoc) {
        throw new BadRequestException('No internal stock location found in this company');
      }
      sourceLocationId = defaultLoc.id;
    } else {
      const loc = await this.prisma.stockLocation.findFirst({
        where: { id: sourceLocationId, tenantId, companyId, isActive: true },
        select: { id: true, type: true },
      });
      if (!loc || !OWNED_LOCATION_TYPES.includes(loc.type)) {
        throw new BadRequestException('Source location must be an active internal or transit stock location');
      }
    }

    // Resolve scrap location (virtual scrap location)
    let scrapLocationId = dto.scrapLocationId;
    if (!scrapLocationId) {
      scrapLocationId = await this.warehouses.getOrCreateVirtualScrapLocation(this.prisma, tenantId, companyId);
    } else {
      const sloc = await this.prisma.stockLocation.findFirst({
        where: { id: scrapLocationId, tenantId, companyId, isActive: true, type: 'INVENTORY_ADJUSTMENT' },
        select: { id: true },
      });
      // Scrap leaves the owned stock for a virtual loss location: a warehouse, customer or supplier location would hide a transfer as scrap
      if (!sloc) throw new BadRequestException('Scrap location not found, inactive or not a stock loss (inventory adjustment) location');
    }

    if (sourceLocationId === scrapLocationId) {
      throw new BadRequestException('Source location and scrap location cannot be identical');
    }

    // Quantity validation
    const scrapQty = new Prisma.Decimal(dto.quantity);
    if (!scrapQty.gt(0)) {
      throw new BadRequestException('Scrap quantity must be greater than zero');
    }

    // Tracking / Lot validation
    let lotId: string | null = null;
    if (product.trackingMethod !== 'NONE') {
      if (!dto.lotId) {
        throw new BadRequestException(
          `Lot/Serial selection is required for tracked product "${product.name}" (${product.trackingMethod})`,
        );
      }
      const lot = await this.prisma.lotSerial.findFirst({
        where: { id: dto.lotId, tenantId, companyId, productId: product.id },
      });
      if (!lot) {
        throw new BadRequestException(`Lot/Serial not found for product "${product.name}"`);
      }
      if (product.trackingMethod === 'SERIAL' && !scrapQty.equals(1)) {
        throw new BadRequestException(
          `Serial-numbered product "${product.name}" can only be scrapped in quantity of 1 per order`,
        );
      }
      lotId = lot.id;
    } else if (dto.lotId) {
      throw new BadRequestException(`Untracked product "${product.name}" cannot have a lot or serial number`);
    }

    // Initial unit cost estimate
    const latestValuation = await this.prisma.stockValuationLayer.findFirst({
      where: { tenantId, companyId, productId: product.id },
      orderBy: { createdAt: 'desc' },
      select: { unitCost: true },
    });
    const unitCost = latestValuation?.unitCost ?? product.purchasePrice ?? ZERO;
    const totalCost = unitCost.mul(scrapQty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const scrapId = await this.prisma.$transaction(async (tx) => {
      const scrapNumber = await this.generateScrapNumber(tx, tenantId, companyId);
      const row = await tx.scrapOrder.create({
        data: {
          tenantId,
          companyId,
          scrapNumber,
          productId: product.id,
          lotId,
          sourceLocationId,
          scrapLocationId,
          quantity: scrapQty,
          uomId: uom.id,
          unitCost,
          totalCost,
          reason: dto.reason?.trim() || null,
          origin: dto.origin?.trim() || null,
          status: 'DRAFT',
          createdById: userId,
        },
      });
      return row.id;
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.scrap.created',
      entity: 'ScrapOrder',
      entityId: scrapId,
      payload: { productId: product.id, quantity: scrapQty.toString(), lotId },
    });

    if (dto.autoValidate) {
      return this.validate(actor, scrapId, {});
    }

    return this.findById(actor, scrapId);
  }

  async validate(actor: InventoryActor, id: string, dto: ValidateScrapOrderDto): Promise<ScrapOrderDto> {
    const { tenantId, companyId, userId } = actor;

    const existing = await this.prisma.scrapOrder.findFirst({
      where: { id, tenantId, companyId },
      include: scrapInclude,
    });
    if (!existing) {
      throw new NotFoundException(`Scrap order "${id}" was not found`);
    }
    if (existing.status !== 'DRAFT') {
      throw new ConflictException(`Scrap order ${existing.scrapNumber} is already ${existing.status} and cannot be validated`);
    }

    const now = new Date();
    const year = jakartaDay(now).getUTCFullYear();

    await this.prisma.$transaction(async (tx) => {
      // 1. Lock product row to prevent concurrency races
      await this.ledger.lockProducts(tx, companyId, [existing.productId]);

      // 1b. Claim the order while it is still a draft. The status read above was outside this transaction: a double click or
      // a second session passes it too, and would scrap the stock twice. The conditional update waits for the first
      // transaction's row lock and then matches nothing.
      const claimed = await tx.scrapOrder.updateMany({
        where: { id: existing.id, tenantId, companyId, status: 'DRAFT' },
        data: { validatedById: userId },
      });
      if (claimed.count === 0) {
        throw new ConflictException(`Scrap order ${existing.scrapNumber} was already validated or cancelled by someone else`);
      }

      // 2. Availability check
      const baseQty = toBaseQuantity(
        existing.quantity,
        existing.uom.conversionFactor,
        existing.product.baseUom.conversionFactor,
      );

      const onHandMap = await this.ledger.onHandAtLocation(tx, companyId, existing.sourceLocationId, [existing.productId]);
      const reservedMap = await this.ledger.reservedAtLocation(tx, companyId, existing.sourceLocationId, [existing.productId]);
      const onHand = onHandMap.get(existing.productId) ?? ZERO;
      const reserved = reservedMap.get(existing.productId) ?? ZERO;
      const available = onHand.sub(reserved);

      if (available.lt(baseQty)) {
        throw new BadRequestException(
          `Insufficient stock at source location. Available: ${formatQuantity(available)} ${existing.product.baseUom.symbol}, Requested: ${formatQuantity(baseQty)}`,
        );
      }

      // Check Lot balance if tracked
      if (existing.lotId) {
        // What a delivery or transfer has reserved of this lot, or a hold keeps back, is not free to scrap (the same rule as a delivery)
        const [onHandLot, heldLot, reservedLot] = await Promise.all([
          this.ledger.onHandOfLots(tx, companyId, existing.sourceLocationId, [existing.lotId]),
          this.ledger.heldOnLots(tx, companyId, existing.sourceLocationId, [existing.lotId]),
          this.ledger.reservedOnLots(tx, companyId, existing.sourceLocationId, [existing.lotId]),
        ]);
        const lotBalance = (onHandLot.get(existing.lotId) ?? ZERO).sub(heldLot.get(existing.lotId) ?? ZERO).sub(reservedLot.get(existing.lotId) ?? ZERO);
        if (lotBalance.lt(baseQty)) {
          throw new BadRequestException(
            `Insufficient stock for Lot/Serial "${existing.lot?.lotNumber}" at source location. Available: ${lotBalance.toString()}, Requested: ${baseQty.toString()}`,
          );
        }
      }

      // 3. Generate Operation document number
      const opSeq = await tx.companyDocumentSequence.upsert({
        where: { companyId_type_year: { companyId, type: 'STOCK_SCRAP_OP', year } },
        create: { tenantId, companyId, type: 'STOCK_SCRAP_OP', year, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } },
      });
      const opDocNumber = `SCR-OP/${year}/${String(opSeq.lastNumber).padStart(5, '0')}`;

      // 4. Create DONE StockOperation
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber: opDocNumber,
          type: 'ADJUSTMENT',
          adjustmentReason: 'DAMAGED',
          status: 'DONE',
          warehouseId: existing.sourceLocation.warehouseId,
          sourceLocationId: existing.sourceLocationId,
          destinationLocationId: existing.scrapLocationId,
          scheduledDate: now,
          validatedAt: now,
          validatedById: userId,
          notes: `Scrap Order ${existing.scrapNumber}: ${dto.reason || existing.reason || 'Inventory Scrap'}`,
          createdById: userId,
        },
      });

      // 5. Initial placeholder cost (recomputed accurately by recordOperationValuation according to FIFO/AVCO/STANDARD)
      const fallbackUnitCost = existing.product.purchasePrice ?? ZERO;
      const fallbackTotalValue = fallbackUnitCost.mul(baseQty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      // 6. One line and one posted movement for each location the scrapped stock sits in (the source and the locations under it)
      const pieces = await this.ledger.freePieces(tx, companyId, existing.sourceLocationId, existing.productId, existing.lotId, baseQty, undefined, new Map());
      const got = pieces.reduce((sum, x) => sum.add(x.base), ZERO);
      // Only free stock is scrapped: for a lot the pieces have to cover it (the check above said it is free), never an unallocated rest
      if (baseQty.gt(got)) {
        if (existing.lotId) throw new BadRequestException(`Insufficient free stock for Lot/Serial "${existing.lot?.lotNumber}" at the source location`);
        pieces.push({ locationId: existing.sourceLocationId, base: baseQty.sub(got) });
      }
      let movement: { id: string } | null = null;
      let quantityLeft = existing.quantity;
      let valueLeft = fallbackTotalValue;
      for (let k = 0; k < pieces.length; k++) {
        const piece = pieces[k]!;
        const last = k === pieces.length - 1;
        const quantity = last ? quantityLeft : existing.quantity.mul(piece.base).div(baseQty);
        const value = last ? valueLeft : fallbackUnitCost.mul(piece.base).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        quantityLeft = quantityLeft.sub(quantity);
        valueLeft = valueLeft.sub(value);
        const line = await tx.stockOperationLine.create({
          data: {
            tenantId,
            companyId,
            operationId: op.id,
            sequence: k + 1,
            productId: existing.productId,
            uomId: existing.uomId,
            plannedQuantity: quantity,
            doneQuantity: quantity,
            lotId: existing.lotId,
            lotNumberSnapshot: existing.lot?.lotNumber ?? null,
            sourceLocationId: piece.locationId === existing.sourceLocationId ? null : piece.locationId,
          },
        });
        const created = await tx.stockMovement.create({
          data: {
            tenantId,
            companyId,
            operationId: op.id,
            operationLineId: line.id,
            productId: existing.productId,
            sourceLocationId: piece.locationId,
            destinationLocationId: existing.scrapLocationId,
            quantity,
            uomId: existing.uomId,
            baseQuantity: piece.base,
            lotId: existing.lotId,
            lotNumberSnapshot: existing.lot?.lotNumber ?? null,
            unitCost: fallbackUnitCost,
            totalValue: value,
            effectiveAt: now,
            createdById: userId,
          },
        });
        movement ??= created;
      }

      // 8. Record valuation layer write-off (computes true FIFO / AVCO / STANDARD cost and updates movements + GL)
      await this.valuation.recordOperationValuation(tx, actor, op.id);

      // Re-read the valued movements so ScrapOrder reflects the exact cost posted to Valuation Layers & GL
      const valuedMovements = await tx.stockMovement.findMany({
        where: { operationId: op.id },
        select: { totalValue: true },
      });
      const actualTotalCost = valuedMovements
        .reduce((sum, m) => sum.add(new Prisma.Decimal(m.totalValue).abs()), ZERO)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const actualUnitCost = baseQty.gt(0)
        ? actualTotalCost.div(baseQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
        : ZERO;

      // 9. Update ScrapOrder to VALIDATED
      await tx.scrapOrder.update({
        where: { id: existing.id },
        data: {
          status: 'VALIDATED',
          unitCost: actualUnitCost,
          totalCost: actualTotalCost,
          stockOperationId: op.id,
          stockMovementId: movement!.id,
          validatedById: userId,
          validatedAt: now,
          reason: dto.reason?.trim() || existing.reason,
        },
      });
    }, { timeout: 20000, maxWait: 10000 });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.scrap.validated',
      entity: 'ScrapOrder',
      entityId: id,
      payload: { scrapNumber: existing.scrapNumber },
    });

    return this.findById(actor, id);
  }

  async cancel(actor: InventoryActor, id: string): Promise<ScrapOrderDto> {
    const { tenantId, companyId, userId } = actor;

    const existing = await this.prisma.scrapOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Scrap order "${id}" was not found`);
    }
    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(`Only DRAFT scrap orders can be cancelled. Current status: ${existing.status}`);
    }

    // Conditional on the status that was checked: a validation that ran in between must not be overwritten by a cancel
    const cancelled = await this.prisma.scrapOrder.updateMany({
      where: { id, tenantId, companyId, status: 'DRAFT' },
      data: { status: 'CANCELLED' },
    });
    if (cancelled.count === 0) {
      throw new ConflictException(`Scrap order ${existing.scrapNumber} was changed by someone else and can no longer be cancelled`);
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.scrap.cancelled',
      entity: 'ScrapOrder',
      entityId: id,
      payload: { scrapNumber: existing.scrapNumber },
    });

    return this.findById(actor, id);
  }

  async remove(actor: InventoryActor, id: string): Promise<void> {
    const { tenantId, companyId, userId } = actor;
    const existing = await this.prisma.scrapOrder.findFirst({
      where: { id, tenantId, companyId },
      select: { id: true, status: true, scrapNumber: true },
    });
    if (!existing) {
      throw new NotFoundException(`Scrap order "${id}" was not found`);
    }
    if (existing.status === 'VALIDATED') {
      throw new BadRequestException('Validated scrap orders cannot be deleted.');
    }

    const deleted = await this.prisma.scrapOrder.deleteMany({
      where: { id, tenantId, companyId, status: { in: ['DRAFT', 'CANCELLED'] } },
    });
    if (deleted.count === 0) {
      throw new ConflictException(`Scrap order ${existing.scrapNumber} was changed by someone else and can no longer be deleted`);
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.scrap.deleted',
      entity: 'ScrapOrder',
      entityId: id,
      payload: { scrapNumber: existing.scrapNumber },
    });
  }

  // -------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------

  private async generateScrapNumber(tx: Prisma.TransactionClient, tenantId: string, companyId: string): Promise<string> {
    const year = jakartaDay().getUTCFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId, type: 'STOCK_SCRAP', year } },
      create: { tenantId, companyId, type: 'STOCK_SCRAP', year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `SCR/${year}/${String(seq.lastNumber).padStart(5, '0')}`;
  }

  private toScrapDto(r: ScrapWithRelations): ScrapOrderDto {
    return {
      id: r.id,
      companyId: r.companyId,
      scrapNumber: r.scrapNumber,
      productId: r.productId,
      productName: r.product.name,
      productSku: r.product.internalReference,
      lotId: r.lotId,
      lotNumber: r.lot?.lotNumber ?? null,
      sourceLocationId: r.sourceLocationId,
      sourceLocationCode: r.sourceLocation.code,
      sourceLocationName: r.sourceLocation.name,
      scrapLocationId: r.scrapLocationId,
      scrapLocationCode: r.scrapLocation.code,
      scrapLocationName: r.scrapLocation.name,
      quantity: r.quantity.toString(),
      uomId: r.uomId,
      uomSymbol: r.uom.symbol,
      unitCost: r.unitCost.toFixed(2),
      totalCost: r.totalCost.toFixed(2),
      reason: r.reason,
      status: r.status as 'DRAFT' | 'VALIDATED' | 'CANCELLED',
      origin: r.origin,
      stockOperationId: r.stockOperationId,
      stockMovementId: r.stockMovementId,
      createdById: r.createdById,
      validatedById: r.validatedById,
      validatedAt: r.validatedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}

