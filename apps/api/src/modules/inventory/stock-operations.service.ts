import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Prisma, StockOperationStatus, StockOperationType } from '@prisma/client';
import type {
  LinkedOperationRef,
  PaginatedResult,
  StockOperationDetailDto,
  StockOperationListItemDto,
  ValidateStockOperationResult,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { DomainEventsService } from '../../core/events/domain-events.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { WarehousesService } from './warehouses.service';
import { InventoryValuationService } from './inventory-valuation.service';
import { LotFefoService, lotAtKey } from './lot-fefo.service';
import { PutawayRulesService } from './putaway-rules.service';
import {
  ZERO,
  formatQuantity,
  fromBaseQuantity,
  lotDatesFor,
  toBaseQuantity,
  roundToPrecision,
} from './inventory.constants';
import {
  CancelStockOperationDto,
  CreateReturnOperationDto,
  CreateStockOperationDto,
  QueryOperationsDto,
  StockOperationLineDto,
  UpdateStockOperationDto,
  ValidateStockOperationDto,
} from './dto/inventory.dto';

export interface InventoryActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
}

export type OrderKind = 'sales' | 'purchase';

type LineCreate = Omit<Prisma.StockOperationLineUncheckedCreateInput, 'operationId'>;

/** A stock document posted at once by another module (e.g. POS) inside that module's transaction. */
export interface ImmediateStockRequest {
  /** DELIVERY: goods leave `locationId` for the Customer location. RECEIPT: goods come back from the Customer location. */
  type: 'DELIVERY' | 'RECEIPT';
  locationId: string;
  partnerId?: string | null;
  notes: string;
  /**
   * `lotId`: the lot or serial sold or returned. A sale of a tracked product without one takes the earliest-expiring free lots (what
   * lots cannot cover leaves without a lot rather than stopping the sale: a register has no way to fix it); a return without one
   * comes back without a lot.
   */
  lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }>;
}

export interface ImmediateStockResult {
  operationId: string;
  documentNumber: string;
  /** Operation line ids in the order of the request lines. */
  lineIds: string[];
}

/** A manufacturing order finishing: components leave stock, finished goods enter it at the accumulated cost. */
export interface ProductionStockRequest {
  componentLocationId: string;
  finishedLocationId: string;
  /** Order number, used in the notes of both stock documents */
  reference: string;
  /** `lotId` is required for tracked components (one line per lot) and refused for untracked ones */
  consume: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }>;
  /** `lots` splits tracked finished goods into one line per lot (or serial); the quantities must add up to `quantity` */
  produce: { productId: string; uomId: string; quantity: Prisma.Decimal; lots?: Array<{ lotNumber: string; quantity: Prisma.Decimal }> };
  /** Other products that come out of the same run; each carries `costShare` percent of the total cost */
  byProducts?: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; costShare: Prisma.Decimal; lots?: Array<{ lotNumber: string; quantity: Prisma.Decimal }> }>;
  /** The order's own stock hold: it does not count against its own consumption */
  holdSource?: { type: string; id: string };
  /** Work-order cost added to the finished goods on top of the components */
  laborCost: Prisma.Decimal;
}

export interface ProductionStockResult {
  consumeOperationId: string;
  produceOperationId: string;
  laborEntryId: string | null;
  materialCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  /** Per request line, in order: what the stock valuation charged for the consumed quantity */
  components: Array<{ productId: string; totalValue: Prisma.Decimal; unitCost: Prisma.Decimal }>;
  /** Cost given to each by-product, in request order */
  byProducts: Array<{ productId: string; totalValue: Prisma.Decimal; unitCost: Prisma.Decimal }>;
  /** Lots or serials that were put away, with their expiry dates */
  producedLots: Array<{ productId: string; lotId: string; lotNumber: string; quantity: Prisma.Decimal }>;
}

const CONCURRENCY_MESSAGE = 'Concurrency conflict: the document was changed by another user. Reload and try again.';
const TX_OPTIONS = { timeout: 20000, maxWait: 10000 };

/** Operations that take stock out of an owned source location. */
const OUTGOING_TYPES: StockOperationType[] = ['DELIVERY', 'INTERNAL_TRANSFER'];

/**
 * Odoo `reservation_method` of an operation type: AT_CONFIRM reserves the moment the operation is created, MANUAL only when the user
 * checks availability, BY_DATE once the scheduled date is within `reservationDaysBefore` days.
 */
export function reservationDue(config: { reservationMethod: string; reservationDaysBefore: number } | null, scheduledDate: Date, now: Date): boolean {
  const method = config?.reservationMethod ?? 'AT_CONFIRM';
  if (method === 'AT_CONFIRM') return true;
  if (method === 'MANUAL') return false;
  return scheduledDate.getTime() - (config?.reservationDaysBefore ?? 0) * 86_400_000 <= now.getTime();
}

interface RouteStep {
  type: StockOperationType;
  from: string;
  to: string;
  label: string;
}

/**
 * The documents a warehouse route creates for an order, or null for a one-step warehouse (or a route whose locations are
 * not set up: the order then falls back to a single document).
 */
function routeSteps(
  kind: OrderKind,
  wh: {
    stockLocationId: string | null;
    inputLocationId: string | null;
    qualityLocationId: string | null;
    packingLocationId: string | null;
    outputLocationId: string | null;
    receptionSteps: string;
    deliverySteps: string;
  },
  locations: { sourceLocationId: string; destinationLocationId: string },
): RouteStep[] | null {
  const stock = wh.stockLocationId;
  if (!stock) return null;
  if (kind === 'sales') {
    const customer = locations.destinationLocationId;
    if (wh.deliverySteps === 'pick_ship' && wh.outputLocationId) {
      return [
        { type: 'INTERNAL_TRANSFER', from: stock, to: wh.outputLocationId, label: 'Pick' },
        { type: 'DELIVERY', from: wh.outputLocationId, to: customer, label: 'Pengiriman pelanggan' },
      ];
    }
    if (wh.deliverySteps === 'pick_pack_ship' && wh.packingLocationId && wh.outputLocationId) {
      return [
        { type: 'INTERNAL_TRANSFER', from: stock, to: wh.packingLocationId, label: 'Pick' },
        { type: 'INTERNAL_TRANSFER', from: wh.packingLocationId, to: wh.outputLocationId, label: 'Pack' },
        { type: 'DELIVERY', from: wh.outputLocationId, to: customer, label: 'Pengiriman pelanggan' },
      ];
    }
    return null;
  }
  const supplier = locations.sourceLocationId;
  if (wh.receptionSteps === 'two_steps' && wh.inputLocationId) {
    return [
      { type: 'RECEIPT', from: supplier, to: wh.inputLocationId, label: 'Penerimaan' },
      { type: 'INTERNAL_TRANSFER', from: wh.inputLocationId, to: stock, label: 'Simpan ke gudang' },
    ];
  }
  if (wh.receptionSteps === 'three_steps' && wh.inputLocationId && wh.qualityLocationId) {
    return [
      { type: 'RECEIPT', from: supplier, to: wh.inputLocationId, label: 'Penerimaan' },
      { type: 'INTERNAL_TRANSFER', from: wh.inputLocationId, to: wh.qualityLocationId, label: 'Kontrol kualitas' },
      { type: 'INTERNAL_TRANSFER', from: wh.qualityLocationId, to: stock, label: 'Simpan ke gudang' },
    ];
  }
  return null;
}

const postingLineInclude = {
  product: {
    select: {
      name: true,
      trackingMethod: true,
      useExpirationDate: true,
      expirationTimeDays: true,
      useTimeDays: true,
      removalTimeDays: true,
      alertTimeDays: true,
      baseUomId: true,
      categoryId: true,
      baseUom: { select: { symbol: true, conversionFactor: true, roundingPrecision: true } },
    },
  },
  uom: { select: { conversionFactor: true, roundingPrecision: true } },
  lot: { select: { id: true, lotNumber: true } },
} satisfies Prisma.StockOperationLineInclude;

@Injectable()
export class StockOperationsService {
  private readonly logger = new Logger(StockOperationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: StockOperationsRepository,
    private readonly ledger: StockLedgerRepository,
    private readonly warehouses: WarehousesService,
    private readonly valuation: InventoryValuationService,
    private readonly hooks: PostingHooksService,
    private readonly fefo: LotFefoService,
    private readonly events: DomainEventsService,
    private readonly putaway: PutawayRulesService,
  ) {}

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async getOperation(actor: InventoryActor, id: string): Promise<StockOperationDetailDto> {
    const op = await this.repo.findDetail(this.prisma, actor.tenantId, actor.companyId, id);
    if (!op) throw new NotFoundException('Stock operation not found');
    return op;
  }

