import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StockOperationType } from '@prisma/client';
import type { AssignFefoLineResultDto, AssignFefoResultDto, FefoPickDto, FefoSuggestionDto } from '@nusa-erp/core-manifest';
import { lockStockOfProducts } from '../../common/sql/stock-lock';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { toBaseQuantity } from './inventory.constants';
import type { InventoryActor } from './inventory-access';

const ZERO = new Prisma.Decimal(0);
const OUTGOING_TYPES: StockOperationType[] = ['DELIVERY', 'INTERNAL_TRANSFER'];
const DAY = 86_400_000;

/** A lot's stock at one location: a lot that sits in several sub-locations has one row for each */
type LotRow = { id: string; lotNumber: string; expirationDate: Date | null; removalDate: Date | null; qty: Prisma.Decimal; locationId: string };

/** Key of a lot at a location in the maps of what earlier lines already took */
export const lotAtKey = (lotId: string, locationId: string) => `${lotId}|${locationId}`;

function lotStatus(expirationDate: Date | null, removalDate: Date | null, now: Date): FefoPickDto['status'] {
  if (!expirationDate && !removalDate) return 'NO_EXPIRY';
  if ((expirationDate && expirationDate <= now) || (removalDate && removalDate <= now)) return 'EXPIRED';
  if (expirationDate && expirationDate.getTime() - now.getTime() <= 30 * DAY) return 'EXPIRING_SOON';
  return 'GOOD';
}

/**
 * First Expired, First Out. Lots at a location are taken by removal date, then expiration date, then age; lots
 * without dates come last. Expired lots (or past their removal date) are skipped unless asked for, as Odoo does
 * when it reserves with the FEFO removal strategy.
 */
