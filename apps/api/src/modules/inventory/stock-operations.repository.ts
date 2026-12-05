import { Injectable } from '@nestjs/common';
import { Prisma, StockOperationType } from '@prisma/client';
import type {
  LinkedOperationRef,
  LinkedOperationsSummaryDto,
  PaginatedResult,
  StockMovementDto,
  StockOperationDetailDto,
  StockOperationListItemDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { endOfLocalDay, jakartaDay, startOfLocalDay } from '../../common/date-range';
import { OPERATION_SEQUENCE, fromBaseQuantity } from './inventory.constants';
import { QueryMovementsDto, QueryOperationsDto } from './dto/inventory.dto';
import { scheduleBucketRange, startOfDay } from './operation-dashboard';

type Db = Prisma.TransactionClient | PrismaService;

const listInclude = {
  sourceLocation: { select: { code: true } },
  destinationLocation: { select: { code: true } },
  partner: { select: { name: true } },
  salesOrder: { select: { documentNumber: true } },
  purchaseOrder: { select: { documentNumber: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.StockOperationInclude;

const refSelect = { id: true, documentNumber: true, status: true, type: true } satisfies Prisma.StockOperationSelect;

const detailInclude = {
  ...listInclude,
  backorderOf: { select: refSelect },
  backorders: { select: refSelect, orderBy: { createdAt: 'asc' } },
  returnOf: { select: refSelect },
  returns: {
    select: {
      ...refSelect,
      lines: { select: { returnOfLineId: true, plannedQuantity: true, doneQuantity: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  operationType: { select: { id: true, createBackorder: true } },
  createdBy: { select: { fullName: true } },
  validatedBy: { select: { fullName: true } },
  journalEntry: { select: { entryNumber: true } },
  lines: {
    orderBy: { sequence: 'asc' },
    include: {
      product: { select: { name: true, internalReference: true, trackingMethod: true, useExpirationDate: true, baseUom: { select: { symbol: true, conversionFactor: true } } } },
      uom: { select: { symbol: true, conversionFactor: true } },
      reservation: { select: { status: true, baseQuantity: true } },
      movement: { select: { baseQuantity: true, sourceLocationId: true, unitCost: true, totalValue: true } },
      lot: { select: { id: true, lotNumber: true } },
    },
  },
} satisfies Prisma.StockOperationInclude;

type OperationWithList = Prisma.StockOperationGetPayload<{ include: typeof listInclude }>;
type OperationWithDetail = Prisma.StockOperationGetPayload<{ include: typeof detailInclude }>;

const movementInclude = {
  product: { select: { name: true, internalReference: true, baseUom: { select: { symbol: true } } } },
  uom: { select: { symbol: true } },
  sourceLocation: { select: { code: true } },
  destinationLocation: { select: { code: true } },
  operation: { select: { documentNumber: true, type: true } },
  lot: { select: { id: true, lotNumber: true } },
} satisfies Prisma.StockMovementInclude;

@Injectable()
export class StockOperationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async generateDocumentNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    type: StockOperationType,
    customPrefix?: string | null,
  ): Promise<string> {
    const { sequenceType, prefix: defaultPrefix } = OPERATION_SEQUENCE[type];
    const prefix = customPrefix?.trim() || defaultPrefix;
    const effectiveSeqType = customPrefix
      ? `OP_${customPrefix.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 45).toUpperCase()}`
      : sequenceType;
    const year = jakartaDay().getUTCFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId, type: effectiveSeqType, year } },
      create: { tenantId, companyId, type: effectiveSeqType, year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `${prefix}/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  async findDetail(db: Db, tenantId: string, companyId: string, id: string): Promise<StockOperationDetailDto | null> {
    const op = await db.stockOperation.findFirst({ where: { id, tenantId, companyId }, include: detailInclude });
    if (!op) return null;
    let backorderPolicy = op.operationType?.createBackorder ?? null;
    if (!backorderPolicy) {
      const cfg = await db.operationTypeConfig.findFirst({
        where: { companyId, type: op.type, isActive: true, ...(op.warehouseId ? { warehouseId: op.warehouseId } : {}) },
        orderBy: [{ sequence: 'asc' }],
        select: { createBackorder: true },
      });
      backorderPolicy = cfg?.createBackorder ?? 'ASK';
    }
    return this.toDetailDto(op, backorderPolicy);
  }

  async findMany(tenantId: string, companyId: string, q: QueryOperationsDto): Promise<PaginatedResult<StockOperationListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;

    const startOfToday = startOfDay();
    const bucketRange = q.scheduleBucket ? scheduleBucketRange(q.scheduleBucket, startOfToday) : null;

    const where: Prisma.StockOperationWhereInput = {
      tenantId,
      companyId,
      ...(q.type ? { type: q.type } : {}),
      ...(q.operationTypeId ? { operationTypeId: q.operationTypeId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.late ? { scheduledDate: { lt: startOfToday }, status: { in: ['DRAFT', 'READY'] } } : {}),
      ...(q.backorders ? { backorderOfId: { not: null }, status: { in: ['DRAFT', 'READY'] } } : {}),
      ...(bucketRange ? { scheduledDate: bucketRange, status: { in: ['DRAFT', 'READY'] } } : {}),
      ...(q.returnOfId ? { returnOfId: q.returnOfId } : {}),
      ...(q.salesOrderId ? { salesOrderId: q.salesOrderId } : {}),
      ...(q.purchaseOrderId ? { purchaseOrderId: q.purchaseOrderId } : {}),
      ...(q.productId ? { lines: { some: { productId: q.productId } } } : {}),
      ...(q.search
        ? {
            OR: [
              { documentNumber: { contains: q.search, mode: 'insensitive' } },
              { partner: { name: { contains: q.search, mode: 'insensitive' } } },
              { salesOrder: { documentNumber: { contains: q.search, mode: 'insensitive' } } },
              { purchaseOrder: { documentNumber: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockOperation.count({ where }),
      this.prisma.stockOperation.findMany({
        where,
        include: listInclude,
        orderBy: [{ scheduledDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map((r) => this.toListDto(r)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async linkedSummary(tenantId: string, companyId: string, link: { salesOrderId?: string; purchaseOrderId?: string }): Promise<LinkedOperationsSummaryDto> {
    const rows = await this.prisma.stockOperation.findMany({
      where: { tenantId, companyId, ...link },
      select: refSelect,
      orderBy: { createdAt: 'asc' },
    });
    return {
      count: rows.length,
      open: rows.filter((r) => r.status === 'DRAFT' || r.status === 'READY').length,
      done: rows.filter((r) => r.status === 'DONE').length,
      cancelled: rows.filter((r) => r.status === 'CANCELLED').length,
      operations: rows,
    };
  }

  async findMovements(tenantId: string, companyId: string, q: QueryMovementsDto): Promise<PaginatedResult<StockMovementDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const and: Prisma.StockMovementWhereInput[] = [];
    if (q.locationId) and.push({ OR: [{ sourceLocationId: q.locationId }, { destinationLocationId: q.locationId }] });
    if (q.warehouseId) {
      and.push({ OR: [{ sourceLocation: { warehouseId: q.warehouseId } }, { destinationLocation: { warehouseId: q.warehouseId } }] });
    }
    const where: Prisma.StockMovementWhereInput = {
      tenantId,
      companyId,
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.operationId ? { operationId: q.operationId } : {}),
      ...(q.dateFrom || q.dateTo
        ? { effectiveAt: { ...(q.dateFrom ? { gte: startOfLocalDay(q.dateFrom) } : {}), ...(q.dateTo ? { lte: endOfLocalDay(q.dateTo) } : {}) } }
        : {}),
      ...(and.length ? { AND: and } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockMovement.count({ where }),
      this.prisma.stockMovement.findMany({
        where,
        include: movementInclude,
        orderBy: [{ effectiveAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map((m) => toMovementDto(m)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async recentMovements(tenantId: string, companyId: string, take: number): Promise<StockMovementDto[]> {
    const rows = await this.prisma.stockMovement.findMany({
      where: { tenantId, companyId },
      include: movementInclude,
      orderBy: { effectiveAt: 'desc' },
      take,
    });
    return rows.map((m) => toMovementDto(m));
  }

  // -------------------------------------------------------------
  // MAPPING
  // -------------------------------------------------------------

  private toListDto(op: OperationWithList): StockOperationListItemDto {
    return {
      id: op.id,
      documentNumber: op.documentNumber,
      type: op.type,
      status: op.status,
      sourceLocationId: op.sourceLocationId,
      sourceLocationCode: op.sourceLocation.code,
      destinationLocationId: op.destinationLocationId,
      destinationLocationCode: op.destinationLocation.code,
      partnerId: op.partnerId ?? null,
      partnerName: op.partner?.name ?? null,
      originDocumentNumber: op.salesOrder?.documentNumber ?? op.purchaseOrder?.documentNumber ?? op.origin ?? null,
      origin: op.origin ?? null,
      returnOfId: op.returnOfId ?? null,
      scheduledDate: op.scheduledDate.toISOString(),
      validatedAt: op.validatedAt?.toISOString() ?? null,
      lineCount: op._count.lines,
      isWaiting: op.status === 'DRAFT' && op.reservationRequestedAt !== null,
      createdAt: op.createdAt.toISOString(),
    };
  }

  private toDetailDto(op: OperationWithDetail, backorderPolicy: 'ASK' | 'ALWAYS' | 'NEVER' = 'ASK'): StockOperationDetailDto {
    const returnedByLine = new Map<string, Prisma.Decimal>();
    for (const ret of op.returns) {
      if (ret.status === 'CANCELLED') continue;
      for (const rl of ret.lines) {
        if (!rl.returnOfLineId) continue;
        const qty = ret.status === 'DONE' ? rl.doneQuantity : rl.plannedQuantity;
        returnedByLine.set(rl.returnOfLineId, (returnedByLine.get(rl.returnOfLineId) ?? new Prisma.Decimal(0)).add(qty));
      }
    }
    return {
      ...this.toListDto(op),
      warehouseId: op.warehouseId,
      operationTypeId: op.operationTypeId ?? null,
      backorderPolicy,
      partnerId: op.partnerId,
      purchaseOrderId: op.purchaseOrderId,
      salesOrderId: op.salesOrderId,
      origin: op.origin ?? null,
      returnOfId: op.returnOfId ?? null,
      returnOf: (op.returnOf as LinkedOperationRef | null) ?? null,
      returns: op.returns.map((r) => ({ id: r.id, documentNumber: r.documentNumber, status: r.status, type: r.type })),
      chainedPredecessorId: (op as any).chainedPredecessorId ?? null,
      chainedPredecessor: ((op as any).chainedPredecessor as LinkedOperationRef | null) ?? null,
      chainedSuccessors: ((op as any).chainedSuccessors as LinkedOperationRef[]) ?? [],
      stepNumber: (op as any).stepNumber ?? 1,
      totalSteps: (op as any).totalSteps ?? 1,
      backorderOf: (op.backorderOf as LinkedOperationRef | null) ?? null,
      backorders: op.backorders as LinkedOperationRef[],
      adjustmentReason: op.adjustmentReason,
      notes: op.notes,
      cancelReason: op.cancelReason,
      cancelledAt: op.cancelledAt?.toISOString() ?? null,
      version: op.version,
      createdByName: op.createdBy?.fullName ?? null,
      validatedByName: op.validatedBy?.fullName ?? null,
      isReserved: op.lines.some((l) => l.reservation?.status === 'ACTIVE'),
      journalEntryId: op.journalEntryId ?? null,
      journalEntryNumber: op.journalEntry?.entryNumber ?? null,
      totalValuation: op.lines
        .reduce((acc, l) => acc.add(l.movement?.totalValue ?? 0), new Prisma.Decimal(0))
        .toFixed(2),
      lines: op.lines.map((l) => {
        const reserved =
          l.reservation?.status === 'ACTIVE'
            ? fromBaseQuantity(l.reservation.baseQuantity, l.uom.conversionFactor, l.product.baseUom.conversionFactor)
            : new Prisma.Decimal(0);
        let posted: string | null = null;
        if (l.movement) {
          // For adjustments the sign is relative to the counted (destination) location
          const outgoing = op.type === 'ADJUSTMENT' && l.movement.sourceLocationId === op.destinationLocationId;
          posted = (outgoing ? l.movement.baseQuantity.neg() : l.movement.baseQuantity).toString();
        }
        return {
          id: l.id,
          sequence: l.sequence,
          productId: l.productId,
          productName: l.product.name,
          productSku: l.product.internalReference,
          uomId: l.uomId,
          uomSymbol: l.uom.symbol,
          plannedQuantity: l.plannedQuantity.toString(),
          doneQuantity: l.doneQuantity.toString(),
          countedQuantity: l.countedQuantity?.toString() ?? null,
          reservedQuantity: reserved.toString(),
          postedBaseQuantity: posted,
          baseUomSymbol: l.product.baseUom.symbol,
          purchaseOrderLineId: l.purchaseOrderLineId,
          salesOrderLineId: l.salesOrderLineId,
          returnOfLineId: l.returnOfLineId,
          returnedQuantity: (returnedByLine.get(l.id) ?? new Prisma.Decimal(0)).toString(),
          trackingMethod: l.product.trackingMethod,
          useExpirationDate: l.product.useExpirationDate,
          lotId: l.lotId,
          lotNumberSnapshot: l.lotNumberSnapshot,
          destinationLocationId: l.destinationLocationId ?? null,
          unitCost: l.movement ? l.movement.unitCost.toFixed(2) : null,
          totalValue: l.movement ? l.movement.totalValue.toFixed(2) : null,
        };
      }),
    };
  }
}

function toMovementDto(m: Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>): StockMovementDto {
  return {
    id: m.id,
    effectiveAt: m.effectiveAt.toISOString(),
    productId: m.productId,
    productName: m.product.name,
    productSku: m.product.internalReference,
    sourceLocationCode: m.sourceLocation.code,
    destinationLocationCode: m.destinationLocation.code,
    quantity: m.quantity.toString(),
    uomSymbol: m.uom.symbol,
    baseQuantity: m.baseQuantity.toString(),
    baseUomSymbol: m.product.baseUom.symbol,
    operationId: m.operationId,
    operationNumber: m.operation.documentNumber,
    operationType: m.operation.type,
    lotId: m.lotId,
    lotNumberSnapshot: m.lotNumberSnapshot,
    unitCost: m.unitCost.toFixed(2),
    totalValue: m.totalValue.toFixed(2),
  };
}