  async getOperationType(actor: InventoryActor, id: string): Promise<StockOperationType> {
    const op = await this.prisma.stockOperation.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { type: true },
    });
    if (!op) throw new NotFoundException('Stock operation not found');
    return op.type;
  }

  listOperations(actor: InventoryActor, q: QueryOperationsDto): Promise<PaginatedResult<StockOperationListItemDto>> {
    return this.repo.findMany(actor.tenantId, actor.companyId, q);
  }

  // -------------------------------------------------------------
  // DRAFT LIFECYCLE (no stock effect)
  // -------------------------------------------------------------

  async create(actor: InventoryActor, dto: CreateStockOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId } = actor;
    if (dto.type === 'ADJUSTMENT' && !dto.adjustmentReason) {
      throw new BadRequestException('An adjustment reason is required');
    }
    const locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, dto.type, dto);
    const partnerId = await this.resolvePartner(tenantId, companyId, dto.partnerId);
    const lines = await this.buildLines(tenantId, companyId, dto.type, dto.lines);

    const id = await this.prisma.$transaction(async (tx) => {
      let opConfig: { id: string; sequencePrefix: string } | null = null;
      if (dto.operationTypeId) {
        opConfig = await tx.operationTypeConfig.findFirst({
          where: { id: dto.operationTypeId, tenantId, companyId, type: dto.type, isActive: true },
          select: { id: true, sequencePrefix: true },
        });
        if (!opConfig) throw new BadRequestException('Selected operation type not found or does not match operation type');
      } else {
        opConfig = await tx.operationTypeConfig.findFirst({
          where: {
            companyId,
            type: dto.type,
            isActive: true,
            ...(locations.warehouseId ? { warehouseId: locations.warehouseId } : {}),
          },
          orderBy: [{ sequence: 'asc' }],
          select: { id: true, sequencePrefix: true },
        });
      }
      const documentNumber = await this.repo.generateDocumentNumber(
        tx,
        tenantId,
        companyId,
        dto.type,
        opConfig?.sequencePrefix,
      );
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: dto.type,
          operationTypeId: opConfig?.id ?? null,
          ...locations,
          partnerId,
          adjustmentReason: dto.type === 'ADJUSTMENT' ? dto.adjustmentReason : null,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : new Date(),
          notes: dto.notes?.trim() || null,
          createdById: actor.userId,
          lines: { create: lines },
        },
      });
      return op.id;
    });

    const created = await this.getOperation(actor, id);
    await this.log(actor, 'inventory.operation.created', id, { documentNumber: created.documentNumber, type: dto.type });
    return created;
  }

  async update(actor: InventoryActor, id: string, dto: UpdateStockOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId } = actor;
    const existing = await this.prisma.stockOperation.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Stock operation not found');
    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        existing.status === 'READY'
          ? 'The operation is Ready. Unreserve it first to edit it.'
          : `An operation with status ${existing.status} cannot be edited`,
      );
    }
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);
    if (dto.lines && (existing.salesOrderId || existing.purchaseOrderId)) {
      throw new BadRequestException('Operation lines that come from an order cannot be changed. Enter the done quantities on validation.');
    }

    let locations: Awaited<ReturnType<WarehousesService['resolveOperationLocations']>> | undefined;
    if (dto.sourceLocationId || dto.destinationLocationId) {
      locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, existing.type, {
        sourceLocationId: dto.sourceLocationId ?? existing.sourceLocationId,
        destinationLocationId: dto.destinationLocationId ?? existing.destinationLocationId,
      });
    }
    const partnerId = dto.partnerId !== undefined ? await this.resolvePartner(tenantId, companyId, dto.partnerId) : undefined;
    const lines = dto.lines ? await this.buildLines(tenantId, companyId, existing.type, dto.lines) : undefined;

    await this.prisma.$transaction(async (tx) => {
      // A partial reservation of a waiting draft no longer matches what was edited: it is made again on request
      await tx.stockReservation.deleteMany({ where: { operationLine: { operationId: id } } });
      await tx.stockOperationLine.updateMany({ where: { operationId: id, sourceLocationId: { not: null } }, data: { sourceLocationId: null } });
      const res = await tx.stockOperation.updateMany({
        where: { id, companyId, version: dto.version, status: 'DRAFT' },
        data: {
          reservationRequestedAt: null,
          ...(locations ?? {}),
          partnerId,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : undefined,
          adjustmentReason: existing.type === 'ADJUSTMENT' ? dto.adjustmentReason : undefined,
          notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (lines) {
        await tx.stockOperationLine.deleteMany({ where: { operationId: id } });
        await tx.stockOperationLine.createMany({ data: lines.map((l) => ({ ...l, operationId: id })) });
      }
    });

    await this.log(actor, 'inventory.operation.updated', id, { documentNumber: existing.documentNumber });
    return this.getOperation(actor, id);
  }

  // -------------------------------------------------------------
  // RESERVATION (READY)
  // -------------------------------------------------------------

  /**
   * Reserve stock (Odoo "Check availability"). A delivery or transfer reserves what its source location can cover, lot by lot
   * (earliest expiry first) for tracked products, and is Ready once everything is reserved. Short of stock it keeps what it
   * could reserve, stays a draft that is marked as waiting, and reserves the rest by itself when stock arrives or is freed.
   * An incoming operation needs no reservation and is simply Ready.
   */
  async markReady(actor: InventoryActor, id: string, version: number): Promise<StockOperationDetailDto> {
    const { companyId } = actor;
    const outcome = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, version);
      if (op.status !== 'DRAFT') throw new BadRequestException('Only DRAFT operations can be marked as ready');
      const { complete } = await this.reserveLines(tx, actor, id);
      await this.bumpStatus(
        tx,
        id,
        companyId,
        version,
        ['DRAFT'],
        complete ? { status: 'READY', reservationRequestedAt: null } : { reservationRequestedAt: new Date() },
      );
      return { documentNumber: op.documentNumber, complete };
    }, TX_OPTIONS);

    await this.log(actor, outcome.complete ? 'inventory.operation.ready' : 'inventory.operation.waiting', id, { documentNumber: outcome.documentNumber });
    return this.getOperation(actor, id);
  }

  /** READY (or a draft waiting for stock) → plain DRAFT, releasing what was reserved so other operations can take it. */
  async unreserve(actor: InventoryActor, id: string, version: number): Promise<StockOperationDetailDto> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, version);
      if (op.status !== 'READY' && op.status !== 'DRAFT') throw new BadRequestException('Only READY or waiting operations can be unreserved');
      const reserved = await tx.stockReservation.count({ where: { operationLine: { operationId: id }, status: 'ACTIVE' } });
      if (op.status === 'DRAFT' && reserved === 0 && !op.reservationRequestedAt) throw new BadRequestException('Nothing is reserved on this operation');
      await this.releaseReservations(tx, id, 'RELEASED');
      await this.bumpStatus(tx, id, actor.companyId, version, ['READY', 'DRAFT'], { status: 'DRAFT', reservationRequestedAt: null });
      return { documentNumber: op.documentNumber, locationId: op.sourceLocationId, productIds: Array.from(new Set(op.lines.map((l) => l.productId))) };
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.unreserved', id, { documentNumber: outcome.documentNumber });
    await this.assignWaiting(actor, [outcome.locationId], outcome.productIds);
    return this.getOperation(actor, id);
  }

  /**
   * Reserves, for an outgoing operation, what its source location can still cover (on hand minus the other operations'
   * reservations and holds). Tracked products reserve per lot: a line without a lot takes lots by earliest expiry and is split
   * into one line per lot (what no lot can cover stays on a lot-less line without reservation); a line with a lot reserves
   * that lot. Earlier reservations of the operation are replaced. `complete` is true when every line is fully reserved.
   */
  private async reserveLines(tx: Prisma.TransactionClient, actor: InventoryActor, operationId: string): Promise<{ complete: boolean; partsOf: Map<string, string[]> }> {
    const { tenantId, companyId } = actor;
    const op = await tx.stockOperation.findUniqueOrThrow({
      where: { id: operationId },
      include: { lines: { include: postingLineInclude, orderBy: [{ sequence: 'asc' }, { id: 'asc' }] } },
    });
    if (!OUTGOING_TYPES.includes(op.type)) return { complete: true, partsOf: new Map() };

    const productIds = Array.from(new Set(op.lines.map((l) => l.productId)));
    await this.ledger.lockProducts(tx, companyId, productIds);
    await tx.stockReservation.deleteMany({ where: { operationLine: { operationId } } });

    const [onHand, reservedByOthers] = await Promise.all([
      this.ledger.onHandAtLocation(tx, companyId, op.sourceLocationId, productIds),
      this.ledger.reservedAtLocation(tx, companyId, op.sourceLocationId, productIds, operationId),
    ]);
    const remaining = new Map<string, Prisma.Decimal>(
      productIds.map((p) => [p, Prisma.Decimal.max(ZERO, (onHand.get(p) ?? ZERO).sub(reservedByOthers.get(p) ?? ZERO))]),
    );
    const taken = new Map<string, Prisma.Decimal>(); // base quantity of each lot (at each location) used by earlier lines of this operation
    const takenAt = new Map<string, Prisma.Decimal>(); // base quantity of each untracked product at each location used by earlier lines

    // Where the stock is: the source location and the locations under it. One piece per location the stock sits in; a flat
    // location has one piece and the line stays as it is.
    type Part = { lotId: string | null; lotNumber: string | null; locationId: string | null; need: Prisma.Decimal; reserve: Prisma.Decimal };
    const plans: Array<{ line: (typeof op.lines)[number]; parts: Part[] }> = [];
    let complete = true;

    for (const line of op.lines) {
      const need = toBaseQuantity(line.plannedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
      const room = remaining.get(line.productId) ?? ZERO;
      let parts: Part[];

      if (line.product.trackingMethod === 'NONE' || line.lotId) {
        // The product (or the lot the line names) in the locations that hold it, the source location first
        const take = Prisma.Decimal.min(need, room);
        const pieces = await this.piecesFromLocations(tx, companyId, op.sourceLocationId, line.productId, line.lotId ?? null, take, operationId, line.lotId ? taken : takenAt);
        const got = pieces.reduce((sum, x) => sum.add(x.base), ZERO);
        remaining.set(line.productId, room.sub(got));
        const lot = line.lotId ? { lotId: line.lotId, lotNumber: line.lotNumberSnapshot ?? line.lot?.lotNumber ?? null } : { lotId: null, lotNumber: null };
        if (pieces.length <= 1) {
          parts = [{ ...lot, locationId: pieces[0]?.locationId ?? null, need, reserve: got }];
        } else {
          parts = pieces.map((x) => ({ ...lot, locationId: x.locationId, need: x.base, reserve: x.base }));
          if (need.gt(got)) parts.push({ ...lot, locationId: null, need: need.sub(got), reserve: ZERO });
        }
      } else {
        const want = Prisma.Decimal.min(need, room);
        const { picks } = want.gt(0)
          ? await this.fefo.autoPick(tx, actor, line.productId, op.sourceLocationId, want, line.product.trackingMethod === 'SERIAL', { excludeOperationId: operationId, taken })
          : { picks: [] as Array<{ lotId: string; lotNumber: string; locationId: string; base: Prisma.Decimal }> };
        let got = ZERO;
        parts = picks.map((x) => {
          got = got.add(x.base);
          taken.set(lotAtKey(x.lotId, x.locationId), (taken.get(lotAtKey(x.lotId, x.locationId)) ?? ZERO).add(x.base));
          return { lotId: x.lotId, lotNumber: x.lotNumber, locationId: x.locationId, need: x.base, reserve: x.base };
        });
        remaining.set(line.productId, room.sub(got));
        const rest = need.sub(got);
        if (rest.gt(0) || parts.length === 0) parts.push({ lotId: null, lotNumber: null, locationId: null, need: rest, reserve: ZERO });
      }

      if (parts.some((x) => x.reserve.lt(x.need))) complete = false;
      plans.push({ line, parts });
    }

    // Write the lines (split per lot and per location where needed) and their reservations
    const pinnedOf = (locationId: string | null) => (locationId && locationId !== op.sourceLocationId ? locationId : null);
    const split = plans.some((x) => x.parts.length > 1 || (x.parts[0]!.lotId && x.parts[0]!.lotId !== x.line.lotId));
    let sequence = 1;
    // Which lines each original line became (a validation with done quantities typed on a line needs to know)
    const partsOf = new Map<string, string[]>();
    for (const { line, parts } of plans) {
      const lineFactor = line.uom.conversionFactor;
      const baseFactor = line.product.baseUom.conversionFactor;
      let allocated = ZERO;
      const ids: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        const isLast = i === parts.length - 1;
        const planned = parts.length === 1 ? line.plannedQuantity : isLast ? line.plannedQuantity.sub(allocated) : fromBaseQuantity(part.need, lineFactor, baseFactor);
        allocated = allocated.add(planned);
        const lotData = part.lotId ? { lotId: part.lotId, lotNumberSnapshot: part.lotNumber } : { lotId: null, lotNumberSnapshot: null };
        const pinned = pinnedOf(part.locationId);
        let lineId: string;
        if (i === 0) {
          lineId = line.id;
          if (split || parts.length > 1) {
            await tx.stockOperationLine.update({
              where: { id: line.id },
              // A return line is created with its done quantity preset to what it returns: after the split each part carries its own share
              data: { sequence: sequence++, plannedQuantity: planned, sourceLocationId: pinned, ...(op.returnOfId ? { doneQuantity: planned } : {}), ...(part.lotId || parts.length > 1 ? lotData : {}) },
            });
          } else if ((line.sourceLocationId ?? null) !== pinned) {
            await tx.stockOperationLine.update({ where: { id: line.id }, data: { sourceLocationId: pinned } });
          }
        } else {
          const created = await tx.stockOperationLine.create({
            data: {
              tenantId,
              companyId,
              operationId,
              sequence: sequence++,
              productId: line.productId,
              uomId: line.uomId,
              plannedQuantity: planned,
              salesOrderLineId: line.salesOrderLineId,
              purchaseOrderLineId: line.purchaseOrderLineId,
              // the extra part of a return line is still part of that return: the returned-so-far cap counts it
              returnOfLineId: line.returnOfLineId,
              ...(op.returnOfId ? { doneQuantity: planned } : {}),
              sourceLocationId: pinned,
              ...lotData,
            },
            select: { id: true },
          });
          lineId = created.id;
        }
        ids.push(lineId);
        if (part.reserve.gt(0)) {
          await tx.stockReservation.create({
            data: { tenantId, companyId, operationLineId: lineId, productId: line.productId, locationId: part.locationId ?? op.sourceLocationId, lotId: part.lotId, baseQuantity: part.reserve },
          });
        }
      }
      partsOf.set(line.id, ids);
    }
    return { complete, partsOf };
  }

  /**
   * Operations that wait for stock reserve again, oldest request first, after stock arrived or was freed at one of the
   * locations. Runs after the triggering transaction (other modules call it once their own stock posting has committed);
   * a failure here never fails the caller.
   */
  async assignWaiting(actor: InventoryActor, locationIds: string[], productIds: string[]): Promise<void> {
    if (locationIds.length === 0 || productIds.length === 0) return;
    try {
      // An operation that takes from a location also waits for stock that arrives in a sub-location of it
      locationIds = await this.ledger.withAncestors(this.prisma, actor.companyId, locationIds);
      const waiting = await this.prisma.stockOperation.findMany({
        where: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          status: 'DRAFT',
          type: { in: OUTGOING_TYPES },
          reservationRequestedAt: { not: null },
          sourceLocationId: { in: locationIds },
          lines: { some: { productId: { in: productIds } } },
        },
        orderBy: [{ reservationRequestedAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true },
        take: 50,
      });
      for (const w of waiting) {
        await this.prisma.$transaction(async (tx) => {
          await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, w.id);
          const op = await tx.stockOperation.findFirst({ where: { id: w.id, companyId: actor.companyId, status: 'DRAFT', reservationRequestedAt: { not: null } }, select: { id: true } });
          if (!op) return;
          const heldBefore = (await tx.stockReservation.aggregate({ where: { operationLine: { operationId: w.id }, status: 'ACTIVE' }, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? ZERO;
          const { complete } = await this.reserveLines(tx, actor, w.id);
          const heldAfter = (await tx.stockReservation.aggregate({ where: { operationLine: { operationId: w.id }, status: 'ACTIVE' }, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? ZERO;
          // Nothing new reserved: leave the document alone, or everyone who has it open meets a version conflict for nothing
          if (complete || !heldAfter.equals(heldBefore)) {
            await tx.stockOperation.update({
              where: { id: w.id },
              data: complete ? { status: 'READY', reservationRequestedAt: null, version: { increment: 1 } } : { version: { increment: 1 } },
            });
          }
        }, TX_OPTIONS).catch((err) => this.logger.warn(`Could not reserve waiting operation ${w.id}: ${err instanceof Error ? err.message : String(err)}`));
      }
    } catch (err) {
      this.logger.warn(`Could not look for waiting operations: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // -------------------------------------------------------------
  // POSTING ENGINE
  // -------------------------------------------------------------

  async validate(actor: InventoryActor, id: string, dto: ValidateStockOperationDto): Promise<ValidateStockOperationResult> {
    const { tenantId, companyId } = actor;

    let outcome: {
      documentNumber: string;
      type: StockOperationType;
      movements: number;
      backorderId: string | null;
      locationIds: string[];
      productIds: string[];
      salesOrderId: string | null;
      purchaseOrderId: string | null;
    };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        let op = await this.lockAndLoad(tx, actor, id, dto.version);
        if (op.status !== 'DRAFT' && op.status !== 'READY') {
          throw new ConflictException(`Operation ${op.documentNumber} is already ${op.status} and cannot be validated again`);
        }

        // A delivery or transfer whose source location has sub-locations takes its stock from the sub-location that holds it
        // (Odoo reserves on validation when nothing was reserved): reserving splits the lines per location, and what the user typed on
        // a line is spread over the lines it became, in order
        let splitOf: Map<string, string[]> | null = null;
        const outgoing = OUTGOING_TYPES.includes(op.type);
        const nothingTyped = (dto.lines ?? []).length === 0;
        const reserveCount = outgoing ? await tx.stockReservation.count({ where: { operationLine: { operationId: op.id }, status: 'ACTIVE' } }) : 0;
        // Odoo: validating a document that holds nothing yet reserves what it can first, and a document with sub-locations is split
        if (outgoing && ((nothingTyped && reserveCount === 0) || (op.lines.some((l) => !l.sourceLocationId) && (await this.ledger.subtreeIds(tx, companyId, op.sourceLocationId)).length > 1))) {
          splitOf = (await this.reserveLines(tx, actor, op.id)).partsOf;
          op = await this.lockAndLoad(tx, actor, id, dto.version);
        }
        // What the user did not type is what is reserved (a delivery or transfer) or what was planned (a receipt): Odoo fills the
        // done quantity from the reservation, so Validate on its own processes what is ready
        const reservedOf = new Map<string, Prisma.Decimal>();
        if (outgoing) {
          for (const r of await tx.stockReservation.findMany({ where: { operationLine: { operationId: op.id }, status: 'ACTIVE' }, select: { operationLineId: true, baseQuantity: true } })) {
            reservedOf.set(r.operationLineId, (reservedOf.get(r.operationLineId) ?? ZERO).add(r.baseQuantity));
          }
        }
        const defaultDone = (line: (typeof op.lines)[number]): Prisma.Decimal =>
          op.type === 'ADJUSTMENT'
            ? line.doneQuantity
            : roundToPrecision(
                outgoing ? fromBaseQuantity(reservedOf.get(line.id) ?? ZERO, line.uom.conversionFactor, line.product.baseUom.conversionFactor) : line.plannedQuantity,
                line.uom.roundingPrecision,
              );

        const lineOverrides = new Map<string, { doneQuantity: Prisma.Decimal; lotId?: string | null; lotNumber?: string | null; expirationDate?: string | null }>();
        for (const l of dto.lines ?? []) {
          const target = op.lines.find((line) => line.id === l.lineId);
          if (!target) {
            throw new BadRequestException('Operation line not found on this document');
          }
          // A return was checked against what is still returnable when it was created: validating it cannot return more
          if (op.returnOfId && new Prisma.Decimal(l.doneQuantity).gt(target.plannedQuantity)) {
            throw new BadRequestException(`A return cannot return more than it was created for (${target.plannedQuantity.toString()})`);
          }
          const override = { doneQuantity: roundToPrecision(new Prisma.Decimal(l.doneQuantity), target.uom.roundingPrecision), lotId: l.lotId, lotNumber: l.lotNumber, expirationDate: l.expirationDate };
          const parts = splitOf?.get(l.lineId);
          if (parts && parts.length > 1) {
            // The done quantity typed on the line is spread over the lines it was split into, up to what each one was planned for
            let left = override.doneQuantity;
            parts.forEach((partId, i) => {
              const part = op.lines.find((x) => x.id === partId);
              const room = i === parts.length - 1 ? left : Prisma.Decimal.min(left, part?.plannedQuantity ?? left);
              lineOverrides.set(partId, { ...override, doneQuantity: room, ...(i === 0 ? {} : { lotId: undefined, lotNumber: undefined }) });
              left = left.sub(room);
            });
          } else {
            lineOverrides.set(l.lineId, override);
          }
        }

        await this.ledger.lockProducts(tx, companyId, op.lines.map((l) => l.productId));

        const movements: Prisma.StockMovementCreateManyInput[] = [];
        const doneByLine = new Map<string, Prisma.Decimal>();
        const lineLotUpdates = new Map<string, { lotId: string; lotNumber: string }>();
        const now = new Date();
        // Expired lots or lots past their removal date taken by this operation (Odoo expiry confirmation)
        const expiredLots: string[] = [];
        // What the lines of this validation already take from each lot (a lot on two lines is checked for the sum)
        const lotDemand = new Map<string, Prisma.Decimal>();
        const putawayPending = new Map<string, Map<string, Prisma.Decimal>>();
        const putawayByLine = new Map<string, string>();

        // Odoo use_create_lots / use_existing_lots of the operation type: whether a receipt may make new lot numbers and pick existing ones
        const typeConfig = op.type === 'RECEIPT' && !op.returnOfId
          ? await tx.operationTypeConfig.findFirst({ where: { companyId, type: op.type, isActive: true, ...(op.warehouseId ? { warehouseId: op.warehouseId } : {}) }, orderBy: [{ sequence: 'asc' }] })
          : null;
        const createdLots = new Set<string>();
        // Serial numbers that come into stock on this document: one serial is one unit, so it can appear on one line only
        const incomingSerials = new Set<string>();
        const resolveLotForLine = async (
          line: (typeof op.lines)[number],
          quantity: Prisma.Decimal,
          isOutgoing: boolean,
          overrideLotId?: string | null,
          overrideLotNumber?: string | null,
          overrideExpDate?: string | null,
          // Where the lot leaves from: the operation's source, except for a count that removes stock from the counted location
          fromLocationId: string = op.sourceLocationId,
        ): Promise<{ lotId: string; lotNumber: string } | null> => {
          if (line.product.trackingMethod === 'NONE') return null;

          const targetLotId = overrideLotId ?? line.lotId ?? null;
          const targetLotNumber = (overrideLotNumber ?? line.lotNumberSnapshot)?.trim() || null;

          if (!targetLotId && !targetLotNumber) {
            throw new BadRequestException(
              `Lot / Serial number is required for tracked product "${line.product.name}" (${line.product.trackingMethod})`,
            );
          }

          // One serial is one base unit: a line in a larger unit (a dozen) is twelve units on one serial
          if (line.product.trackingMethod === 'SERIAL' && toBaseQuantity(quantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor).gt(1)) {
            throw new BadRequestException(
              `Serial-numbered product "${line.product.name}" cannot have done quantity greater than 1 per line`,
            );
          }

          let lot = targetLotId
            ? await tx.lotSerial.findFirst({ where: { id: targetLotId, tenantId, companyId, productId: line.productId } })
            : await tx.lotSerial.findUnique({
                where: { companyId_productId_lotNumber: { companyId, productId: line.productId, lotNumber: targetLotNumber! } },
              });

          if (lot && !isOutgoing && line.product.trackingMethod === 'SERIAL') {
            // Odoo stock.quant check_quantity: "The serial number has already been assigned"
            const [onHand] = await tx.$queryRaw<Array<{ qty: Prisma.Decimal | null }>>`
              SELECT SUM(CASE WHEN dl.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END)
                   - SUM(CASE WHEN sl.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END) AS qty
              FROM mod_inventory_movements m
              JOIN mod_inventory_locations dl ON dl.id = m."destinationLocationId"
              JOIN mod_inventory_locations sl ON sl.id = m."sourceLocationId"
              WHERE m."companyId" = ${companyId} AND m."lotId" = ${lot.id}`;
            if (new Prisma.Decimal(onHand?.qty ?? 0).gt(0)) {
              throw new BadRequestException(`Serial "${lot.lotNumber}" of "${line.product.name}" is already in stock`);
            }
          }
          if (typeConfig && !isOutgoing) {
            if (lot && !createdLots.has(lot.id) && !typeConfig.useExistingLots) {
              throw new BadRequestException(`Operation type "${typeConfig.name}" does not use existing lots: "${lot.lotNumber}" of "${line.product.name}" already exists, enter a new lot number`);
            }
            if (!lot && !typeConfig.useCreateLots) {
              throw new BadRequestException(`Operation type "${typeConfig.name}" does not create lots: "${targetLotNumber || targetLotId}" of "${line.product.name}" has to be an existing lot`);
            }
          }
          if (!lot) {
            if (isOutgoing) {
              throw new BadRequestException(
                `Lot/Serial "${targetLotNumber || targetLotId}" not found in inventory for "${line.product.name}"`,
              );
            }
            let expirationDate: Date | null = null;
            let useDate: Date | null = null;
            let removalDate: Date | null = null;
            let alertDate: Date | null = null;

            if (overrideExpDate) {
              expirationDate = new Date(overrideExpDate);
            } else if (line.product.useExpirationDate && line.product.expirationTimeDays) {
              expirationDate = new Date(now.getTime() + line.product.expirationTimeDays * 86400000);
            }

            ({ useDate, removalDate, alertDate } = lotDatesFor(line.product, expirationDate));

            lot = await tx.lotSerial.create({
              data: {
                tenantId,
                companyId,
                productId: line.productId,
                lotNumber: targetLotNumber!,
                expirationDate,
                useDate,
                removalDate,
                alertDate,
              },
            });
            createdLots.add(lot.id);
          }

          if (isOutgoing) {
            const lotBalanceRows = [{ qty: (await this.ledger.onHandOfLots(tx, companyId, fromLocationId, [lot.id], { exact: true })).get(lot.id) ?? ZERO }];
            // Quantity on the lot that a confirmed manufacturing order holds is not available to a delivery or transfer
            const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, fromLocationId, [lot.id], undefined, { exact: true })).get(lot.id) ?? ZERO;
            // ... and neither is what other operations reserved on the lot (this operation's own reservation is)
            const reservedByOthers = (await this.ledger.reservedOnLots(tx, companyId, fromLocationId, [lot.id], op.id, { exact: true })).get(lot.id) ?? ZERO;
            const lotBalance = new Prisma.Decimal(lotBalanceRows[0]?.qty ?? 0).sub(heldOnLot).sub(reservedByOthers);
            const baseQty = toBaseQuantity(quantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            const demandKey = `${lot.id}|${fromLocationId}`;
            const requested = (lotDemand.get(demandKey) ?? ZERO).add(baseQty);
            if (lotBalance.lt(requested)) {
              throw new BadRequestException(
                `Insufficient stock for Lot/Serial "${lot.lotNumber}" (${line.product.name}) at source location. Available: ${lotBalance.toString()}, Requested: ${requested.toString()}`,
              );
            }
            lotDemand.set(demandKey, requested);
          }

          if (!isOutgoing && line.product.trackingMethod === 'SERIAL') {
            if (incomingSerials.has(lot.id)) {
              throw new BadRequestException(`Serial "${lot.lotNumber}" of "${line.product.name}" appears more than once on this document`);
            }
            incomingSerials.add(lot.id);
          }

          if (isOutgoing && ((lot.expirationDate && lot.expirationDate <= now) || (lot.removalDate && lot.removalDate <= now))) {
            expiredLots.push(`${line.product.name}, ${lot.lotNumber}`);
          }

          return { lotId: lot.id, lotNumber: lot.lotNumber };
        };

        const movement = (
          line: (typeof op.lines)[number],
          quantity: Prisma.Decimal,
          uomId: string,
          baseQuantity: Prisma.Decimal,
          sourceLocationId: string,
          destinationLocationId: string,
          lotInfo?: { lotId: string; lotNumber: string } | null,
        ): Prisma.StockMovementCreateManyInput => ({
          tenantId,
          companyId,
          operationId: op.id,
          operationLineId: line.id,
          productId: line.productId,
          sourceLocationId,
          destinationLocationId,
          quantity,
          uomId,
          baseQuantity,
          lotId: lotInfo?.lotId ?? null,
          lotNumberSnapshot: lotInfo?.lotNumber ?? null,
          effectiveAt: now,
          createdById: actor.userId,
        });

        if (op.type === 'ADJUSTMENT') {
          // Difference is always computed here, under the product locks, against current stock
          const productIds = op.lines.map((l) => l.productId);
          // A count is made at one location: its sub-locations are counted on their own
          const onHand = await this.ledger.onHandAtLocation(tx, companyId, op.destinationLocationId, productIds, { exact: true });
          const reserved = await this.ledger.reservedAtLocation(tx, companyId, op.destinationLocationId, productIds, op.id, undefined, { exact: true });

          // A tracked product is counted lot by lot: the difference is against the stock of THAT lot, not of the whole product
          // (counting lot A at its real 5 while lot B holds another 5 used to remove 5 from A)
          const countedLotId = new Map<string, string>();
          for (const line of op.lines) {
            if (line.product.trackingMethod === 'NONE') continue;
            const lotNumber = line.lotNumberSnapshot?.trim();
            const lotId =
              line.lotId ??
              (lotNumber
                ? (await tx.lotSerial.findUnique({ where: { companyId_productId_lotNumber: { companyId, productId: line.productId, lotNumber } }, select: { id: true } }))?.id
                : undefined);
            if (lotId) countedLotId.set(line.id, lotId);
          }
          const lotOnHand = await this.ledger.onHandOfLots(tx, companyId, op.destinationLocationId, Array.from(countedLotId.values()), { exact: true });
          // Stock of each product once all its counted lines are applied: it cannot fall below what is already reserved
          const afterCount = new Map<string, { qty: Prisma.Decimal; name: string; symbol: string }>();

          for (const line of op.lines) {
            if (line.countedQuantity === null) {
              throw new BadRequestException(`The counted quantity for "${line.product.name}" is missing`);
            }
            const counted = toBaseQuantity(line.countedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            const current =
              line.product.trackingMethod === 'NONE'
                ? (onHand.get(line.productId) ?? ZERO)
                : (lotOnHand.get(countedLotId.get(line.id) ?? '') ?? ZERO);
            const diff = counted.sub(current);
            const entry = afterCount.get(line.productId) ?? { qty: onHand.get(line.productId) ?? ZERO, name: line.product.name, symbol: line.product.baseUom.symbol };
            entry.qty = entry.qty.add(diff);
            afterCount.set(line.productId, entry);
            if (diff.isZero()) continue;
            const abs = diff.abs();
            const [from, to] = diff.gt(0)
              ? [op.sourceLocationId, op.destinationLocationId]
              : [op.destinationLocationId, op.sourceLocationId];
            const isOutgoing = diff.lt(0);
            const lotInfo = await resolveLotForLine(line, abs, isOutgoing, line.lotId, line.lotNumberSnapshot, undefined, from);
            if (lotInfo) lineLotUpdates.set(line.id, lotInfo);
            movements.push(movement(line, abs.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP), line.product.baseUomId, abs, from, to, lotInfo));
          }
          for (const [productId, after] of afterCount) {
            const reservedQty = reserved.get(productId) ?? ZERO;
            if (after.qty.lt(reservedQty)) {
              throw new BadRequestException(
                `The count for "${after.name}" (${formatQuantity(after.qty)} ${after.symbol}) is lower than the stock already reserved (${formatQuantity(reservedQty)}). Unreserve the related operations first.`,
              );
            }
          }
        } else {
          const required = new Map<string, Prisma.Decimal>();
          for (const line of op.lines) {
            const override = lineOverrides.get(line.id);
            const done = override ? override.doneQuantity : nothingTyped && line.doneQuantity.lte(0) ? defaultDone(line) : line.doneQuantity;
            doneByLine.set(line.id, done);
            if (done.lte(0)) continue;
            const isOutgoing = OUTGOING_TYPES.includes(op.type);
            // The (sub-)location the line takes its stock from: the one its reservation named, else the source of the operation
            const lineFrom = isOutgoing ? line.sourceLocationId ?? op.sourceLocationId : op.sourceLocationId;
            const lotInfo = await resolveLotForLine(
              line,
              done,
              isOutgoing,
              override?.lotId,
              override?.lotNumber,
              override?.expirationDate,
              lineFrom,
            );
            if (lotInfo) lineLotUpdates.set(line.id, lotInfo);
            const base = toBaseQuantity(done, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            required.set(line.productId, (required.get(line.productId) ?? ZERO).add(base));
            // Putaway rules (Odoo): the goods are stored where the rule of the destination says
            let lineTo = op.destinationLocationId;
            if (line.destinationLocationId) {
              lineTo = line.destinationLocationId;
            } else if (op.type !== 'DELIVERY') {
              lineTo = (await this.putaway.resolve(tx, companyId, op.destinationLocationId, { id: line.productId, categoryId: line.product.categoryId }, base, putawayPending)) ?? op.destinationLocationId;
              if (lineTo !== op.destinationLocationId) putawayByLine.set(line.id, lineTo);
            }
            movements.push(movement(line, done, line.uomId, base, lineFrom, lineTo, lotInfo));
          }
          if (movements.length === 0) {
            throw new BadRequestException('Enter a done quantity on at least one line before validating');
          }
          if (OUTGOING_TYPES.includes(op.type)) {
            await this.assertAvailable(tx, companyId, op.sourceLocationId, op.id, required, op.lines);
          }
          if ((op.salesOrderId || op.purchaseOrderId) && !op.returnOfId && (op.type === 'DELIVERY' || op.type === 'RECEIPT')) {
            await this.assertWithinOrder(tx, actor, op, movements);
          }
        }

        if (expiredLots.length > 0 && !dto.confirmExpired && op.type === 'DELIVERY') {
          throw new ConflictException({
            error: 'EXPIRED_LOTS',
            message: `You are going to deliver expired products, or products that should have been removed from stock: ${Array.from(new Set(expiredLots)).join('; ')}. Confirm to proceed.`,
          });
        }

        for (const [lineId, done] of doneByLine) {
          const lotInfo = lineLotUpdates.get(lineId);
          await tx.stockOperationLine.update({
            where: { id: lineId },
            data: {
              doneQuantity: done,
              ...(putawayByLine.has(lineId) ? { destinationLocationId: putawayByLine.get(lineId) } : {}),
              ...(lotInfo ? { lotId: lotInfo.lotId, lotNumberSnapshot: lotInfo.lotNumber } : {}),
            },
          });
        }
        if (movements.length > 0) {
          await tx.stockMovement.createMany({ data: movements });
          await this.valuation.recordOperationValuation(tx, actor, op.id);
          // A purchase receipt may complete subcontract orders (Manufacturing); a thrown error aborts the validation
          if (op.type === 'RECEIPT' && op.purchaseOrderId) await this.hooks.run('stock-receipt.validated', tx, { tenantId, companyId, documentId: op.id, userId: actor.userId });
        }
        const hadReservation = outgoing && (await tx.stockReservation.count({ where: { operationLine: { operationId: op.id }, status: 'ACTIVE' } })) > 0;
        await this.releaseReservations(tx, op.id, 'CONSUMED');

        let backorderId: string | null = null;
        const opConfig = await tx.operationTypeConfig.findFirst({
          where: {
            companyId,
            type: op.type,
            isActive: true,
            ...(op.warehouseId ? { warehouseId: op.warehouseId } : {}),
          },
          orderBy: [{ sequence: 'asc' }],
        });

        // Determine backorder creation policy (Odoo 19 create_backorder: 'ask' | 'always' | 'never')
        let shouldCreateBackorder = false;
        if (op.type !== 'ADJUSTMENT') {
          const policy = opConfig?.createBackorder ?? 'ASK';
          if (policy === 'ALWAYS') {
            shouldCreateBackorder = true;
          } else if (policy === 'NEVER') {
            shouldCreateBackorder = false;
          } else {
            shouldCreateBackorder = dto.createBackorder !== false;
          }
        }

        if (shouldCreateBackorder) {
          const remaining: LineCreate[] = [];
          op.lines.forEach((line) => {
            const rest = line.plannedQuantity.sub(doneByLine.get(line.id) ?? ZERO);
            if (rest.gt(0)) {
              remaining.push({
                tenantId,
                companyId,
                sequence: remaining.length + 1,
                productId: line.productId,
                uomId: line.uomId,
                plannedQuantity: rest,
                // The rest of a return stays a return of the same line, with the same lot
                lotId: line.lotId,
                lotNumberSnapshot: line.lotNumberSnapshot,
                returnOfLineId: line.returnOfLineId,
                salesOrderLineId: line.salesOrderLineId,
                purchaseOrderLineId: line.purchaseOrderLineId,
              });
            }
          });
          if (remaining.length > 0) {
            const documentNumber = await this.repo.generateDocumentNumber(
              tx,
              tenantId,
              companyId,
              op.type,
              opConfig?.sequencePrefix,
            );
            const backorder = await tx.stockOperation.create({
              data: {
                tenantId,
                companyId,
                documentNumber,
                type: op.type,
                warehouseId: op.warehouseId,
                sourceLocationId: op.sourceLocationId,
                destinationLocationId: op.destinationLocationId,
                partnerId: op.partnerId,
                salesOrderId: op.salesOrderId,
                purchaseOrderId: op.purchaseOrderId,
                backorderOfId: op.id,
                // The backorder of a return is still a return: it is not checked against the order, and it counts negative there
                returnOfId: op.returnOfId,
                scheduledDate: op.scheduledDate,
                stepNumber: op.stepNumber,
                totalSteps: op.totalSteps,
                notes: `Sisa (backorder) dari ${op.documentNumber}`,
                createdById: actor.userId,
                lines: { create: remaining },
              },
            });
            backorderId = backorder.id;
            // Odoo: what was reserved and not delivered stays reserved for the backorder
            if (hadReservation) {
              const complete = await this.reserveFor(tx, tenantId, companyId, backorder.id);
              await tx.stockOperation.update({
                where: { id: backorder.id },
                data: complete ? { status: 'READY', version: { increment: 1 } } : { reservationRequestedAt: new Date(), version: { increment: 1 } },
              });
            }

            // What is left travels the same route: it gets its own copy of every step that follows this one,
            // otherwise the goods of a backorder would stop at the first step (e.g. stay in the input location)
            let previousOld = op.id;
            let previousNew = backorder.id;
            for (;;) {
              const step = await tx.stockOperation.findFirst({ where: { chainedPredecessorId: previousOld, companyId } });
              if (!step) break;
              const copyNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, step.type);
              const copy = await tx.stockOperation.create({
                data: {
                  tenantId,
                  companyId,
                  documentNumber: copyNumber,
                  type: step.type,
                  status: 'DRAFT',
                  warehouseId: step.warehouseId,
                  sourceLocationId: step.sourceLocationId,
                  destinationLocationId: step.destinationLocationId,
                  partnerId: step.partnerId,
                  salesOrderId: step.salesOrderId,
                  purchaseOrderId: step.purchaseOrderId,
                  stepNumber: step.stepNumber,
                  totalSteps: step.totalSteps,
                  chainedPredecessorId: previousNew,
                  scheduledDate: step.scheduledDate,
                  notes: step.notes,
                  createdById: actor.userId,
                  lines: { create: remaining.map(({ lotId: _lot, lotNumberSnapshot: _lotNumber, returnOfLineId: _returnLine, ...line }) => line) },
                },
                select: { id: true },
              });
              previousOld = step.id;
              previousNew = copy.id;
            }
          }
        }

        await this.bumpStatus(tx, op.id, companyId, dto.version, ['DRAFT', 'READY'], {
          status: 'DONE',
          reservationRequestedAt: null,
          validatedAt: now,
          validatedById: actor.userId,
        });

        // Chained multi-step routing (pick -> pack -> ship, receive -> check -> store): the next step takes exactly what this
        // step moved, lot by lot, and is ready when its stock is reserved. Lines are matched by the order line they serve: one
        // order line may have been split over several lots by the reservation.
        const keyOf = (l: { salesOrderLineId: string | null; purchaseOrderLineId: string | null; sequence: number }) => l.salesOrderLineId ?? l.purchaseOrderLineId ?? `seq:${l.sequence}`;
        const movedBy = new Map<string, { total: Prisma.Decimal; lots: Array<{ lotId: string; lotNumber: string; qty: Prisma.Decimal }> }>();
        for (const l of op.lines) {
          const done = doneByLine.get(l.id) ?? ZERO;
          if (!done.gt(0)) continue;
          const lot = lineLotUpdates.get(l.id) ?? (l.lotId ? { lotId: l.lotId, lotNumber: l.lotNumberSnapshot ?? '' } : null);
          const m = movedBy.get(keyOf(l)) ?? { total: ZERO, lots: [] };
          m.total = m.total.add(done);
          if (lot) m.lots.push({ ...lot, qty: done });
          movedBy.set(keyOf(l), m);
        }
        const successors = await tx.stockOperation.findMany({
          where: { chainedPredecessorId: op.id, companyId, status: 'DRAFT' },
          include: { lines: { orderBy: { sequence: 'asc' } } },
        });
        for (const succ of successors) {
          let nextSequence = Math.max(0, ...succ.lines.map((l) => l.sequence)) + 1;
          for (const sl of succ.lines) {
            const m = movedBy.get(keyOf(sl));
            if (!m) {
              await tx.stockOperationLine.delete({ where: { id: sl.id } });
              continue;
            }
            const [first, ...others] = m.lots;
            await tx.stockOperationLine.update({
              where: { id: sl.id },
              data: { plannedQuantity: first ? first.qty : m.total, ...(first ? { lotId: first.lotId, lotNumberSnapshot: first.lotNumber } : {}) },
            });
            const extra = others.map((o) => ({ qty: o.qty, lotId: o.lotId as string | null, lotNumber: o.lotNumber as string | null }));
            const uncovered = m.lots.length > 0 ? m.total.sub(m.lots.reduce((a, o) => a.add(o.qty), ZERO)) : ZERO;
            if (uncovered.gt(0)) extra.push({ qty: uncovered, lotId: null, lotNumber: null });
            for (const x of extra) {
              await tx.stockOperationLine.create({
                data: {
                  tenantId,
                  companyId,
                  operationId: succ.id,
                  sequence: nextSequence++,
                  productId: sl.productId,
                  uomId: sl.uomId,
                  plannedQuantity: x.qty,
                  lotId: x.lotId,
                  lotNumberSnapshot: x.lotNumber,
                  salesOrderLineId: sl.salesOrderLineId,
                  purchaseOrderLineId: sl.purchaseOrderLineId,
                },
              });
            }
          }
          if ((await tx.stockOperationLine.count({ where: { operationId: succ.id } })) === 0) {
            await this.cancelLocked(tx, succ.id, companyId, succ.version, `Nothing was moved by ${op.documentNumber}`);
            continue;
          }
          // Ready when everything is reserved; otherwise it waits (and reserves again when stock arrives)
          // (a type that reserves manually or by date leaves it to the user or the scheduler)
          const auto = await this.reservesAutomatically(tx, succ.id);
          const complete = auto ? await this.reserveFor(tx, tenantId, companyId, succ.id) : false;
          await tx.stockOperation.update({
            where: { id: succ.id },
            data: complete ? { status: 'READY', reservationRequestedAt: null, version: { increment: 1 } } : auto ? { reservationRequestedAt: new Date(), version: { increment: 1 } } : { version: { increment: 1 } },
          });
        }

        // Stock arrived or was freed here: operations waiting for it get their turn after this transaction
        return {
          documentNumber: op.documentNumber,
          type: op.type,
          movements: movements.length,
          backorderId,
          locationIds: [op.sourceLocationId, op.destinationLocationId],
          productIds: Array.from(new Set(op.lines.map((l) => l.productId))),
          salesOrderId: op.salesOrderId,
          purchaseOrderId: op.purchaseOrderId,
        };
      }, TX_OPTIONS);
    } catch (err) {
      // The unique movement-per-line key is the last line of defence against double posting
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('This operation was already posted by another process');
      }
      throw err;
    }

    await this.log(actor, 'inventory.operation.validated', id, {
      documentNumber: outcome.documentNumber,
      type: outcome.type,
      movements: outcome.movements,
      backorderId: outcome.backorderId,
    });

    await this.assignWaiting(actor, outcome.locationIds, outcome.productIds);
    // What was delivered or received changes the receipt and billing status of the order behind it (Invoicing listens)
    const orderLink = outcome.salesOrderId ? { kind: 'sales' as const, orderId: outcome.salesOrderId } : outcome.purchaseOrderId ? { kind: 'purchase' as const, orderId: outcome.purchaseOrderId } : null;
    if (orderLink) await this.events.emit('inventory.order-operation.validated', { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, ...orderLink });
    const operation = await this.getOperation(actor, id);
    const backorder = operation.backorders.find((b) => b.id === outcome.backorderId) ?? null;
    return { operation, backorder };
  }

  /**
   * Create and post a DONE operation inside the caller's transaction, with the same guarantees as `validate`:
   * per-product locks, availability against on-hand minus reservations, one movement per line.
   * The caller owns the transaction, so a failure anywhere rolls the stock effect back with it.
   */
  async postImmediate(tx: Prisma.TransactionClient, actor: InventoryActor, req: ImmediateStockRequest): Promise<ImmediateStockResult> {
    const { tenantId, companyId } = actor;
    if (req.lines.length === 0) throw new BadRequestException('The stock document has no lines');
    const location = await tx.stockLocation.findFirst({
      where: { id: req.locationId, tenantId, companyId, isActive: true, type: 'INTERNAL' },
      select: { id: true, warehouseId: true },
    });
    if (!location) throw new BadRequestException('Stock location not found, inactive, or not an internal location of this company');
    const virtual = await this.warehouses.ensureVirtualLocations(tx, tenantId, companyId);
    const [sourceLocationId, destinationLocationId] =
      req.type === 'DELIVERY' ? [location.id, virtual.CUSTOMER] : [virtual.CUSTOMER, location.id];

    const [products, uoms] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: req.lines.map((l) => l.productId) }, tenantId, companyId },
        select: { id: true, name: true, productType: true, trackingMethod: true, baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true, roundingPrecision: true } } },
      }),
      tx.uom.findMany({ where: { id: { in: req.lines.map((l) => l.uomId) }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true, roundingPrecision: true } }),
    ]);
    const prepared = req.lines.map((l) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can have their stock moved');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      // (not rounded: the quantity also prices the sale of the module that posts it)
      return { ...l, product, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    });

    await this.ledger.lockProducts(tx, companyId, prepared.map((l) => l.productId));
    if (req.type === 'DELIVERY') {
      const required = new Map<string, Prisma.Decimal>();
      for (const l of prepared) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
      await this.assertAvailable(tx, companyId, location.id, undefined, required, prepared.map((l) => ({ productId: l.productId, product: l.product })));
    }

    // Lots: the lot a line names, else (a sale of a tracked product) the earliest-expiring free lots
    type LottedLine = (typeof prepared)[number] & { lotId: string | null; lotNumber: string | null; origIndex: number };
    const lotted: LottedLine[] = [];
    const takenLots = new Map<string, Prisma.Decimal>();
    // A lot the cashier named is taken before any lot is auto-picked, whatever the order of the lines, so a line without a lot never draws it again
    for (const l of prepared) if (l.lotId && req.type === 'DELIVERY') takenLots.set(lotAtKey(l.lotId, location.id), (takenLots.get(lotAtKey(l.lotId, location.id)) ?? ZERO).add(l.base));
    for (const [i, l] of prepared.entries()) {
      const tracked = l.product.trackingMethod !== 'NONE';
      if (l.lotId) {
        const lot = await tx.lotSerial.findFirst({ where: { id: l.lotId, tenantId, companyId, productId: l.productId }, select: { id: true, lotNumber: true } });
        if (!lot) throw new BadRequestException(`The lot does not belong to "${l.product.name}"`);
        if (l.product.trackingMethod === 'SERIAL' && !l.base.eq(1)) throw new BadRequestException(`Serial-numbered "${l.product.name}" moves one unit per serial`);
        lotted.push({ ...l, lotId: lot.id, lotNumber: lot.lotNumber, origIndex: i });
        continue;
      }
      if (!tracked || req.type !== 'DELIVERY') {
        lotted.push({ ...l, lotId: null, lotNumber: null, origIndex: i });
        continue;
      }
      const { picks } = await this.fefo.autoPick(tx, actor, l.productId, location.id, l.base, l.product.trackingMethod === 'SERIAL', { taken: takenLots });
      let left = l.quantity;
      let covered = ZERO;
      for (const pk of picks) {
        takenLots.set(lotAtKey(pk.lotId, pk.locationId), (takenLots.get(lotAtKey(pk.lotId, pk.locationId)) ?? ZERO).add(pk.base));
        const quantity = pk.base.eq(l.base) ? l.quantity : l.quantity.mul(pk.base).div(l.base);
        left = left.sub(quantity);
        covered = covered.add(pk.base);
        lotted.push({ ...l, quantity, base: pk.base, lotId: pk.lotId, lotNumber: pk.lotNumber, origIndex: i });
      }
      if (left.gt(0) || picks.length === 0) lotted.push({ ...l, quantity: picks.length === 0 ? l.quantity : left, base: l.base.sub(covered), lotId: null, lotNumber: null, origIndex: i });
    }
    // Every lot that leaves (named or picked) is checked for the sum of what this sale takes from it: one lot or serial cannot go out twice
    if (req.type === 'DELIVERY') {
      const named = lotted.filter((l) => l.lotId);
      if (named.length > 0) await this.assertLotBalances(tx, actor, location.id, named.map((l) => ({ productId: l.productId, lotId: l.lotId, base: l.base, product: { name: l.product.name } })));
    }

    const now = new Date();
    const rows = req.type === 'DELIVERY' ? await this.spreadSource(tx, companyId, sourceLocationId, lotted) : lotted.map((l, i) => ({ ...l, fromLocationId: null as string | null, srcIndex: i }));
    const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, req.type);
    const op = await tx.stockOperation.create({
      data: {
        tenantId,
        companyId,
        documentNumber,
        type: req.type,
        status: 'DONE',
        warehouseId: location.warehouseId,
        sourceLocationId,
        destinationLocationId,
        partnerId: req.partnerId ?? null,
        notes: req.notes,
        scheduledDate: now,
        validatedAt: now,
        validatedById: actor.userId,
        createdById: actor.userId,
        lines: {
          create: rows.map((l, i) => ({
            tenantId,
            companyId,
            sequence: i + 1,
            productId: l.productId,
            uomId: l.uomId,
            plannedQuantity: l.quantity,
            doneQuantity: l.quantity,
            sourceLocationId: l.fromLocationId,
            lotId: l.lotId,
            lotNumberSnapshot: l.lotNumber,
          })),
        },
      },
      include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
    });
    await tx.stockMovement.createMany({
      data: rows.map((l, i) => ({
        tenantId,
        companyId,
        operationId: op.id,
        operationLineId: op.lines[i]!.id,
        productId: l.productId,
        sourceLocationId: l.fromLocationId ?? sourceLocationId,
        destinationLocationId,
        quantity: l.quantity,
        uomId: l.uomId,
        baseQuantity: l.base,
        lotId: l.lotId,
        lotNumberSnapshot: l.lotNumber,
        effectiveAt: now,
        createdById: actor.userId,
      })),
    });
    await this.valuation.recordOperationValuation(tx, actor, op.id);
    return { operationId: op.id, documentNumber, lineIds: prepared.map((_, k) => op.lines[rows.findIndex((r) => lotted[r.srcIndex]!.origIndex === k)]!.id) };
  }

  /**
   * Post the stock side of a finished manufacturing order inside the caller's transaction:
   *   1. consume: components INTERNAL -> PRODUCTION (valued at their cost, Dr WIP / Cr Inventory),
   *   2. work-order cost: Dr WIP / Cr Production Absorbed,
   *   3. produce: PRODUCTION -> finished location at components + work-order cost (Dr Inventory / Cr WIP).
   * WIP therefore nets to zero for the order. Only goods products of the company can be consumed or produced.
   */
  async postProduction(tx: Prisma.TransactionClient, actor: InventoryActor, req: ProductionStockRequest): Promise<ProductionStockResult> {
    const { tenantId, companyId } = actor;
    if (req.consume.length === 0) throw new BadRequestException('The order consumes no components');
    if (!req.produce.quantity.gt(0)) throw new BadRequestException('The produced quantity must be greater than 0');
    const [from, to] = await Promise.all([
      tx.stockLocation.findFirst({ where: { id: req.componentLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
      tx.stockLocation.findFirst({ where: { id: req.finishedLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
    ]);
    if (!from) throw new BadRequestException('The component location was not found, is inactive, or is not an internal location of this company');
    if (!to) throw new BadRequestException('The finished goods location was not found, is inactive, or is not an internal location of this company');
    const virtual = await this.warehouses.ensureVirtualLocations(tx, tenantId, companyId);

    const extra = req.byProducts ?? [];
    const productIds = Array.from(new Set([...req.consume.map((l) => l.productId), req.produce.productId, ...extra.map((x) => x.productId)]));
    const [products, uoms] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: productIds }, tenantId, companyId },
        select: {
          id: true,
          name: true,
          productType: true,
          trackingMethod: true,
          useExpirationDate: true,
          expirationTimeDays: true,
          useTimeDays: true,
          removalTimeDays: true,
          alertTimeDays: true,
          baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } },
        },
      }),
      tx.uom.findMany({ where: { id: { in: [...req.consume.map((l) => l.uomId), req.produce.uomId, ...extra.map((x) => x.uomId)] }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true } }),
    ]);
    const prepare = <T extends { productId: string; uomId: string; quantity: Prisma.Decimal }>(l: T) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can be consumed or produced');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      return { ...l, product, uom, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    };
    const consume = req.consume.map(prepare);
    for (const l of consume) {
      const tracked = l.product.trackingMethod !== 'NONE';
      if (tracked && !l.lotId) throw new BadRequestException(`Choose the lot or serial of "${l.product.name}" that is consumed`);
      if (!tracked && l.lotId) throw new BadRequestException(`"${l.product.name}" is not tracked by lot or serial`);
      if (l.product.trackingMethod === 'SERIAL' && !l.quantity.eq(1)) throw new BadRequestException(`Serial-numbered "${l.product.name}" is consumed one unit per serial`);
    }
    const produce = prepare(req.produce);
    const byProductLines = extra.map((x) => ({ ...prepare(x), costShare: x.costShare, lots: x.lots }));

    await this.ledger.lockProducts(tx, companyId, productIds);
    const required = new Map<string, Prisma.Decimal>();
    for (const l of consume) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
    await this.assertAvailable(tx, companyId, from.id, undefined, required, consume.map((l) => ({ productId: l.productId, product: l.product })), req.holdSource);

    // Each consumed lot must exist for the product and hold enough at the component location (several lines can draw on one lot)
    const perLot = new Map<string, { base: Prisma.Decimal; name: string }>();
    for (const l of consume) if (l.lotId) perLot.set(l.lotId, { base: (perLot.get(l.lotId)?.base ?? ZERO).add(l.base), name: l.product.name });
    const lotRows = perLot.size ? await tx.lotSerial.findMany({ where: { id: { in: Array.from(perLot.keys()) }, tenantId, companyId }, select: { id: true, lotNumber: true, productId: true } }) : [];
    for (const l of consume) {
      if (l.lotId && lotRows.find((r) => r.id === l.lotId)?.productId !== l.productId) throw new BadRequestException(`The lot does not belong to "${l.product.name}"`);
    }
    for (const [lotId, need] of perLot) {
      const onHandOfLot = (await this.ledger.onHandOfLots(tx, companyId, from.id, [lotId])).get(lotId) ?? ZERO;
      // What other documents hold on the lot is not available; this order's own hold is
      const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, from.id, [lotId], req.holdSource)).get(lotId) ?? ZERO;
      const reservedOnLot = (await this.ledger.reservedOnLots(tx, companyId, from.id, [lotId])).get(lotId) ?? ZERO;
      const balance = onHandOfLot.sub(heldOnLot).sub(reservedOnLot);
      if (balance.lt(need.base)) throw new BadRequestException(`Insufficient stock for lot "${lotRows.find((r) => r.id === lotId)?.lotNumber}" of "${need.name}" at ${req.reference}'s component location. Available: ${balance.toString()}, needed: ${need.base.toString()}`);
    }

    const now = new Date();
    const lotNumberOf = new Map(lotRows.map((r) => [r.id, r.lotNumber]));
    type Line = ReturnType<typeof prepare> & { unitCost?: Prisma.Decimal; totalValue?: Prisma.Decimal; lotId?: string | null; lotNumber?: string | null };
    const post = async (source: string, destination: string, warehouseId: string | null, notes: string, lines: Line[]) => {
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, 'PRODUCTION');
      const spread = await this.spreadSource(tx, companyId, source, lines);
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: 'PRODUCTION',
          status: 'DONE',
          warehouseId,
          sourceLocationId: source,
          destinationLocationId: destination,
          notes,
          scheduledDate: now,
          validatedAt: now,
          validatedById: actor.userId,
          createdById: actor.userId,
          lines: { create: spread.map((l, i) => ({ tenantId, companyId, sequence: i + 1, productId: l.productId, uomId: l.uomId, plannedQuantity: l.quantity, doneQuantity: l.quantity, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null, sourceLocationId: l.fromLocationId })) },
        },
        include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
      });
      await tx.stockMovement.createMany({
        data: spread.map((l, i) => ({
          tenantId,
          companyId,
          operationId: op.id,
          operationLineId: op.lines[i]!.id,
          productId: l.productId,
          sourceLocationId: l.fromLocationId ?? source,
          destinationLocationId: destination,
          quantity: l.quantity,
          uomId: l.uomId,
          baseQuantity: l.base,
          lotId: l.lotId ?? null,
          lotNumberSnapshot: l.lotNumber ?? null,
          effectiveAt: now,
          createdById: actor.userId,
          ...(l.unitCost ? { unitCost: l.unitCost, totalValue: l.totalValue ?? ZERO } : {}),
        })),
      });
      return op;
    };

    // 1. Components leave stock for the Production location; the valuation prices them
    const consumeOp = await post(from.id, virtual.PRODUCTION, from.warehouseId, `Konsumsi bahan ${req.reference}`, consume.map((l) => ({ ...l, lotNumber: l.lotId ? (lotNumberOf.get(l.lotId) ?? null) : null })));
    await this.valuation.recordOperationValuation(tx, actor, consumeOp.id);
    const movements = await tx.stockMovement.findMany({ where: { operationId: consumeOp.id }, orderBy: { operationLine: { sequence: 'asc' } }, select: { productId: true, unitCost: true, totalValue: true } });
    const components = movements.map((m) => ({ productId: m.productId, totalValue: new Prisma.Decimal(m.totalValue), unitCost: new Prisma.Decimal(m.unitCost) }));
    const materialCost = components.reduce((a, c) => a.add(c.totalValue), ZERO);

    // 2. Work-order cost goes into WIP as well
    const laborCost = req.laborCost.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const laborEntryId = laborCost.gt(0) ? await this.valuation.postProductionLabor(tx, actor, consumeOp.id, req.reference, laborCost) : null;

    // 3. Finished goods (and by-products) enter stock at the accumulated cost, one line per lot or serial for tracked products
    const totalCost = materialCost.add(laborCost);
    const shares = byProductLines.map((x) => ({ x, total: totalCost.mul(x.costShare).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) }));
    const mainTotal = totalCost.sub(shares.reduce((a, sh) => a.add(sh.total), ZERO));
    const per = (total: Prisma.Decimal, base: Prisma.Decimal) => total.div(base).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const producedLots: ProductionStockResult['producedLots'] = [];

    const expand = async (item: ReturnType<typeof prepare> & { lots?: Array<{ lotNumber: string; quantity: Prisma.Decimal }> }, total: Prisma.Decimal): Promise<Line[]> => {
      const p = item.product;
      if (p.trackingMethod === 'NONE') return [{ ...item, unitCost: per(total, item.base), totalValue: total }];
      const parts = item.lots ?? [];
      if (parts.length === 0) throw new BadRequestException(`Give a lot or serial number to the produced "${p.name}"`);
      const sum = parts.reduce((a, l) => a.add(l.quantity), ZERO);
      if (!sum.eq(item.quantity)) throw new BadRequestException(`The lots of "${p.name}" add up to ${sum.toString()}, not ${item.quantity.toString()}`);
      if (p.trackingMethod === 'SERIAL' && parts.some((l) => !l.quantity.eq(1))) throw new BadRequestException(`Serial-numbered "${p.name}" is produced one unit per serial`);
      const out: Line[] = [];
      let left = total;
      for (const [i, part] of parts.entries()) {
        const lotNumber = part.lotNumber.trim();
        if (!lotNumber) throw new BadRequestException(`The lot number of "${p.name}" is empty`);
        const existing = await tx.lotSerial.findUnique({ where: { companyId_productId_lotNumber: { companyId, productId: p.id, lotNumber } } });
        let lot = existing;
        if (p.trackingMethod === 'SERIAL' && existing) throw new BadRequestException(`Serial "${lotNumber}" of "${p.name}" already exists`);
        if (!lot) {
          const expiration = p.useExpirationDate && p.expirationTimeDays ? new Date(now.getTime() + p.expirationTimeDays * 86400000) : null;
          lot = await tx.lotSerial.create({
            data: { tenantId, companyId, productId: p.id, lotNumber, expirationDate: expiration, ...lotDatesFor(p, expiration) },
          });
        }
        const base = toBaseQuantity(part.quantity, item.uom.conversionFactor, p.baseUom.conversionFactor);
        const lineTotal = i === parts.length - 1 ? left : total.mul(base).div(item.base).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        left = left.sub(lineTotal);
        out.push({ ...item, quantity: part.quantity, base, lotId: lot.id, lotNumber, unitCost: per(lineTotal, base), totalValue: lineTotal });
        producedLots.push({ productId: p.id, lotId: lot.id, lotNumber, quantity: part.quantity });
      }
      return out;
    };

    const mainLines = await expand({ ...produce, lots: req.produce.lots }, mainTotal);
    const byLines: Line[][] = [];
    for (const { x, total } of shares) byLines.push(await expand(x, total));
    const produceOp = await post(virtual.PRODUCTION, to.id, to.warehouseId, `Hasil produksi ${req.reference}`, [...mainLines, ...byLines.flat()]);
    await this.valuation.recordOperationValuation(tx, actor, produceOp.id);
    return {
      consumeOperationId: consumeOp.id,
      produceOperationId: produceOp.id,
      laborEntryId,
      materialCost,
      totalCost: mainTotal,
      unitCost: per(mainTotal, produce.base),
      components,
      byProducts: shares.map(({ x, total }) => ({ productId: x.productId, totalValue: total, unitCost: per(total, x.base) })),
      producedLots,
    };
  }

  /** Lines of an immediate document: goods only, a unit of the product's own kind, and a lot for tracked products. */
  private async prepareLines(tx: Prisma.TransactionClient, actor: InventoryActor, raw: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }>) {
    const { tenantId, companyId } = actor;
    const [products, uoms] = await Promise.all([
      tx.product.findMany({ where: { id: { in: raw.map((l) => l.productId) }, tenantId, companyId }, select: { id: true, name: true, productType: true, trackingMethod: true, baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } } } }),
      tx.uom.findMany({ where: { id: { in: raw.map((l) => l.uomId) }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true } }),
    ]);
    return raw.map((l) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can have their stock moved');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      const tracked = product.trackingMethod !== 'NONE';
      if (tracked && !l.lotId) throw new BadRequestException(`Choose the lot or serial of "${product.name}"`);
      if (!tracked && l.lotId) throw new BadRequestException(`"${product.name}" is not tracked by lot or serial`);
      if (product.trackingMethod === 'SERIAL' && !l.quantity.eq(1)) throw new BadRequestException(`Serial-numbered "${product.name}" moves one unit per serial`);
      return { ...l, product, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    });
  }

  /** Each lot must belong to the product and hold enough at the location (several lines can draw on one lot). */
  private async assertLotBalances(tx: Prisma.TransactionClient, actor: InventoryActor, locationId: string, lines: Array<{ productId: string; lotId?: string | null; base: Prisma.Decimal; product: { name: string } }>, ownHold?: { type: string; id: string }) {
    const { tenantId, companyId } = actor;
    const need = new Map<string, { base: Prisma.Decimal; name: string; productId: string }>();
    for (const l of lines) if (l.lotId) need.set(l.lotId, { base: (need.get(l.lotId)?.base ?? ZERO).add(l.base), name: l.product.name, productId: l.productId });
    if (need.size === 0) return new Map<string, string>();
    const lots = await tx.lotSerial.findMany({ where: { id: { in: Array.from(need.keys()) }, tenantId, companyId }, select: { id: true, lotNumber: true, productId: true } });
    for (const [lotId, n] of need) {
      const lot = lots.find((x) => x.id === lotId);
      if (!lot || lot.productId !== n.productId) throw new BadRequestException(`The lot does not belong to "${n.name}"`);
      const onHandOfLot = (await this.ledger.onHandOfLots(tx, companyId, locationId, [lotId])).get(lotId) ?? ZERO;
      const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, locationId, [lotId], ownHold)).get(lotId) ?? ZERO;
      const reservedOnLot = (await this.ledger.reservedOnLots(tx, companyId, locationId, [lotId])).get(lotId) ?? ZERO;
      const balance = onHandOfLot.sub(heldOnLot).sub(reservedOnLot);
      if (balance.lt(n.base)) throw new BadRequestException(`Insufficient stock for lot "${lot.lotNumber}" of "${n.name}": available ${balance.toString()}, needed ${n.base.toString()}`);
    }
    return new Map(lots.map((l) => [l.id, l.lotNumber]));
  }

  private async postPlain(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    d: { type: StockOperationType; source: string; destination: string; warehouseId: string | null; notes: string; lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; base: Prisma.Decimal; lotId?: string | null; lotNumber?: string | null }> },
  ) {
    const { tenantId, companyId } = actor;
    const now = new Date();
    const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, d.type);
    const spread = await this.spreadSource(tx, companyId, d.source, d.lines);
    const op = await tx.stockOperation.create({
      data: {
        tenantId,
        companyId,
        documentNumber,
        type: d.type,
        status: 'DONE',
        warehouseId: d.warehouseId,
        sourceLocationId: d.source,
        destinationLocationId: d.destination,
        notes: d.notes,
        scheduledDate: now,
        validatedAt: now,
        validatedById: actor.userId,
        createdById: actor.userId,
        lines: { create: spread.map((l, i) => ({ tenantId, companyId, sequence: i + 1, productId: l.productId, uomId: l.uomId, plannedQuantity: l.quantity, doneQuantity: l.quantity, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null, sourceLocationId: l.fromLocationId })) },
      },
      include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
    });
    await tx.stockMovement.createMany({
      data: spread.map((l, i) => ({ tenantId, companyId, operationId: op.id, operationLineId: op.lines[i]!.id, productId: l.productId, sourceLocationId: l.fromLocationId ?? d.source, destinationLocationId: d.destination, quantity: l.quantity, uomId: l.uomId, baseQuantity: l.base, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null, effectiveAt: now, createdById: actor.userId })),
    });
    return { id: op.id, documentNumber, lineIds: op.lines.map((l) => l.id) };
  }

  /**
   * An internal transfer posted at once (sending components to a subcontractor). Both locations are owned, so the stock
   * only changes place and nothing is valued. The goods must be available: held or reserved stock does not count.
   */
  async postTransfer(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    req: { fromLocationId: string; toLocationId: string; notes: string; lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }> },
  ): Promise<{ operationId: string; documentNumber: string }> {
    const { tenantId, companyId } = actor;
    if (req.lines.length === 0) throw new BadRequestException('The transfer has no lines');
    if (req.fromLocationId === req.toLocationId) throw new BadRequestException('The source and destination are the same location');
    const [from, to] = await Promise.all([
      tx.stockLocation.findFirst({ where: { id: req.fromLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
      tx.stockLocation.findFirst({ where: { id: req.toLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
    ]);
    if (!from || !to) throw new BadRequestException('Both locations must be active internal locations of this company');
    const lines = await this.prepareLines(tx, actor, req.lines);
    await this.ledger.lockProducts(tx, companyId, lines.map((l) => l.productId));
    const required = new Map<string, Prisma.Decimal>();
    for (const l of lines) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
    await this.assertAvailable(tx, companyId, from.id, undefined, required, lines.map((l) => ({ productId: l.productId, product: l.product })));
    const lotNumbers = await this.assertLotBalances(tx, actor, from.id, lines);
    const op = await this.postPlain(tx, actor, { type: 'INTERNAL_TRANSFER', source: from.id, destination: to.id, warehouseId: from.warehouseId ?? to.warehouseId, notes: req.notes, lines: lines.map((l) => ({ ...l, lotNumber: l.lotId ? (lotNumbers.get(l.lotId) ?? null) : null })) });
    return { operationId: op.id, documentNumber: op.documentNumber };
  }

  /**
   * The components of a subcontracted receipt leave the Subcontracting location for Production (valued at cost,
   * Dr WIP / Cr Inventory). The finished goods are not moved: they arrive with the vendor's receipt.
   */
  async postSubcontractConsumption(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    req: { locationId: string; reference: string; lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }> },
  ): Promise<{ operationId: string; documentNumber: string; materialCost: Prisma.Decimal; components: Array<{ productId: string; totalValue: Prisma.Decimal }> }> {
    const { tenantId, companyId } = actor;
    const from = await tx.stockLocation.findFirst({ where: { id: req.locationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true, code: true } });
    if (!from) throw new BadRequestException('The subcontracting location was not found');
    const virtual = await this.warehouses.ensureVirtualLocations(tx, tenantId, companyId);
    const lines = await this.prepareLines(tx, actor, req.lines);
    await this.ledger.lockProducts(tx, companyId, lines.map((l) => l.productId));
    const required = new Map<string, Prisma.Decimal>();
    for (const l of lines) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
    await this.assertAvailable(tx, companyId, from.id, undefined, required, lines.map((l) => ({ productId: l.productId, product: l.product })));
    const lotNumbers = await this.assertLotBalances(tx, actor, from.id, lines);
    const op = await this.postPlain(tx, actor, { type: 'PRODUCTION', source: from.id, destination: virtual.PRODUCTION, warehouseId: from.warehouseId, notes: `Konsumsi bahan subkontrak ${req.reference}`, lines: lines.map((l) => ({ ...l, lotNumber: l.lotId ? (lotNumbers.get(l.lotId) ?? null) : null })) });
    await this.valuation.recordOperationValuation(tx, actor, op.id);
    const movements = await tx.stockMovement.findMany({ where: { operationId: op.id }, orderBy: { operationLine: { sequence: 'asc' } }, select: { productId: true, totalValue: true } });
    const components = movements.map((m) => ({ productId: m.productId, totalValue: new Prisma.Decimal(m.totalValue) }));
    return { operationId: op.id, documentNumber: op.documentNumber, materialCost: components.reduce((a, c) => a.add(c.totalValue), ZERO), components };
  }

  async cancel(actor: InventoryActor, id: string, dto: CancelStockOperationDto): Promise<StockOperationDetailDto> {
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, dto.version);
      if (op.status !== 'DRAFT' && op.status !== 'READY') {
        throw new BadRequestException(`An operation with status ${op.status} cannot be cancelled`);
      }
      await this.cancelLocked(tx, op.id, actor.companyId, dto.version, dto.reason.trim());
      return { documentNumber: op.documentNumber, locationId: op.sourceLocationId, productIds: Array.from(new Set(op.lines.map((l) => l.productId))) };
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.cancelled', id, { documentNumber: documentNumber.documentNumber, reason: dto.reason.trim() });
    await this.assignWaiting(actor, [documentNumber.locationId], documentNumber.productIds);
    return this.getOperation(actor, id);
  }

  async remove(actor: InventoryActor, id: string): Promise<void> {
    const freed = await this.prisma.$transaction(async (tx) => {
      const found = await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, id);
      if (!found) throw new NotFoundException('Stock operation not found');
      const op = await tx.stockOperation.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          documentNumber: true,
          status: true,
          sourceLocationId: true,
          lines: { select: { productId: true } },
          _count: { select: { movements: true, backorders: true, returns: true, chainedSuccessors: true } },
        },
      });
      if (op.status !== 'DRAFT' && op.status !== 'CANCELLED') {
        throw new BadRequestException(`Only DRAFT or CANCELLED stock operations can be deleted (current status: ${op.status})`);
      }
      if (op._count.movements > 0) {
        throw new BadRequestException('An operation with posted stock movements cannot be deleted');
      }
      if (op._count.backorders > 0 || op._count.returns > 0 || op._count.chainedSuccessors > 0) {
        throw new BadRequestException('Cannot delete an operation referenced by linked backorders, returns, or chained steps');
      }
      await this.releaseReservations(tx, op.id, 'RELEASED');
      await tx.stockReservation.deleteMany({ where: { operationLine: { operationId: op.id } } });
      await tx.stockOperationLine.deleteMany({ where: { operationId: op.id } });
      await tx.stockOperation.delete({ where: { id: op.id } });
      return { documentNumber: op.documentNumber, locationId: op.sourceLocationId, productIds: Array.from(new Set(op.lines.map((l) => l.productId))) };
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.deleted', id, { documentNumber: freed.documentNumber });
    if (freed.productIds.length > 0) {
      await this.assignWaiting(actor, [freed.locationId], freed.productIds);
    }
  }

  // -------------------------------------------------------------
  // SALES / PURCHASE INTEGRATION
  // -------------------------------------------------------------

  /**
   * Idempotently ensure an open receipt/delivery exists for the outstanding quantities of a confirmed order.
   * Serialized per order with a row lock, so retries and concurrent calls never create duplicates.
   */
  /**
   * `only` (an order edit): base quantities per order line for which a new chain of documents is created, whatever is open
   * already, instead of everything that is outstanding.
   */
  async ensureOperationForOrder(actor: InventoryActor, kind: OrderKind, orderId: string, only?: Map<string, Prisma.Decimal>): Promise<{ operation: LinkedOperationRef | null; created: boolean }> {
    const { tenantId, companyId } = actor;
    const type: StockOperationType = kind === 'sales' ? 'DELIVERY' : 'RECEIPT';
    // A sales order delivers from the warehouse chosen on the order (an order for JKT01 used to ship from the oldest warehouse)
    // A purchase order receives into the warehouse chosen on it (Odoo "Deliver To"); without one, the default receiving warehouse
    const orderWarehouseId = kind === 'sales'
      ? ((await this.prisma.salesOrder.findFirst({ where: { id: orderId, tenantId, companyId }, select: { warehouseId: true } }))?.warehouseId ?? null)
      : ((await this.prisma.purchaseOrder.findFirst({ where: { id: orderId, tenantId, companyId }, select: { warehouseId: true } }))?.warehouseId ?? null);
    const locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, type, { warehouseId: orderWarehouseId });

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = kind === 'sales'
        ? await this.ledger.lockSalesOrder(tx, tenantId, companyId, orderId)
        : await this.ledger.lockPurchaseOrder(tx, tenantId, companyId, orderId);
      if (!locked) throw new NotFoundException(kind === 'sales' ? 'Sales order not found' : 'Purchase order not found');
      if (locked.status !== 'CONFIRMED') {
        throw new BadRequestException('Stock documents can only be created for CONFIRMED orders');
      }

      const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
      const open = await tx.stockOperation.findFirst({
        where: { companyId, ...link, status: { in: ['DRAFT', 'READY'] } },
        select: { id: true, documentNumber: true, status: true, type: true },
        orderBy: { createdAt: 'asc' },
      });
      if (open && !only) return { operation: open, created: false };

      const lineInclude = {
        product: { select: { productType: true, baseUom: { select: { conversionFactor: true } } } },
        uom: { select: { conversionFactor: true } },
      } as const;
      let partnerId: string;
      let documentRef: string;
      let scheduledDate: Date;
      let orderLines: Array<{ id: string; productId: string | null; uomId: string | null; quantity: Prisma.Decimal; product: { productType: string; baseUom: { conversionFactor: Prisma.Decimal } } | null; uom: { conversionFactor: Prisma.Decimal } | null }>;
      let salesWarehouse: any = null;
      if (kind === 'sales') {
        const order = await tx.salesOrder.findUniqueOrThrow({
          where: { id: orderId },
          select: { customerId: true, documentNumber: true, warehouseId: true },
        });
        partnerId = order.customerId;
        documentRef = order.documentNumber;
        scheduledDate = new Date();
        orderLines = await tx.salesOrderLine.findMany({ where: { salesOrderId: orderId, lineType: 'PRODUCT', isOptional: false }, include: lineInclude, orderBy: { sequence: 'asc' } });

        if (order.warehouseId) {
          salesWarehouse = await tx.warehouse.findUnique({
            where: { id: order.warehouseId },
            include: {
              stockLocation: true,
              outputLocation: true,
              packingLocation: true,
            },
          });
        }
      } else {
        const order = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: orderId },
          select: { vendorId: true, documentNumber: true, expectedArrivalDate: true },
        });
        partnerId = order.vendorId;
        documentRef = order.documentNumber;
        scheduledDate = order.expectedArrivalDate ?? new Date();
        orderLines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: orderId }, include: lineInclude, orderBy: { sequence: 'asc' } });
      }

      // Services and free-text lines never move stock
      const goods = orderLines.filter((l): l is typeof l & { productId: string; uom: { conversionFactor: Prisma.Decimal } } => Boolean(l.productId && l.uom && l.product?.productType === 'GOODS'));
      const posted = await this.ledger.postedForOrderLines(tx, kind === 'sales' ? 'salesOrderLineId' : 'purchaseOrderLineId', goods.map((l) => l.id));

      const lines: LineCreate[] = [];
      for (const l of goods) {
        const baseFactor = l.product!.baseUom.conversionFactor;
        const ordered = toBaseQuantity(l.quantity, l.uom.conversionFactor, baseFactor);
        const done = only ? ZERO : posted.get(l.id) ?? ZERO;
        const outstanding = only ? only.get(l.id) ?? ZERO : ordered.sub(done);
        if (outstanding.lte(0)) continue;
        lines.push({
          tenantId,
          companyId,
          sequence: lines.length + 1,
          productId: l.productId!,
          uomId: l.uomId!,
          plannedQuantity: done.isZero() && !only ? l.quantity : fromBaseQuantity(outstanding, l.uom.conversionFactor, baseFactor),
          ...(kind === 'sales' ? { salesOrderLineId: l.id } : { purchaseOrderLineId: l.id }),
        });
      }
      if (lines.length === 0) return { operation: null, created: false };

      // Multi-step routes (Odoo warehouse routes): the warehouse decides how many documents the order creates and in which order.
      //   delivery  ship_only | pick_ship | pick_pack_ship     stock -> (packing) -> output -> customer
      //   reception one_step | two_steps | three_steps         supplier -> input -> (quality) -> stock
      // Each step waits (DRAFT) for the one before it; the first is ready when its stock can be reserved.
      // (a purchase order has no warehouse of its own: its receipt goes to the stock location of a warehouse, which tells the route)
      const routeWarehouse = kind === 'sales'
        ? salesWarehouse
        : await tx.warehouse.findFirst({ where: { companyId, isActive: true, stockLocationId: locations.destinationLocationId } });
      const route = routeWarehouse ? routeSteps(kind, routeWarehouse, locations) : null;
      if (route && route.length > 1) {
        const created: Array<{ id: string; documentNumber: string; status: StockOperationStatus; type: StockOperationType }> = [];
        for (const [i, step] of route.entries()) {
          const stepNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, step.type);
          const op = await tx.stockOperation.create({
            data: {
              tenantId,
              companyId,
              documentNumber: stepNumber,
              type: step.type,
              status: 'DRAFT',
              warehouseId: routeWarehouse!.id,
              sourceLocationId: step.from,
              destinationLocationId: step.to,
              partnerId,
              ...link,
              stepNumber: i + 1,
              totalSteps: route.length,
              ...(i > 0 ? { chainedPredecessorId: created[i - 1]!.id } : {}),
              scheduledDate,
              notes: `${step.label} untuk ${documentRef}`,
              createdById: actor.userId,
              lines: { create: lines.map((l) => ({ ...l })) },
            },
            select: { id: true, documentNumber: true, status: true, type: true },
          });
          created.push(op);
        }
        // A first step that takes stock out reserves it now; when stock cannot cover it, it waits as a draft
        const first = created[0]!;
        if (OUTGOING_TYPES.includes(first.type) && (await this.reservesAutomatically(tx, first.id))) {
          if (await this.reserveFor(tx, tenantId, companyId, first.id)) {
            await tx.stockOperation.update({ where: { id: first.id }, data: { status: 'READY', version: { increment: 1 } } });
            first.status = 'READY';
          } else {
            await tx.stockOperation.update({ where: { id: first.id }, data: { reservationRequestedAt: new Date(), version: { increment: 1 } } });
          }
        }
        return { operation: first, created: true };
      }
      // Default 1-step operation creation
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, type);
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type,
          ...locations,
          partnerId,
          ...link,
          scheduledDate,
          notes: `Dibuat otomatis dari ${documentRef}`,
          createdById: actor.userId,
          lines: { create: lines },
        },
        select: { id: true, documentNumber: true, status: true, type: true },
      });
      // Odoo reservation method of the type: "at confirmation" reserves now, "manually" waits for Check availability, "by date" for
      // the scheduler. Short of stock the document waits (as a draft) and reserves again when stock arrives.
      if (OUTGOING_TYPES.includes(type) && (await this.reservesAutomatically(tx, op.id))) {
        if (await this.reserveFor(tx, tenantId, companyId, op.id)) {
          await tx.stockOperation.update({ where: { id: op.id }, data: { status: 'READY', version: { increment: 1 } } });
          op.status = 'READY';
        } else {
          await tx.stockOperation.update({ where: { id: op.id }, data: { reservationRequestedAt: new Date(), version: { increment: 1 } } });
        }
      }
      return { operation: op, created: true };
    }, TX_OPTIONS);

    if (result.created && result.operation) {
      await this.log(actor, 'inventory.operation.generated', result.operation.id, {
        documentNumber: result.operation.documentNumber,
        source: kind === 'sales' ? 'SalesOrder' : 'PurchaseOrder',
        orderId,
      });
    }
    return result;
  }

  /** Cancel every open operation of an order whose source document was cancelled. Completed operations are kept. */
  /**
   * The lines of a confirmed order were edited: its open stock documents follow (Odoo: the stock moves of a confirmed order are
   * changed with it). Every step of the route has to move the whole ordered quantity, so what a step still asks for is the ordered
   * quantity minus what that step already moved (for the delivery or receipt step, net of returns, as the order sees it). The open
   * documents of a step are brought to that quantity: a smaller one shrinks their lines (a line that reaches zero goes, a document
   * without lines is cancelled), a larger one grows the last of them, a new line of the order is added. A step that already moved
   * what was ordered is left alone, so an edit never strands goods in an intermediate location. When the first step has nothing open
   * but still has something to move (the order was delivered in full, then increased), a new chain of documents is created for it.
   * `lineIds` limits the work to the lines whose quantity or product changed: a price edit never creates or changes a document.
   */
  async syncOpenOperationsWithOrder(actor: InventoryActor, kind: OrderKind, orderId: string, lineIds?: string[], allowNew = true): Promise<void> {
    const { tenantId, companyId } = actor;
    const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
    const col = kind === 'sales' ? ('salesOrderLineId' as const) : ('purchaseOrderLineId' as const);
    const only = lineIds ? new Set(lineIds) : null;
    // A line removed from the order left the open documents (Inventory's hook): a document without lines has nothing to move
    if (allowNew) {
      await this.prisma.$transaction(async (tx) => {
        const empty = await tx.stockOperation.findMany({ where: { companyId, ...link, status: { in: ['DRAFT', 'READY'] }, returnOfId: null, lines: { none: {} } }, select: { id: true, version: true } });
        for (const op of empty) await this.cancelLocked(tx, op.id, companyId, op.version, 'The order no longer needs it');
      }, TX_OPTIONS);
    }
    if (only && only.size === 0) return;
    const freed: Array<{ locationId: string; productIds: string[] }> = [];
    const newChain = new Map<string, Prisma.Decimal>();

    await this.prisma.$transaction(async (tx) => {
      // The open documents of the order first (in id order), then the order: the same order as validating a delivery or receipt (the
      // document, then the order), so the two cannot wait for each other. The documents are read again below once locked: one that was
      // validated or cancelled meanwhile is no longer open and is left alone instead of being rewritten from an older read.
      const openIds = await tx.stockOperation.findMany({ where: { companyId, ...link, status: { in: ['DRAFT', 'READY'] }, returnOfId: null }, select: { id: true }, orderBy: { id: 'asc' } });
      for (const o of openIds) await this.ledger.lockOperation(tx, tenantId, companyId, o.id);
      const locked = kind === 'sales'
        ? await this.ledger.lockSalesOrder(tx, tenantId, companyId, orderId)
        : await this.ledger.lockPurchaseOrder(tx, tenantId, companyId, orderId);
      if (!locked || locked.status !== 'CONFIRMED') return;

      const lineInclude = {
        product: { select: { productType: true, baseUom: { select: { conversionFactor: true } } } },
        uom: { select: { conversionFactor: true } },
      } as const;
      const orderLines = kind === 'sales'
        ? await tx.salesOrderLine.findMany({ where: { salesOrderId: orderId, lineType: 'PRODUCT', isOptional: false }, include: lineInclude, orderBy: { sequence: 'asc' } })
        : await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: orderId }, include: lineInclude, orderBy: { sequence: 'asc' } });
      const goods = orderLines.filter((l) => Boolean(l.productId && l.uom && l.product?.productType === 'GOODS') && (!only || only.has(l.id)));
      if (goods.length === 0) return;

      // What each step already moved, per order line: raw movements of the step; the delivery or receipt step is read net of returns
      const posted = await this.ledger.postedForOrderLines(tx, col, goods.map((l) => l.id));
      const rawCol = Prisma.raw(`l."${col}"`);
      const moved = await tx.$queryRaw<Array<{ lineId: string; step: number; type: string; qty: Prisma.Decimal }>>`
        SELECT ${rawCol} AS "lineId", COALESCE(o."stepNumber", 1) AS step, o.type::text AS type, SUM(m."baseQuantity") AS qty
        FROM mod_inventory_movements m
        JOIN mod_inventory_operation_lines l ON l.id = m."operationLineId"
        JOIN mod_inventory_operations o ON o.id = m."operationId"
        WHERE ${rawCol} IN (${Prisma.join(goods.map((g) => g.id))}) AND o."returnOfId" IS NULL
        GROUP BY ${rawCol}, COALESCE(o."stepNumber", 1), o.type`;
      const flowStep = new Set<number>();
      const movedAt = new Map<string, Prisma.Decimal>();
      for (const r of moved) {
        if (r.type === 'DELIVERY' || r.type === 'RECEIPT') flowStep.add(Number(r.step));
        movedAt.set(`${r.lineId}|${Number(r.step)}`, new Prisma.Decimal(r.qty ?? 0));
      }

      const ops = await tx.stockOperation.findMany({
        where: { companyId, ...link, status: { in: ['DRAFT', 'READY'] }, returnOfId: null },
        include: { lines: { orderBy: { sequence: 'asc' }, include: { uom: { select: { conversionFactor: true } }, product: { select: { baseUom: { select: { conversionFactor: true } } } } } } },
        orderBy: { createdAt: 'asc' },
      });
      for (const op of ops) if (op.type === 'DELIVERY' || op.type === 'RECEIPT') flowStep.add(op.stepNumber ?? 1);
      const stepOf = (op: { stepNumber: number | null }) => op.stepNumber ?? 1;
      const steps = Array.from(new Set([1, ...ops.map(stepOf), ...Array.from(movedAt.keys()).map((k) => Number(k.split('|')[1]))])).sort((x, y) => x - y);

      const ordered = new Map<string, Prisma.Decimal>();
      for (const g of goods) ordered.set(g.id, toBaseQuantity(g.quantity, g.uom!.conversionFactor, g.product!.baseUom.conversionFactor));
      const doneAt = (lineId: string, step: number): Prisma.Decimal =>
        flowStep.has(step) ? posted.get(lineId) ?? ZERO : movedAt.get(`${lineId}|${step}`) ?? ZERO;
      const targetAt = (lineId: string, step: number): Prisma.Decimal => {
        const left = ordered.get(lineId)!.sub(doneAt(lineId, step));
        return left.gt(0) ? left : ZERO;
      };

      // The first step has to move what is left but nothing is open there: a new chain of documents is needed for it
      const firstOps = ops.filter((o) => stepOf(o) === 1);
      if (allowNew && firstOps.length === 0) {
        for (const g of goods) {
          const t = targetAt(g.id, 1);
          if (t.gt(0)) newChain.set(g.id, t);
        }
      }

      for (const step of steps) {
        const stepOps = ops.filter((o) => stepOf(o) === step);
        if (stepOps.length === 0) continue;
        const touched = new Set<string>();
        const nextSequence = new Map(stepOps.map((o) => [o.id, o.lines.reduce((m, l) => Math.max(m, l.sequence), 0)]));
        for (const g of goods) {
          if (newChain.has(g.id)) continue; // the new chain takes it; the rest is settled by the second pass
          const baseFactor = g.product!.baseUom.conversionFactor;
          // A line whose product or unit was changed on the order: its document line is replaced by one of the new product
          for (const op of stepOps) {
            const stale = op.lines.filter((l) => l[col] === g.id && (l.productId !== g.productId || l.uomId !== g.uomId));
            for (const l of stale) {
              await tx.stockOperationLine.delete({ where: { id: l.id } });
              op.lines.splice(op.lines.indexOf(l), 1);
              touched.add(op.id);
            }
          }
          const baseOf = (l: (typeof stepOps)[number]['lines'][number]) => toBaseQuantity(l.plannedQuantity, l.uom.conversionFactor, l.product.baseUom.conversionFactor);
          const open = stepOps.reduce((sum, op) => op.lines.filter((l) => l[col] === g.id).reduce((s2, l) => s2.add(baseOf(l)), sum), ZERO);
          const delta = targetAt(g.id, step).sub(open);
          if (delta.isZero()) continue;
          if (delta.gt(0)) {
            const op = stepOps[stepOps.length - 1]!;
            const lines = op.lines.filter((l) => l[col] === g.id);
            const unpinned = [...lines].reverse().find((l) => !l.lotId);
            if (unpinned) {
              const plus = fromBaseQuantity(delta, unpinned.uom.conversionFactor, unpinned.product.baseUom.conversionFactor);
              await tx.stockOperationLine.update({ where: { id: unpinned.id }, data: { plannedQuantity: unpinned.plannedQuantity.add(plus) } });
            } else {
              const seq = (nextSequence.get(op.id) ?? 0) + 1;
              nextSequence.set(op.id, seq);
              await tx.stockOperationLine.create({
                data: { tenantId, companyId, operationId: op.id, sequence: seq, productId: g.productId!, uomId: g.uomId!, plannedQuantity: fromBaseQuantity(delta, g.uom!.conversionFactor, baseFactor), [col]: g.id },
              });
            }
            touched.add(op.id);
          } else {
            let cut = delta.neg();
            for (const op of [...stepOps].reverse()) {
              for (const l of [...op.lines.filter((x) => x[col] === g.id)].reverse()) {
                if (cut.lte(0)) break;
                const have = baseOf(l);
                if (have.lte(cut)) {
                  await tx.stockOperationLine.delete({ where: { id: l.id } });
                  cut = cut.sub(have);
                } else {
                  await tx.stockOperationLine.update({ where: { id: l.id }, data: { plannedQuantity: fromBaseQuantity(have.sub(cut), l.uom.conversionFactor, l.product.baseUom.conversionFactor) } });
                  cut = ZERO;
                }
                touched.add(op.id);
              }
            }
          }
        }

        for (const op of stepOps) {
          if (!touched.has(op.id)) continue;
          if ((await tx.stockOperationLine.count({ where: { operationId: op.id } })) === 0) {
            await this.cancelLocked(tx, op.id, companyId, op.version, 'The order no longer needs it');
            continue;
          }
          const heldStock = OUTGOING_TYPES.includes(op.type) && (op.status === 'READY' || Boolean(op.reservationRequestedAt) || (await tx.stockReservation.count({ where: { operationLine: { operationId: op.id }, status: 'ACTIVE' } })) > 0);
          if (heldStock) {
            await this.releaseReservations(tx, op.id, 'RELEASED');
            const complete = await this.reserveFor(tx, tenantId, companyId, op.id);
            await tx.stockOperation.update({
              where: { id: op.id },
              data: complete ? { status: 'READY', reservationRequestedAt: null, version: { increment: 1 } } : { status: 'DRAFT', reservationRequestedAt: new Date(), version: { increment: 1 } },
            });
            freed.push({ locationId: op.sourceLocationId, productIds: Array.from(new Set(op.lines.map((l) => l.productId))) });
          } else {
            await tx.stockOperation.update({ where: { id: op.id }, data: { version: { increment: 1 } } });
          }
        }
      }
    }, TX_OPTIONS);

    if (newChain.size > 0) {
      try {
        await this.ensureOperationForOrder(actor, kind, orderId, newChain);
      } catch (err) {
        if (!(err instanceof HttpException)) throw err;
      }
      // The chain exists now: what the later steps still ask for is settled in a second pass
      await this.syncOpenOperationsWithOrder(actor, kind, orderId, lineIds, false);
      return;
    }
    for (const f of freed) await this.assignWaiting(actor, [f.locationId], f.productIds);
  }

  async cancelOpenOperationsForOrder(actor: InventoryActor, kind: OrderKind, orderId: string): Promise<number> {
    const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
    const open = await this.prisma.stockOperation.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...link, status: { in: ['DRAFT', 'READY'] } },
      select: { id: true },
    });
    let cancelled = 0;
    for (const { id } of open) {
      const done = await this.prisma.$transaction(async (tx) => {
        await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, id);
        const op = await tx.stockOperation.findUniqueOrThrow({
          where: { id },
          select: { status: true, version: true, documentNumber: true, sourceLocationId: true, lines: { select: { productId: true } } },
        });
        if (op.status !== 'DRAFT' && op.status !== 'READY') return null;
        await this.cancelLocked(tx, id, actor.companyId, op.version, 'Source order cancelled');
        return { documentNumber: op.documentNumber, locationId: op.sourceLocationId, productIds: op.lines.map((l) => l.productId) };
      }, TX_OPTIONS);
      if (done) {
        cancelled++;
        await this.log(actor, 'inventory.operation.cancelled', id, { documentNumber: done.documentNumber, reason: 'source order cancelled' });
        await this.assignWaiting(actor, [done.locationId], done.productIds);
      }
    }
    return cancelled;
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  private async lockAndLoad(tx: Prisma.TransactionClient, actor: InventoryActor, id: string, version: number) {
    const found = await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, id);
    if (!found) throw new NotFoundException('Stock operation not found');
    const op = await tx.stockOperation.findUniqueOrThrow({
      where: { id },
      include: { lines: { include: postingLineInclude, orderBy: { sequence: 'asc' } } },
    });
    if (op.version !== version) throw new ConflictException(CONCURRENCY_MESSAGE);
    return op;
  }

  private async bumpStatus(
    tx: Prisma.TransactionClient,
    id: string,
    companyId: string,
    version: number,
    from: Array<'DRAFT' | 'READY'>,
    data: Prisma.StockOperationUncheckedUpdateManyInput,
  ): Promise<void> {
    const res = await tx.stockOperation.updateMany({
      where: { id, companyId, version, status: { in: from } },
      data: { ...data, version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
  }

  private async cancelLocked(tx: Prisma.TransactionClient, id: string, companyId: string, version: number, reason: string): Promise<void> {
    await this.releaseReservations(tx, id, 'RELEASED');
    await this.bumpStatus(tx, id, companyId, version, ['DRAFT', 'READY'], {
      status: 'CANCELLED',
      reservationRequestedAt: null,
      cancelledAt: new Date(),
      cancelReason: reason,
    });
    // The steps that wait for this one can never run: cancel them too (a cancelled pick used to leave its delivery as a draft for good)
    const next = await tx.stockOperation.findMany({
      where: { chainedPredecessorId: id, companyId, status: { in: ['DRAFT', 'READY'] } },
      select: { id: true, version: true },
    });
    for (const s of next) await this.cancelLocked(tx, s.id, companyId, s.version, 'The previous step was cancelled');
  }

  /**
   * Reserves what an outgoing operation can get at its source location (see reserveLines). True when everything is reserved;
   * otherwise the partial reservation is kept and the caller marks the operation as waiting.
   */
  /** Where a line takes its stock from under the source location (see StockLedgerRepository.freePieces) */
  private piecesFromLocations(
    tx: Prisma.TransactionClient,
    companyId: string,
    sourceLocationId: string,
    productId: string,
    lotId: string | null,
    base: Prisma.Decimal,
    operationId: string,
    takenSoFar: Map<string, Prisma.Decimal>,
  ): Promise<Array<{ locationId: string; base: Prisma.Decimal }>> {
    return this.ledger.freePieces(tx, companyId, sourceLocationId, productId, lotId, base, operationId, takenSoFar);
  }

  /**
   * A document that takes stock out of a location at once (a POS sale, a transfer, a component consumption) leaves from the
   * sub-locations that hold it, as Odoo's quants do: one row per location, the lines split to match, nothing for a flat location.
   */
  private async spreadSource<L extends { productId: string; lotId?: string | null; quantity: Prisma.Decimal; base: Prisma.Decimal }>(
    tx: Prisma.TransactionClient,
    companyId: string,
    source: string,
    lines: L[],
  ): Promise<Array<L & { fromLocationId: string | null; srcIndex: number }>> {
    if ((await this.ledger.subtreeIds(tx, companyId, source)).length <= 1) return lines.map((l, i) => ({ ...l, fromLocationId: null, srcIndex: i }));
    const taken = new Map<string, Prisma.Decimal>();
    const rows: Array<L & { fromLocationId: string | null; srcIndex: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      const pieces = await this.ledger.freePieces(tx, companyId, source, l.productId, l.lotId ?? null, l.base, undefined, taken);
      const got = pieces.reduce((sum, x) => sum.add(x.base), ZERO);
      if (l.base.gt(got)) pieces.push({ locationId: source, base: l.base.sub(got) });
      if (pieces.length === 1 && pieces[0]!.locationId === source) {
        rows.push({ ...l, fromLocationId: null, srcIndex: i });
        continue;
      }
      let allocated = ZERO;
      pieces.forEach((p, k) => {
        const quantity = k === pieces.length - 1 ? l.quantity.sub(allocated) : l.quantity.mul(p.base).div(l.base);
        allocated = allocated.add(quantity);
        rows.push({ ...l, quantity, base: p.base, fromLocationId: p.locationId === source ? null : p.locationId, srcIndex: i });
      });
    }
    return rows;
  }

  /** Whether the operation type reserves stock for this operation by itself right now (an incoming operation has nothing to reserve) */
  private async reservesAutomatically(tx: Prisma.TransactionClient, operationId: string): Promise<boolean> {
    const op = await tx.stockOperation.findUnique({ where: { id: operationId }, select: { companyId: true, type: true, warehouseId: true, scheduledDate: true } });
    if (!op || !OUTGOING_TYPES.includes(op.type)) return true;
    const config = await tx.operationTypeConfig.findFirst({
      where: { companyId: op.companyId, type: op.type, isActive: true, ...(op.warehouseId ? { warehouseId: op.warehouseId } : {}) },
      orderBy: [{ sequence: 'asc' }],
    });
    return reservationDue(config, op.scheduledDate, new Date());
  }

  /**
   * The scheduler of Odoo ("Run scheduler"): operations of a type that reserves by date are reserved once their scheduled date is
   * within the days set on the type. Without a scope it covers every company (the timer); with one, only that company.
   */
  async reserveDueOperations(scope?: { tenantId: string; companyId: string }): Promise<number> {
    const configs = await this.prisma.operationTypeConfig.findMany({
      where: { isActive: true, reservationMethod: 'BY_DATE', type: { in: OUTGOING_TYPES }, ...(scope ? { companyId: scope.companyId } : {}) },
    });
    let reserved = 0;
    const seen = new Set<string>();
    for (const cfg of configs) {
      const due = await this.prisma.stockOperation.findMany({
        where: {
          companyId: cfg.companyId,
          type: cfg.type,
          status: 'DRAFT',
          reservationRequestedAt: null,
          ...(cfg.warehouseId ? { warehouseId: cfg.warehouseId } : {}),
          scheduledDate: { lte: new Date(Date.now() + cfg.reservationDaysBefore * 86_400_000) },
        },
        select: { id: true, tenantId: true, companyId: true },
        orderBy: { scheduledDate: 'asc' },
        take: 200,
      });
      for (const o of due) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        const actor = { tenantId: o.tenantId, companyId: o.companyId, userId: null } as InventoryActor;
        try {
          const done = await this.prisma.$transaction(async (tx) => {
            await this.ledger.lockOperation(tx, o.tenantId, o.companyId, o.id);
            const fresh = await tx.stockOperation.findFirst({ where: { id: o.id, status: 'DRAFT', reservationRequestedAt: null }, select: { id: true } });
            if (!fresh || !(await this.reservesAutomatically(tx, o.id))) return false;
            if ((await tx.stockOperationLine.count({ where: { operationId: o.id } })) === 0) return false;
            const { complete } = await this.reserveLines(tx, actor, o.id);
            await tx.stockOperation.update({
              where: { id: o.id },
              data: complete ? { status: 'READY', version: { increment: 1 } } : { reservationRequestedAt: new Date(), version: { increment: 1 } },
            });
            return true;
          }, TX_OPTIONS);
          if (done) reserved++;
        } catch (err) {
          this.logger.warn(`Could not reserve operation ${o.id} by date: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    return reserved;
  }

  private async reserveFor(tx: Prisma.TransactionClient, tenantId: string, companyId: string, operationId: string): Promise<boolean> {
    return (await this.reserveLines(tx, { tenantId, companyId, userId: null }, operationId)).complete;
  }

  private async releaseReservations(tx: Prisma.TransactionClient, operationId: string, status: 'RELEASED' | 'CONSUMED'): Promise<void> {
    await tx.stockReservation.updateMany({
      where: { operationLine: { operationId }, status: 'ACTIVE' },
      data: { status },
    });
    // A line pinned to a sub-location by its reservation is free again when the reservation is released
    if (status === 'RELEASED') await tx.stockOperationLine.updateMany({ where: { operationId, sourceLocationId: { not: null } }, data: { sourceLocationId: null } });
  }

  /** Reject when on-hand minus other operations' reservations cannot cover the required base quantities. */
  private async assertAvailable(
    tx: Prisma.TransactionClient,
    companyId: string,
    locationId: string,
    operationId: string | undefined,
    required: Map<string, Prisma.Decimal>,
    lines: Array<{ productId: string; product: { name: string; baseUom: { symbol: string } } }>,
    ownHold?: { type: string; id: string },
  ): Promise<void> {
    const productIds = Array.from(required.keys());
    const [onHand, reserved, location] = await Promise.all([
      this.ledger.onHandAtLocation(tx, companyId, locationId, productIds),
      this.ledger.reservedAtLocation(tx, companyId, locationId, productIds, operationId, ownHold),
      tx.stockLocation.findUniqueOrThrow({ where: { id: locationId }, select: { code: true } }),
    ]);
    const shortages: string[] = [];
    for (const [productId, need] of required) {
      const available = (onHand.get(productId) ?? ZERO).sub(reserved.get(productId) ?? ZERO);
      if (available.lt(need)) {
        const line = lines.find((l) => l.productId === productId)!;
        shortages.push(
          `"${line.product.name}": available ${formatQuantity(Prisma.Decimal.max(available, ZERO))} ${line.product.baseUom.symbol}, required ${formatQuantity(need)} ${line.product.baseUom.symbol}`,
        );
      }
    }
    if (shortages.length > 0) {
      throw new BadRequestException(`Insufficient stock at location ${location.code}: ${shortages.join('; ')}`);
    }
  }

  /** Reject over-receipt / over-delivery against the source order lines (no over-receipt policy in Phase 10). */
  private async assertWithinOrder(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    op: { salesOrderId: string | null; purchaseOrderId: string | null; lines: Array<{ id: string; salesOrderLineId: string | null; purchaseOrderLineId: string | null; product: { name: string; baseUom: { symbol: string; conversionFactor: Prisma.Decimal } } }> },
    movements: Prisma.StockMovementCreateManyInput[],
  ): Promise<void> {
    const isSales = Boolean(op.salesOrderId);
    const locked = isSales
      ? await this.ledger.lockSalesOrder(tx, actor.tenantId, actor.companyId, op.salesOrderId!)
      : await this.ledger.lockPurchaseOrder(tx, actor.tenantId, actor.companyId, op.purchaseOrderId!);
    if (!locked || locked.status !== 'CONFIRMED') {
      throw new BadRequestException('The source order is no longer CONFIRMED');
    }

    const thisOperation = new Map<string, Prisma.Decimal>();
    for (const m of movements) {
      const line = op.lines.find((l) => l.id === m.operationLineId)!;
      const orderLineId = isSales ? line.salesOrderLineId : line.purchaseOrderLineId;
      if (!orderLineId) continue;
      thisOperation.set(orderLineId, (thisOperation.get(orderLineId) ?? ZERO).add(m.baseQuantity as Prisma.Decimal));
    }
    if (thisOperation.size === 0) return;

    const ids = Array.from(thisOperation.keys());
    const orderLines = isSales
      ? await tx.salesOrderLine.findMany({ where: { id: { in: ids }, salesOrderId: op.salesOrderId! }, select: { id: true, quantity: true, uom: { select: { conversionFactor: true } } } })
      : await tx.purchaseOrderLine.findMany({ where: { id: { in: ids }, purchaseOrderId: op.purchaseOrderId! }, select: { id: true, quantity: true, uom: { select: { conversionFactor: true } } } });
    const posted = await this.ledger.postedForOrderLines(tx, isSales ? 'salesOrderLineId' : 'purchaseOrderLineId', ids);

    for (const [orderLineId, qty] of thisOperation) {
      const orderLine = orderLines.find((l) => l.id === orderLineId);
      const line = op.lines.find((l) => (isSales ? l.salesOrderLineId : l.purchaseOrderLineId) === orderLineId)!;
      if (!orderLine || !orderLine.uom) throw new BadRequestException('Source order line not found');
      const ordered = toBaseQuantity(orderLine.quantity, orderLine.uom.conversionFactor, line.product.baseUom.conversionFactor);
      const remaining = ordered.sub(posted.get(orderLineId) ?? ZERO);
      if (qty.gt(remaining)) {
        throw new BadRequestException(
          `The quantity of "${line.product.name}" exceeds the remaining order quantity: remaining ${formatQuantity(Prisma.Decimal.max(remaining, ZERO))} ${line.product.baseUom.symbol}, done ${formatQuantity(qty)} ${line.product.baseUom.symbol}. Over-${isSales ? 'delivery' : 'receipt'} is not allowed.`,
        );
      }
    }
  }

  private async resolvePartner(tenantId: string, companyId: string, partnerId?: string | null): Promise<string | null> {
    if (!partnerId) return null;
    const partner = await this.prisma.contact.findFirst({ where: { id: partnerId, tenantId, companyId, isActive: true }, select: { id: true } });
    if (!partner) throw new BadRequestException('Partner (contact) not found or inactive in this company');
    return partner.id;
  }

  private async buildLines(tenantId: string, companyId: string, type: StockOperationType, input: StockOperationLineDto[]): Promise<LineCreate[]> {
    const [products, uoms] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: input.map((l) => l.productId) }, tenantId, companyId, isActive: true },
        select: { id: true, name: true, productType: true, trackingMethod: true, baseUom: { select: { categoryId: true } } },
      }),
      this.prisma.uom.findMany({ where: { id: { in: input.map((l) => l.uomId) }, tenantId, isActive: true }, select: { id: true, name: true, categoryId: true, roundingPrecision: true } }),
    ]);

    const seen = new Set<string>();
    return input.map((l, idx) => {
      const product = products.find((p) => p.id === l.productId);
      if (!product) throw new BadRequestException('Product not found, inactive, or owned by another company');
      if (product.productType !== 'GOODS') {
        throw new BadRequestException(`The service product "${product.name}" has no stock and cannot be moved`);
      }
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!uom) throw new BadRequestException('Unit of measure not found or inactive');
      if (uom.categoryId !== product.baseUom.categoryId) {
        throw new BadRequestException(`The unit "${uom.name}" does not match the unit category of the product "${product.name}"`);
      }

      if (type === 'ADJUSTMENT') {
        // A lot- or serial-tracked product is counted lot by lot (Odoo: one count per quant), so it may repeat with other lots
        const countKey = product.trackingMethod === 'NONE' ? product.id : `${product.id}|${l.lotId || l.lotNumber?.trim() || ''}`;
        if (seen.has(countKey)) {
          throw new BadRequestException(
            product.trackingMethod === 'NONE'
              ? `The product "${product.name}" appears more than once in the adjustment`
              : `The lot of "${product.name}" appears more than once in the adjustment`,
          );
        }
        seen.add(countKey);
        if (l.countedQuantity === undefined || l.countedQuantity === null) {
          throw new BadRequestException(`The counted quantity for "${product.name}" is required`);
        }
        return {
          tenantId,
          companyId,
          sequence: idx + 1,
          productId: product.id,
          uomId: uom.id,
          plannedQuantity: ZERO,
          doneQuantity: ZERO,
          countedQuantity: roundToPrecision(new Prisma.Decimal(l.countedQuantity), uom.roundingPrecision),
          lotId: l.lotId || null,
          lotNumberSnapshot: l.lotNumber?.trim() || null,
        };
      }

      if (!(l.plannedQuantity > 0)) throw new BadRequestException(`The planned quantity of "${product.name}" must be greater than 0`);
      // Quantities are kept to the precision of the unit (Odoo rounds to the unit's rounding)
      const plannedRounded = roundToPrecision(new Prisma.Decimal(l.plannedQuantity), uom.roundingPrecision);
      if (!plannedRounded.gt(0)) throw new BadRequestException(`The planned quantity of "${product.name}" is smaller than what the unit "${uom.name}" can count (${uom.roundingPrecision.toString()})`);
      return {
        tenantId,
        companyId,
        sequence: idx + 1,
        productId: product.id,
        uomId: uom.id,
        plannedQuantity: plannedRounded,
        doneQuantity: roundToPrecision(new Prisma.Decimal(l.doneQuantity ?? 0), uom.roundingPrecision),
        lotId: l.lotId || null,
        lotNumberSnapshot: l.lotNumber?.trim() || null,
      };
    });
  }


  /**
   * Return Picking (Odoo 19 parity: stock.return.picking)
   * Creates a draft return transfer reversing source and destination locations.
   */
  async createReturn(actor: InventoryActor, id: string, dto: CreateReturnOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId, userId } = actor;

    const sourceOp = await this.prisma.stockOperation.findFirst({
      where: { id, tenantId, companyId },
      include: {
        lines: {
          include: {
            product: { select: { id: true, name: true, baseUomId: true } },
            uom: true,
          },
        },
        returns: {
          where: { status: { not: 'CANCELLED' } },
          include: { lines: true },
        },
      },
    });

    if (!sourceOp) throw new NotFoundException('Stock operation not found');
    if (sourceOp.status !== 'DONE') {
      throw new BadRequestException('Only completed (DONE) operations can be returned');
    }
    if (sourceOp.type === 'ADJUSTMENT') {
      throw new BadRequestException('Inventory adjustments cannot be returned. Create a new adjustment instead.');
    }
    // The order quantities count a return as the opposite of its source (by returnOfId, not by direction): a return of a return would be
    // counted backwards and make more of the order deliverable than was ordered. Move the goods again with a normal document instead.
    if (sourceOp.returnOfId) {
      throw new BadRequestException('A return cannot be returned again. Create a new delivery or receipt instead.');
    }

    // A step of an order's route (pick, pack, store) is not a delivery or a receipt: returning it would carry the order link and count
    // as goods coming back from the customer or going back to the supplier. Return the delivery or receipt document instead.
    if (sourceOp.type === 'INTERNAL_TRANSFER' && (sourceOp.salesOrderId || sourceOp.purchaseOrderId)) {
      throw new BadRequestException('A pick, pack or storage step of an order cannot be returned. Return the delivery or receipt of the order instead.');
    }

    // Determine return operation type and inverted locations
    let returnType: StockOperationType;
    let sourceLocationId: string;
    let destinationLocationId: string;

    if (sourceOp.type === 'DELIVERY') {
      // Customer Delivery -> Customer Return (RECEIPT: Customer -> Internal)
      returnType = 'RECEIPT';
      sourceLocationId = sourceOp.destinationLocationId; // Customer location
      destinationLocationId = sourceOp.sourceLocationId; // Internal warehouse location
    } else if (sourceOp.type === 'RECEIPT') {
      // An optional module may send the goods somewhere else that is still ours (Manufacturing: goods a subcontractor built
      // go back to the subcontractor's location, as in Odoo); otherwise a vendor return (DELIVERY: Internal -> Supplier)
      const returned = Array.from(new Set(dto.lines.map((l) => sourceOp.lines.find((x) => x.id === l.lineId)?.productId).filter((v): v is string => Boolean(v))));
      const route = await this.hooks.returnRoute(this.prisma as unknown as Prisma.TransactionClient, { tenantId, companyId, operationId: id, productIds: returned, userId });
      returnType = route ? 'INTERNAL_TRANSFER' : 'DELIVERY';
      sourceLocationId = sourceOp.destinationLocationId; // Internal warehouse location
      destinationLocationId = route ? route.destinationLocationId : sourceOp.sourceLocationId; // Subcontractor / Supplier location
    } else if (sourceOp.type === 'INTERNAL_TRANSFER') {
      // Internal Transfer -> Reversed Internal Transfer
      returnType = 'INTERNAL_TRANSFER';
      sourceLocationId = sourceOp.destinationLocationId;
      destinationLocationId = sourceOp.sourceLocationId;
    } else {
      throw new BadRequestException(`Operation type ${sourceOp.type} cannot be returned`);
    }

    // Map existing returned quantities per original line
    const alreadyReturnedMap = new Map<string, Prisma.Decimal>();
    for (const ret of sourceOp.returns) {
      for (const line of ret.lines) {
        if (line.returnOfLineId) {
          const prev = alreadyReturnedMap.get(line.returnOfLineId) ?? new Prisma.Decimal(0);
          // A validated return counts what was actually returned (the rest, if any, is its backorder); an open one what it plans
          alreadyReturnedMap.set(line.returnOfLineId, prev.add(ret.status === 'DONE' ? line.doneQuantity : line.plannedQuantity));
        }
      }
    }

    // Validate requested return lines
    const returnLinesData: Prisma.StockOperationLineCreateManyOperationInput[] = [];
    const sourceLinesMap = new Map(sourceOp.lines.map((l) => [l.id, l]));

    const requestedLines = dto.lines.map((l) => l.lineId);
    if (new Set(requestedLines).size !== requestedLines.length) {
      throw new BadRequestException('A line of the original operation can only be returned once per return: enter the whole quantity on one row');
    }
    for (let seq = 0; seq < dto.lines.length; seq++) {
      const req = dto.lines[seq];
      const sourceLine = sourceLinesMap.get(req.lineId);
      if (!sourceLine) {
        throw new BadRequestException(`Line ID "${req.lineId}" does not belong to the original operation`);
      }

      const returnQty = new Prisma.Decimal(req.quantity);
      if (returnQty.lte(0)) {
        throw new BadRequestException(`Return quantity for "${sourceLine.product.name}" must be greater than zero`);
      }

      const originalDone = sourceLine.doneQuantity;
      const alreadyReturned = alreadyReturnedMap.get(sourceLine.id) ?? new Prisma.Decimal(0);
      const remainingReturnable = originalDone.sub(alreadyReturned);

      if (returnQty.gt(remainingReturnable)) {
        throw new BadRequestException(
          `Cannot return ${returnQty.toString()} of "${sourceLine.product.name}". Max returnable is ${remainingReturnable.toString()} (${originalDone.toString()} done - ${alreadyReturned.toString()} already returned).`,
        );
      }

      returnLinesData.push({
        tenantId,
        companyId,
        sequence: seq + 1,
        productId: sourceLine.productId,
        uomId: sourceLine.uomId,
        plannedQuantity: returnQty,
        doneQuantity: returnQty,
        lotId: req.lotNumber ? undefined : sourceLine.lotId,
        lotNumberSnapshot: req.lotNumber ? req.lotNumber.trim() : sourceLine.lotNumberSnapshot,
        returnOfLineId: sourceLine.id,
        salesOrderLineId: sourceLine.salesOrderLineId,
        purchaseOrderLineId: sourceLine.purchaseOrderLineId,
      });
    }

    const returnOpId = await this.prisma.$transaction(async (tx) => {
      // What was returned so far was read before this transaction: two returns at once would both pass. Take the row of the
      // returned operation and check the quantities again on fresh data.
      await tx.$queryRaw`SELECT id FROM mod_inventory_operations WHERE id = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      const freshReturns = await tx.stockOperation.findMany({
        where: { returnOfId: id, companyId, status: { not: 'CANCELLED' } },
        select: { status: true, lines: { select: { returnOfLineId: true, plannedQuantity: true, doneQuantity: true } } },
      });
      const returnedNow = new Map<string, Prisma.Decimal>();
      for (const ret of freshReturns) {
        for (const l of ret.lines) {
          if (l.returnOfLineId) returnedNow.set(l.returnOfLineId, (returnedNow.get(l.returnOfLineId) ?? ZERO).add(ret.status === 'DONE' ? l.doneQuantity : l.plannedQuantity));
        }
      }
      for (const l of returnLinesData) {
        const source = sourceLinesMap.get(l.returnOfLineId as string)!;
        const left = source.doneQuantity.sub(returnedNow.get(source.id) ?? ZERO);
        if (new Prisma.Decimal(l.plannedQuantity as Prisma.Decimal.Value).gt(left)) {
          throw new ConflictException(`"${source.product.name}" was returned by someone else in the meantime: only ${left.toString()} can still be returned`);
        }
      }

      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, returnType);
      const created = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: returnType,
          status: 'DRAFT',
          warehouseId: sourceOp.warehouseId,
          sourceLocationId,
          destinationLocationId,
          partnerId: sourceOp.partnerId,
          salesOrderId: sourceOp.salesOrderId,
          purchaseOrderId: sourceOp.purchaseOrderId,
          returnOfId: sourceOp.id,
          origin: `Return of ${sourceOp.documentNumber}`,
          notes: dto.notes?.trim() || `Return of ${sourceOp.documentNumber}`,
          createdById: userId,
          lines: {
            create: returnLinesData,
          },
        },
      });
      return created.id;
    });

    await this.log(actor, 'inventory.operation.return_created', returnOpId, {
      returnOfId: sourceOp.id,
      returnOfDocumentNumber: sourceOp.documentNumber,
      returnType,
    });

    const result = await this.getOperation(actor, returnOpId);
    return result;
  }

  private async log(actor: InventoryActor, action: string, entityId: string, payload: Record<string, unknown>): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'StockOperation', entityId, payload });
  }
}
