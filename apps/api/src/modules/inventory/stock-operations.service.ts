import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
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
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { WarehousesService } from './warehouses.service';
import { InventoryValuationService } from './inventory-valuation.service';
import { LotFefoService } from './lot-fefo.service';
import {
  ZERO,
  formatQuantity,
  fromBaseQuantity,
  toBaseQuantity,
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
  lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal }>;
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
      baseUom: { select: { symbol: true, conversionFactor: true } },
    },
  },
  uom: { select: { conversionFactor: true } },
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
      const opConfig = await tx.operationTypeConfig.findFirst({
        where: {
          companyId,
          type: dto.type,
          isActive: true,
          ...(locations.warehouseId ? { warehouseId: locations.warehouseId } : {}),
        },
        orderBy: [{ sequence: 'asc' }],
      });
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
  private async reserveLines(tx: Prisma.TransactionClient, actor: InventoryActor, operationId: string): Promise<{ complete: boolean }> {
    const { tenantId, companyId } = actor;
    const op = await tx.stockOperation.findUniqueOrThrow({
      where: { id: operationId },
      include: { lines: { include: postingLineInclude, orderBy: [{ sequence: 'asc' }, { id: 'asc' }] } },
    });
    if (!OUTGOING_TYPES.includes(op.type)) return { complete: true };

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
    const taken = new Map<string, Prisma.Decimal>(); // base quantity of each lot used by earlier lines of this operation

    type Part = { lotId: string | null; lotNumber: string | null; need: Prisma.Decimal; reserve: Prisma.Decimal };
    const plans: Array<{ line: (typeof op.lines)[number]; parts: Part[] }> = [];
    let complete = true;

    for (const line of op.lines) {
      const need = toBaseQuantity(line.plannedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
      const room = remaining.get(line.productId) ?? ZERO;
      let parts: Part[];

      if (line.product.trackingMethod === 'NONE') {
        const take = Prisma.Decimal.min(need, room);
        remaining.set(line.productId, room.sub(take));
        parts = [{ lotId: null, lotNumber: null, need, reserve: take }];
      } else if (line.lotId) {
        const [onLot, held, reserved] = await Promise.all([
          this.ledger.onHandOfLots(tx, companyId, op.sourceLocationId, [line.lotId]),
          this.ledger.heldOnLots(tx, companyId, op.sourceLocationId, [line.lotId]),
          this.ledger.reservedOnLots(tx, companyId, op.sourceLocationId, [line.lotId], operationId),
        ]);
        const free = Prisma.Decimal.max(
          ZERO,
          (onLot.get(line.lotId) ?? ZERO).sub(held.get(line.lotId) ?? ZERO).sub(reserved.get(line.lotId) ?? ZERO).sub(taken.get(line.lotId) ?? ZERO),
        );
        const take = Prisma.Decimal.min(need, free, room);
        taken.set(line.lotId, (taken.get(line.lotId) ?? ZERO).add(take));
        remaining.set(line.productId, room.sub(take));
        parts = [{ lotId: line.lotId, lotNumber: line.lotNumberSnapshot ?? line.lot?.lotNumber ?? null, need, reserve: take }];
      } else {
        const want = Prisma.Decimal.min(need, room);
        const { picks } = want.gt(0)
          ? await this.fefo.autoPick(tx, actor, line.productId, op.sourceLocationId, want, line.product.trackingMethod === 'SERIAL', { excludeOperationId: operationId, taken })
          : { picks: [] as Array<{ lotId: string; lotNumber: string; base: Prisma.Decimal }> };
        let got = ZERO;
        parts = picks.map((p) => {
          got = got.add(p.base);
          taken.set(p.lotId, (taken.get(p.lotId) ?? ZERO).add(p.base));
          return { lotId: p.lotId, lotNumber: p.lotNumber, need: p.base, reserve: p.base };
        });
        remaining.set(line.productId, room.sub(got));
        const rest = need.sub(got);
        if (rest.gt(0) || parts.length === 0) parts.push({ lotId: null, lotNumber: null, need: rest, reserve: ZERO });
      }

      if (parts.some((p) => p.reserve.lt(p.need))) complete = false;
      plans.push({ line, parts });
    }

    // Write the lines (split per lot where needed) and their reservations
    const split = plans.some((p) => p.parts.length > 1 || (p.parts[0]!.lotId && p.parts[0]!.lotId !== p.line.lotId));
    let sequence = 1;
    for (const { line, parts } of plans) {
      const lineFactor = line.uom.conversionFactor;
      const baseFactor = line.product.baseUom.conversionFactor;
      let allocated = ZERO;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        const isLast = i === parts.length - 1;
        const planned = parts.length === 1 ? line.plannedQuantity : isLast ? line.plannedQuantity.sub(allocated) : fromBaseQuantity(part.need, lineFactor, baseFactor);
        allocated = allocated.add(planned);
        const lotData = part.lotId ? { lotId: part.lotId, lotNumberSnapshot: part.lotNumber } : { lotId: null, lotNumberSnapshot: null };
        let lineId: string;
        if (i === 0) {
          lineId = line.id;
          if (split || parts.length > 1) {
            await tx.stockOperationLine.update({
              where: { id: line.id },
              data: { sequence: sequence++, plannedQuantity: planned, ...(part.lotId || parts.length > 1 ? lotData : {}) },
            });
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
              ...lotData,
            },
            select: { id: true },
          });
          lineId = created.id;
        }
        if (part.reserve.gt(0)) {
          await tx.stockReservation.create({
            data: { tenantId, companyId, operationLineId: lineId, productId: line.productId, locationId: op.sourceLocationId, lotId: part.lotId, baseQuantity: part.reserve },
          });
        }
      }
    }
    return { complete };
  }

  /**
   * Operations that wait for stock reserve again, oldest request first, after stock arrived or was freed at one of the
   * locations. Runs after the triggering transaction (other modules call it once their own stock posting has committed);
   * a failure here never fails the caller.
   */
  async assignWaiting(actor: InventoryActor, locationIds: string[], productIds: string[]): Promise<void> {
    if (locationIds.length === 0 || productIds.length === 0) return;
    try {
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
          const { complete } = await this.reserveLines(tx, actor, w.id);
          await tx.stockOperation.update({
            where: { id: w.id },
            data: complete ? { status: 'READY', reservationRequestedAt: null, version: { increment: 1 } } : { version: { increment: 1 } },
          });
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
    };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const op = await this.lockAndLoad(tx, actor, id, dto.version);
        if (op.status !== 'DRAFT' && op.status !== 'READY') {
          throw new ConflictException(`Operation ${op.documentNumber} is already ${op.status} and cannot be validated again`);
        }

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
          lineOverrides.set(l.lineId, {
            doneQuantity: new Prisma.Decimal(l.doneQuantity),
            lotId: l.lotId,
            lotNumber: l.lotNumber,
            expirationDate: l.expirationDate,
          });
        }

        await this.ledger.lockProducts(tx, companyId, op.lines.map((l) => l.productId));

        const movements: Prisma.StockMovementCreateManyInput[] = [];
        const doneByLine = new Map<string, Prisma.Decimal>();
        const lineLotUpdates = new Map<string, { lotId: string; lotNumber: string }>();
        const now = new Date();
        // Expired lots or lots past their removal date taken by this operation (Odoo expiry confirmation)
        const expiredLots: string[] = [];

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

          if (line.product.trackingMethod === 'SERIAL' && quantity.gt(1)) {
            throw new BadRequestException(
              `Serial-numbered product "${line.product.name}" cannot have done quantity greater than 1 per line`,
            );
          }

          let lot = targetLotId
            ? await tx.lotSerial.findFirst({ where: { id: targetLotId, tenantId, companyId, productId: line.productId } })
            : await tx.lotSerial.findUnique({
                where: { companyId_productId_lotNumber: { companyId, productId: line.productId, lotNumber: targetLotNumber! } },
              });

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

            if (line.product.useExpirationDate) {
              if (line.product.useTimeDays) useDate = new Date(now.getTime() + line.product.useTimeDays * 86400000);
              if (line.product.removalTimeDays) removalDate = new Date(now.getTime() + line.product.removalTimeDays * 86400000);
              if (line.product.alertTimeDays) alertDate = new Date(now.getTime() + line.product.alertTimeDays * 86400000);
            }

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
          }

          if (isOutgoing) {
            const lotBalanceRows = await tx.$queryRaw<Array<{ qty: Prisma.Decimal }>>`
              SELECT COALESCE(SUM(t.q), 0) AS qty FROM (
                SELECT "baseQuantity" AS q FROM mod_inventory_movements
                WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${fromLocationId} AND "lotId" = ${lot.id}
                UNION ALL
                SELECT -"baseQuantity" AS q FROM mod_inventory_movements
                WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${fromLocationId} AND "lotId" = ${lot.id}
              ) t
            `;
            // Quantity on the lot that a confirmed manufacturing order holds is not available to a delivery or transfer
            const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, fromLocationId, [lot.id])).get(lot.id) ?? ZERO;
            // ... and neither is what other operations reserved on the lot (this operation's own reservation is)
            const reservedByOthers = (await this.ledger.reservedOnLots(tx, companyId, fromLocationId, [lot.id], op.id)).get(lot.id) ?? ZERO;
            const lotBalance = new Prisma.Decimal(lotBalanceRows[0]?.qty ?? 0).sub(heldOnLot).sub(reservedByOthers);
            const baseQty = toBaseQuantity(quantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            if (lotBalance.lt(baseQty)) {
              throw new BadRequestException(
                `Insufficient stock for Lot/Serial "${lot.lotNumber}" (${line.product.name}) at source location. Available: ${lotBalance.toString()}, Requested: ${baseQty.toString()}`,
              );
            }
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
          const onHand = await this.ledger.onHandAtLocation(tx, companyId, op.destinationLocationId, productIds);
          const reserved = await this.ledger.reservedAtLocation(tx, companyId, op.destinationLocationId, productIds, op.id);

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
          const lotOnHand = await this.ledger.onHandOfLots(tx, companyId, op.destinationLocationId, Array.from(countedLotId.values()));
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
            const done = override ? override.doneQuantity : line.doneQuantity;
            doneByLine.set(line.id, done);
            if (done.lte(0)) continue;
            const isOutgoing = OUTGOING_TYPES.includes(op.type);
            const lotInfo = await resolveLotForLine(
              line,
              done,
              isOutgoing,
              override?.lotId,
              override?.lotNumber,
              override?.expirationDate,
            );
            if (lotInfo) lineLotUpdates.set(line.id, lotInfo);
            const base = toBaseQuantity(done, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            required.set(line.productId, (required.get(line.productId) ?? ZERO).add(base));
            movements.push(movement(line, done, line.uomId, base, op.sourceLocationId, op.destinationLocationId, lotInfo));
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
          const complete = await this.reserveFor(tx, tenantId, companyId, succ.id);
          await tx.stockOperation.update({
            where: { id: succ.id },
            data: complete ? { status: 'READY', reservationRequestedAt: null, version: { increment: 1 } } : { reservationRequestedAt: new Date(), version: { increment: 1 } },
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
        select: { id: true, name: true, productType: true, baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } } },
      }),
      tx.uom.findMany({ where: { id: { in: req.lines.map((l) => l.uomId) }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true } }),
    ]);
    const prepared = req.lines.map((l) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can have their stock moved');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      return { ...l, product, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    });

    await this.ledger.lockProducts(tx, companyId, prepared.map((l) => l.productId));
    if (req.type === 'DELIVERY') {
      const required = new Map<string, Prisma.Decimal>();
      for (const l of prepared) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
      await this.assertAvailable(tx, companyId, location.id, undefined, required, prepared.map((l) => ({ productId: l.productId, product: l.product })));
    }

    const now = new Date();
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
          create: prepared.map((l, i) => ({
            tenantId,
            companyId,
            sequence: i + 1,
            productId: l.productId,
            uomId: l.uomId,
            plannedQuantity: l.quantity,
            doneQuantity: l.quantity,
          })),
        },
      },
      include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
    });
    await tx.stockMovement.createMany({
      data: prepared.map((l, i) => ({
        tenantId,
        companyId,
        operationId: op.id,
        operationLineId: op.lines[i]!.id,
        productId: l.productId,
        sourceLocationId,
        destinationLocationId,
        quantity: l.quantity,
        uomId: l.uomId,
        baseQuantity: l.base,
        effectiveAt: now,
        createdById: actor.userId,
      })),
    });
    await this.valuation.recordOperationValuation(tx, actor, op.id);
    return { operationId: op.id, documentNumber, lineIds: op.lines.map((l) => l.id) };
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
      const [row] = await tx.$queryRaw<Array<{ qty: Prisma.Decimal }>>`
        SELECT COALESCE(SUM(t.q), 0) AS qty FROM (
          SELECT "baseQuantity" AS q FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${from.id} AND "lotId" = ${lotId}
          UNION ALL
          SELECT -"baseQuantity" FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${from.id} AND "lotId" = ${lotId}
        ) t`;
      // What other documents hold on the lot is not available; this order's own hold is
      const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, from.id, [lotId], req.holdSource)).get(lotId) ?? ZERO;
      const reservedOnLot = (await this.ledger.reservedOnLots(tx, companyId, from.id, [lotId])).get(lotId) ?? ZERO;
      const balance = new Prisma.Decimal(row?.qty ?? 0).sub(heldOnLot).sub(reservedOnLot);
      if (balance.lt(need.base)) throw new BadRequestException(`Insufficient stock for lot "${lotRows.find((r) => r.id === lotId)?.lotNumber}" of "${need.name}" at ${req.reference}'s component location. Available: ${balance.toString()}, needed: ${need.base.toString()}`);
    }

    const now = new Date();
    const lotNumberOf = new Map(lotRows.map((r) => [r.id, r.lotNumber]));
    type Line = ReturnType<typeof prepare> & { unitCost?: Prisma.Decimal; totalValue?: Prisma.Decimal; lotId?: string | null; lotNumber?: string | null };
    const post = async (source: string, destination: string, warehouseId: string | null, notes: string, lines: Line[]) => {
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, 'PRODUCTION');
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
          lines: { create: lines.map((l, i) => ({ tenantId, companyId, sequence: i + 1, productId: l.productId, uomId: l.uomId, plannedQuantity: l.quantity, doneQuantity: l.quantity, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null })) },
        },
        include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
      });
      await tx.stockMovement.createMany({
        data: lines.map((l, i) => ({
          tenantId,
          companyId,
          operationId: op.id,
          operationLineId: op.lines[i]!.id,
          productId: l.productId,
          sourceLocationId: source,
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
          const days = (n: number | null) => (n ? new Date(now.getTime() + n * 86400000) : null);
          lot = await tx.lotSerial.create({
            data: {
              tenantId,
              companyId,
              productId: p.id,
              lotNumber,
              expirationDate: p.useExpirationDate ? days(p.expirationTimeDays) : null,
              useDate: p.useExpirationDate ? days(p.useTimeDays) : null,
              removalDate: p.useExpirationDate ? days(p.removalTimeDays) : null,
              alertDate: p.useExpirationDate ? days(p.alertTimeDays) : null,
            },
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
      const [row] = await tx.$queryRaw<Array<{ qty: Prisma.Decimal }>>`
        SELECT COALESCE(SUM(t.q), 0) AS qty FROM (
          SELECT "baseQuantity" AS q FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${locationId} AND "lotId" = ${lotId}
          UNION ALL
          SELECT -"baseQuantity" FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${locationId} AND "lotId" = ${lotId}
        ) t`;
      const heldOnLot = (await this.ledger.heldOnLots(tx, companyId, locationId, [lotId], ownHold)).get(lotId) ?? ZERO;
      const reservedOnLot = (await this.ledger.reservedOnLots(tx, companyId, locationId, [lotId])).get(lotId) ?? ZERO;
      const balance = new Prisma.Decimal(row?.qty ?? 0).sub(heldOnLot).sub(reservedOnLot);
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
        lines: { create: d.lines.map((l, i) => ({ tenantId, companyId, sequence: i + 1, productId: l.productId, uomId: l.uomId, plannedQuantity: l.quantity, doneQuantity: l.quantity, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null })) },
      },
      include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
    });
    await tx.stockMovement.createMany({
      data: d.lines.map((l, i) => ({ tenantId, companyId, operationId: op.id, operationLineId: op.lines[i]!.id, productId: l.productId, sourceLocationId: d.source, destinationLocationId: d.destination, quantity: l.quantity, uomId: l.uomId, baseQuantity: l.base, lotId: l.lotId ?? null, lotNumberSnapshot: l.lotNumber ?? null, effectiveAt: now, createdById: actor.userId })),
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

  // -------------------------------------------------------------
  // SALES / PURCHASE INTEGRATION
  // -------------------------------------------------------------

  /**
   * Idempotently ensure an open receipt/delivery exists for the outstanding quantities of a confirmed order.
   * Serialized per order with a row lock, so retries and concurrent calls never create duplicates.
   */
  async ensureOperationForOrder(actor: InventoryActor, kind: OrderKind, orderId: string): Promise<{ operation: LinkedOperationRef | null; created: boolean }> {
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
      if (open) return { operation: open, created: false };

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
        orderLines = await tx.salesOrderLine.findMany({ where: { salesOrderId: orderId, lineType: 'PRODUCT' }, include: lineInclude, orderBy: { sequence: 'asc' } });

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
        const done = posted.get(l.id) ?? ZERO;
        const outstanding = ordered.sub(done);
        if (outstanding.lte(0)) continue;
        lines.push({
          tenantId,
          companyId,
          sequence: lines.length + 1,
          productId: l.productId!,
          uomId: l.uomId!,
          plannedQuantity: done.isZero() ? l.quantity : fromBaseQuantity(outstanding, l.uom.conversionFactor, baseFactor),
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
        if (OUTGOING_TYPES.includes(first.type)) {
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
  private async reserveFor(tx: Prisma.TransactionClient, tenantId: string, companyId: string, operationId: string): Promise<boolean> {
    return (await this.reserveLines(tx, { tenantId, companyId, userId: null }, operationId)).complete;
  }

  private async releaseReservations(tx: Prisma.TransactionClient, operationId: string, status: 'RELEASED' | 'CONSUMED'): Promise<void> {
    await tx.stockReservation.updateMany({
      where: { operationLine: { operationId }, status: 'ACTIVE' },
      data: { status },
    });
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
      this.prisma.uom.findMany({ where: { id: { in: input.map((l) => l.uomId) }, tenantId, isActive: true }, select: { id: true, name: true, categoryId: true } }),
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
          countedQuantity: new Prisma.Decimal(l.countedQuantity),
          lotId: l.lotId || null,
          lotNumberSnapshot: l.lotNumber?.trim() || null,
        };
      }

      if (!(l.plannedQuantity > 0)) throw new BadRequestException(`The planned quantity of "${product.name}" must be greater than 0`);
      return {
        tenantId,
        companyId,
        sequence: idx + 1,
        productId: product.id,
        uomId: uom.id,
        plannedQuantity: new Prisma.Decimal(l.plannedQuantity),
        doneQuantity: new Prisma.Decimal(l.doneQuantity ?? 0),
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