@Injectable()
export class LotFefoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerRepository,
  ) {}

  /**
   * Lots with stock at `locationId` or under it, in FEFO order, with the quantity on hand at each location (a lot that sits in
   * the location and in a sub-location has a row for each, the location itself first).
   */
  private async lotsAt(db: Prisma.TransactionClient | PrismaService, actor: InventoryActor, productId: string, locationId: string): Promise<LotRow[]> {
    const locationIds = await this.ledger.subtreeIds(db, actor.companyId, locationId);
    const locs = Prisma.join(locationIds);
    const rows = await db.$queryRaw<Array<Omit<LotRow, 'qty'> & { qty: Prisma.Decimal.Value; createdAt: Date }>>`
      SELECT lot.id, lot."lotNumber", lot."expirationDate", lot."removalDate", lot."createdAt", t.loc AS "locationId", SUM(t.q) AS qty
      FROM mod_inventory_lots_serials lot
      JOIN (
        SELECT "lotId", "destinationLocationId" AS loc, "baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${actor.companyId} AND "productId" = ${productId} AND "lotId" IS NOT NULL AND "destinationLocationId" IN (${locs})
        UNION ALL
        SELECT "lotId", "sourceLocationId" AS loc, -"baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${actor.companyId} AND "productId" = ${productId} AND "lotId" IS NOT NULL AND "sourceLocationId" IN (${locs})
      ) t ON t."lotId" = lot.id
      WHERE lot."tenantId" = ${actor.tenantId} AND lot."companyId" = ${actor.companyId} AND lot."productId" = ${productId}
      GROUP BY lot.id, t.loc
      HAVING SUM(t.q) > 0`;
    const time = (d: Date | null) => (d ? d.getTime() : Number.POSITIVE_INFINITY);
    return rows
      .map(({ createdAt, ...r }) => ({ row: { ...r, qty: new Prisma.Decimal(r.qty) } as LotRow, createdAt }))
      .sort(
        (a, b) =>
          time(a.row.removalDate ?? a.row.expirationDate) - time(b.row.removalDate ?? b.row.expirationDate) ||
          time(a.row.expirationDate) - time(b.row.expirationDate) ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.row.id.localeCompare(b.row.id) ||
          locationIds.indexOf(a.row.locationId) - locationIds.indexOf(b.row.locationId),
      )
      .map((x) => x.row);
  }

  /** Subtract, row by row, what other documents hold and what other operations reserved at the very location of the row. */
  private async netOfHoldsAndReservations(
    db: Prisma.TransactionClient | PrismaService,
    actor: InventoryActor,
    all: LotRow[],
    opts: { excludeHold?: { type: string; id: string }; excludeOperationId?: string; taken?: Map<string, Prisma.Decimal> },
  ): Promise<LotRow[]> {
    const byLocation = new Map<string, string[]>();
    for (const r of all) byLocation.set(r.locationId, [...(byLocation.get(r.locationId) ?? []), r.id]);
    const held = new Map<string, Prisma.Decimal>();
    const reserved = new Map<string, Prisma.Decimal>();
    for (const [loc, lotIds] of byLocation) {
      const [h, r] = await Promise.all([
        this.ledger.heldOnLots(db, actor.companyId, loc, lotIds, opts.excludeHold, { exact: true }),
        this.ledger.reservedOnLots(db, actor.companyId, loc, lotIds, opts.excludeOperationId, { exact: true }),
      ]);
      for (const [lotId, q] of h) held.set(lotAtKey(lotId, loc), q);
      for (const [lotId, q] of r) reserved.set(lotAtKey(lotId, loc), q);
    }
    return all
      .map((r) => {
        const key = lotAtKey(r.id, r.locationId);
        return { ...r, qty: r.qty.sub(held.get(key) ?? ZERO).sub(reserved.get(key) ?? ZERO).sub(opts.taken?.get(key) ?? ZERO) };
      })
      .filter((r) => r.qty.gt(0));
  }

  /**
   * Lots at a location net of what manufacturing orders hold on them and what other operations have reserved on them: the
   * lots a delivery can really take. `excludeOperationId` leaves out an operation's own reservation.
   */
  private async freeLotsAt(db: Prisma.TransactionClient | PrismaService, actor: InventoryActor, productId: string, locationId: string, excludeOperationId?: string): Promise<LotRow[]> {
    return this.netOfHoldsAndReservations(db, actor, await this.lotsAt(db, actor, productId, locationId), { excludeOperationId });
  }

  /** Picks the lots to take from rows already net of holds and reservations. */
  private pick(rows: LotRow[], requested: Prisma.Decimal, serial: boolean, includeExpired: boolean, now: Date) {
    const picks: Array<{ row: LotRow; take: Prisma.Decimal; status: FefoPickDto['status'] }> = [];
    let need = requested;
    let skipped = 0;
    for (const row of rows) {
      const status = lotStatus(row.expirationDate, row.removalDate, now);
      if (status === 'EXPIRED' && !includeExpired) {
        skipped++;
        continue;
      }
      if (need.lte(0)) break;
      const take = serial ? Prisma.Decimal.min(need, new Prisma.Decimal(1), row.qty) : Prisma.Decimal.min(need, row.qty);
      if (take.lte(0)) continue;
      picks.push({ row, take, status });
      need = need.sub(take);
    }
    return { picks, shortage: Prisma.Decimal.max(ZERO, need), skipped };
  }

  /**
   * Lots to take for `baseQuantity` of a tracked product at a location, earliest removal date first. Expired lots are
   * skipped. Returns the picks in base units and what no lot can cover.
   */
  /** The lots of a product that can be sold at a location now (not expired, not held or reserved), earliest expiry first */
  async availableLots(actor: InventoryActor, productId: string, locationId: string): Promise<Array<{ lotId: string; lotNumber: string; quantity: string; expirationDate: string | null }>> {
    const now = new Date();
    const rows = await this.freeLotsAt(this.prisma, actor, productId, locationId);
    const byLot = new Map<string, { lotNumber: string; qty: Prisma.Decimal; expirationDate: Date | null; removalDate: Date | null }>();
    for (const r of rows) {
      const cur = byLot.get(r.id);
      byLot.set(r.id, { lotNumber: r.lotNumber, expirationDate: r.expirationDate, removalDate: r.removalDate, qty: (cur?.qty ?? new Prisma.Decimal(0)).add(r.qty) });
    }
    return Array.from(byLot, ([lotId, l]) => ({ lotId, ...l }))
      .filter((l) => !(l.expirationDate && l.expirationDate <= now) && !(l.removalDate && l.removalDate <= now))
      .sort((a, b) => (a.removalDate ?? a.expirationDate ?? new Date(8.64e15)).getTime() - (b.removalDate ?? b.expirationDate ?? new Date(8.64e15)).getTime() || a.lotNumber.localeCompare(b.lotNumber))
      .map((l) => ({ lotId: l.lotId, lotNumber: l.lotNumber, quantity: l.qty.toString(), expirationDate: l.expirationDate?.toISOString() ?? null }));
  }

  async autoPick(
    db: Prisma.TransactionClient,
    actor: InventoryActor,
    productId: string,
    locationId: string,
    baseQuantity: Prisma.Decimal,
    serial: boolean,
    /**
     * `excludeHold`: the document's own hold does not count against it. `excludeOperationId`: neither does an operation's own
     * reservation. `taken`: lots already used by earlier lines (base quantity, by `lotAtKey`).
     */
    opts: { excludeHold?: { type: string; id: string }; excludeOperationId?: string; taken?: Map<string, Prisma.Decimal> } = {},
  ) {
    // What other documents hold on a lot, and what other operations reserved on it, is not free to pick
    const rows = await this.netOfHoldsAndReservations(db, actor, await this.lotsAt(db, actor, productId, locationId), opts);
    const { picks, shortage, skipped } = this.pick(rows, baseQuantity, serial, false, new Date());
    return { picks: picks.map((p) => ({ lotId: p.row.id, lotNumber: p.row.lotNumber, locationId: p.row.locationId, base: p.take })), shortage, skippedExpired: skipped };
  }

  async operationType(actor: InventoryActor, operationId: string): Promise<StockOperationType> {
    const op = await this.prisma.stockOperation.findFirst({ where: { id: operationId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { type: true } });
    if (!op) throw new NotFoundException('Operation not found');
    return op.type;
  }

  async suggest(actor: InventoryActor, q: { productId: string; locationId: string; quantity: number; includeExpired?: boolean }): Promise<FefoSuggestionDto> {
    const product = await this.prisma.product.findFirst({
      where: { id: q.productId, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { id: true, name: true, trackingMethod: true, baseUom: { select: { symbol: true } } },
    });
    if (!product) throw new NotFoundException('Product not found');
    if (product.trackingMethod === 'NONE') throw new BadRequestException('This product is not tracked by lot or serial number');
    const location = await this.prisma.stockLocation.count({ where: { id: q.locationId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!location) throw new NotFoundException('Location not found');

    const now = new Date();
    const requested = new Prisma.Decimal(q.quantity);
    const { picks, shortage, skipped } = this.pick(await this.freeLotsAt(this.prisma, actor, q.productId, q.locationId), requested, product.trackingMethod === 'SERIAL', Boolean(q.includeExpired), now);
    return {
      productId: product.id,
      productName: product.name,
      uomSymbol: product.baseUom.symbol,
      requested: requested.toString(),
      picks: picks.map((p) => ({
        lotId: p.row.id,
        lotNumber: p.row.lotNumber,
        expirationDate: p.row.expirationDate?.toISOString() ?? null,
        removalDate: p.row.removalDate?.toISOString() ?? null,
        available: p.row.qty.toString(),
        take: p.take.toString(),
        status: p.status,
      })),
      shortage: shortage.toString(),
      skippedExpired: skipped,
    };
  }

  /**
   * "Assign lots (FEFO)" on a draft delivery or transfer: every line of a tracked product without a lot is split into
   * one line per lot, in FEFO order. A part no lot covers stays on a line without lot.
   */
  async assign(actor: InventoryActor, operationId: string): Promise<AssignFefoResultDto> {
    const result: AssignFefoLineResultDto[] = [];
    await this.prisma.$transaction(async (tx) => {
      // The operation row first, like validate, reserve and cancel: the status is read under the lock, so a validation that commits
      // meanwhile is seen (and refused) instead of having its lines rewritten from this stale snapshot
      if (!(await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, operationId))) throw new NotFoundException('Operation not found');
      const op = await tx.stockOperation.findFirst({
        where: { id: operationId, tenantId: actor.tenantId, companyId: actor.companyId },
        include: { lines: { orderBy: [{ sequence: 'asc' }, { id: 'asc' }], include: { product: { select: { id: true, name: true, trackingMethod: true, baseUom: { select: { conversionFactor: true } } } }, uom: { select: { conversionFactor: true } } } } },
      });
      if (!op) throw new NotFoundException('Operation not found');
      if (!OUTGOING_TYPES.includes(op.type)) throw new BadRequestException('Lots are assigned on deliveries and internal transfers');
      if (op.status === 'READY') throw new BadRequestException('Set the operation back to draft before assigning lots');
      if (op.status !== 'DRAFT') throw new BadRequestException(`The operation is already ${op.status}`);
      // Reserving already picks the lots (FEFO) and splits the lines; assigning on top of a partial reservation would fight it
      if (await tx.stockReservation.count({ where: { operationLine: { operationId }, status: 'ACTIVE' } })) {
        throw new BadRequestException('This operation already holds stock: unreserve it before assigning lots');
      }

      // Then the stock lock of the products, so the free lots read below cannot change under this run
      await lockStockOfProducts(tx, actor.companyId, op.lines.filter((l) => l.product.trackingMethod !== 'NONE').map((l) => l.productId));

      const now = new Date();
      const used = new Map<string, Prisma.Decimal>(); // lotAtKey -> base quantity taken by earlier lines of this run
      const out: Array<{ base: (typeof op.lines)[number]; planned: Prisma.Decimal; done: Prisma.Decimal; lotId: string | null; lotNumber: string | null; id?: string; sourceLocationId?: string | null }> = [];

      for (const line of op.lines) {
        const tracked = line.product.trackingMethod !== 'NONE';
        if (!tracked || line.lotId || line.plannedQuantity.lte(0)) {
          out.push({ base: line, planned: line.plannedQuantity, done: line.doneQuantity, lotId: line.lotId, lotNumber: line.lotNumberSnapshot, id: line.id });
          continue;
        }
        const baseQty = toBaseQuantity(line.plannedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
        const rows = (await this.freeLotsAt(tx, actor, line.productId, op.sourceLocationId)).map((r) => ({ ...r, qty: r.qty.sub(used.get(lotAtKey(r.id, r.locationId)) ?? ZERO) })).filter((r) => r.qty.gt(0));
        const { picks, shortage } = this.pick(rows, baseQty, line.product.trackingMethod === 'SERIAL', false, now);
        if (picks.length === 0) {
          out.push({ base: line, planned: line.plannedQuantity, done: line.doneQuantity, lotId: null, lotNumber: null, id: line.id });
          result.push({ lineId: line.id, productName: line.product.name, picks: [], shortage: line.plannedQuantity.toString() });
          continue;
        }
        // Back to the line unit: factor = base units per line unit
        const perLine = line.uom.conversionFactor.div(line.product.baseUom.conversionFactor);
        const toLine = (base: Prisma.Decimal) => base.div(perLine).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
        const hadDone = line.doneQuantity.gt(0);
        picks.forEach((p, i) => {
          used.set(lotAtKey(p.row.id, p.row.locationId), (used.get(lotAtKey(p.row.id, p.row.locationId)) ?? ZERO).add(p.take));
          const qty = toLine(p.take);
          out.push({ base: line, planned: qty, done: hadDone ? qty : ZERO, lotId: p.row.id, lotNumber: p.row.lotNumber, id: i === 0 ? line.id : undefined, sourceLocationId: p.row.locationId === op.sourceLocationId ? null : p.row.locationId });
        });
        if (shortage.gt(0)) out.push({ base: line, planned: toLine(shortage), done: ZERO, lotId: null, lotNumber: null });
        result.push({ lineId: line.id, productName: line.product.name, picks: picks.map((p) => ({ lotNumber: p.row.lotNumber, quantity: toLine(p.take).toString() })), shortage: toLine(shortage).toString() });
      }

      if (result.length === 0) return;
      // Rewrite the lines: existing ones are updated in place, split parts are created, order is kept
      for (let i = 0; i < out.length; i++) {
        const o = out[i]!;
        const data = { sequence: i + 1, plannedQuantity: o.planned, doneQuantity: o.done, lotId: o.lotId, lotNumberSnapshot: o.lotNumber, ...(o.sourceLocationId !== undefined ? { sourceLocationId: o.sourceLocationId } : {}) };
        if (o.id) await tx.stockOperationLine.update({ where: { id: o.id }, data });
        else {
          await tx.stockOperationLine.create({
            data: {
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              operationId,
              productId: o.base.productId,
              uomId: o.base.uomId,
              salesOrderLineId: o.base.salesOrderLineId,
              purchaseOrderLineId: o.base.purchaseOrderLineId,
              returnOfLineId: o.base.returnOfLineId,
              ...data,
            },
          });
        }
      }
      await tx.stockOperation.update({ where: { id: operationId }, data: { version: { increment: 1 } } });
    });
    if (result.length) {
      await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'inventory.lots.fefo-assigned', entity: 'StockOperation', entityId: operationId, payload: { lines: result.length } });
    }
    return { operationId, assignedLines: result.filter((r) => r.picks.length > 0).length, lines: result };
  }
}
