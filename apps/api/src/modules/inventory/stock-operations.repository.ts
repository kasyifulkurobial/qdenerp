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
import { OPERATION_SEQUENCE, fromBaseQuantity } from './inventory.constants';
import { QueryMovementsDto, QueryOperationsDto } from './dto/inventory.dto';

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
  createdBy: { select: { fullName: true } },
  validatedBy: { select: { fullName: true } },
  lines: {
    orderBy: { sequence: 'asc' },
    include: {
      product: { select: { name: true, internalReference: true, baseUom: { select: { symbol: true, conversionFactor: true } } } },
      uom: { select: { symbol: true, conversionFactor: true } },
      reservation: { select: { status: true, baseQuantity: true } },
      movement: { select: { baseQuantity: true, sourceLocationId: true } },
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
} satisfies Prisma.StockMovementInclude;

@Injectable()
export class StockOperationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async generateDocumentNumber(tx: Prisma.TransactionClient, tenantId: string, companyId: string, type: StockOperationType): Promise<string> {
    const { sequenceType, prefix } = OPERATION_SEQUENCE[type];
    const year = new Date().getFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId, type: sequenceType, year } },
      create: { tenantId, companyId, type: sequenceType, year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `${prefix}/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  async findDetail(db: Db, tenantId: string, companyId: string, id: string): Promise<StockOperationDetailDto | null> {
    const op = await db.stockOperation.findFirst({ where: { id, tenantId, companyId }, include: detailInclude });
    return op ? this.toDetailDto(op) : null;
  }

  async findMany(tenantId: string, companyId: string, q: QueryOperationsDto): Promise<PaginatedResult<StockOperationListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.StockOperationWhereInput = {
      tenantId,
      companyId,
      ...(q.type ? { type: q.type } : {}),
      ...(q.status ? { status: q.status } : {}),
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
        ? { effectiveAt: { ...(q.dateFrom ? { gte: new Date(q.dateFrom) } : {}), ...(q.dateTo ? { lte: endOfDay(q.dateTo) } : {}) } }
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
      partnerName: op.partner?.name ?? null,
      originDocumentNumber: op.salesOrder?.documentNumber ?? op.purchaseOrder?.documentNumber ?? null,
      scheduledDate: op.scheduledDate.toISOString(),
      validatedAt: op.validatedAt?.toISOString() ?? null,
      lineCount: op._count.lines,
      createdAt: op.createdAt.toISOString(),
    };
  }

  private toDetailDto(op: OperationWithDetail): StockOperationDetailDto {
    return {
      ...this.toListDto(op),
      warehouseId: op.warehouseId,
      partnerId: op.partnerId,
      purchaseOrderId: op.purchaseOrderId,
      salesOrderId: op.salesOrderId,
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
        };
      }),
    };
  }
}

function endOfDay(date: string): Date {
  const d = new Date(date);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) d.setUTCHours(23, 59, 59, 999);
  return d;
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
  };
}
