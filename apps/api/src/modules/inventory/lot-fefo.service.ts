import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StockOperationType } from '@prisma/client';
import type { AssignFefoLineResultDto, AssignFefoResultDto, FefoPickDto, FefoSuggestionDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { toBaseQuantity } from './inventory.constants';
import type { InventoryActor } from './inventory-access';

const ZERO = new Prisma.Decimal(0);
const OUTGOING_TYPES: StockOperationType[] = ['DELIVERY', 'INTERNAL_TRANSFER'];
const DAY = 86_400_000;

type LotRow = { id: string; lotNumber: string; expirationDate: Date | null; removalDate: Date | null; qty: Prisma.Decimal };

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

  /** Lots with stock at `locationId`, in FEFO order, with the quantity on hand. */
  private async lotsAt(db: Prisma.TransactionClient | PrismaService, actor: InventoryActor, productId: string, locationId: string): Promise<LotRow[]> {
    const rows = await db.$queryRaw<LotRow[]>`
      SELECT lot.id, lot."lotNumber", lot."expirationDate", lot."removalDate",
        SUM(CASE WHEN m."destinationLocationId" = ${locationId} THEN m."baseQuantity" ELSE 0 END)
        - SUM(CASE WHEN m."sourceLocationId" = ${locationId} THEN m."baseQuantity" ELSE 0 END) AS qty
      FROM mod_inventory_lots_serials lot
      JOIN mod_inventory_movements m ON m."lotId" = lot.id
      WHERE lot."tenantId" = ${actor.tenantId} AND lot."companyId" = ${actor.companyId} AND lot."productId" = ${productId}
        AND (m."destinationLocationId" = ${locationId} OR m."sourceLocationId" = ${locationId})
      GROUP BY lot.id
      HAVING SUM(CASE WHEN m."destinationLocationId" = ${locationId} THEN m."baseQuantity" ELSE 0 END)
           - SUM(CASE WHEN m."sourceLocationId" = ${locationId} THEN m."baseQuantity" ELSE 0 END) > 0
      ORDER BY COALESCE(lot."removalDate", lot."expirationDate") ASC NULLS LAST, lot."expirationDate" ASC NULLS LAST, lot."createdAt" ASC`;
    return rows.map((r) => ({ ...r, qty: new Prisma.Decimal(r.qty) }));
  }

  /**
   * Lots at a location net of what manufacturing orders hold on them and what other operations have reserved on them: the
   * lots a delivery can really take. `excludeOperationId` leaves out an operation's own reservation.
   */
  private async freeLotsAt(db: Prisma.TransactionClient | PrismaService, actor: InventoryActor, productId: string, locationId: string, excludeOperationId?: string): Promise<LotRow[]> {
    const all = await this.lotsAt(db, actor, productId, locationId);
    const ids = all.map((r) => r.id);
    const [held, reserved] = await Promise.all([
      this.ledger.heldOnLots(db, actor.companyId, locationId, ids),
      this.ledger.reservedOnLots(db, actor.companyId, locationId, ids, excludeOperationId),
    ]);
    return all.map((r) => ({ ...r, qty: r.qty.sub(held.get(r.id) ?? ZERO).sub(reserved.get(r.id) ?? ZERO) })).filter((r) => r.qty.gt(0));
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
  async autoPick(
    db: Prisma.TransactionClient,
    actor: InventoryActor,
    productId: string,
    locationId: string,
    baseQuantity: Prisma.Decimal,
    serial: boolean,
    /**
     * `excludeHold`: the document's own hold does not count against it. `excludeOperationId`: neither does an operation's own
     * reservation. `taken`: lots already used by earlier lines (base quantity).
     */
    opts: { excludeHold?: { type: string; id: string }; excludeOperationId?: string; taken?: Map<string, Prisma.Decimal> } = {},
  ) {
    // What other documents hold on a lot, and what other operations reserved on it, is not free to pick
    const all = await this.lotsAt(db, actor, productId, locationId);
    const ids = all.map((r) => r.id);
    const [held, reserved] = await Promise.all([
      this.ledger.heldOnLots(db, actor.companyId, locationId, ids, opts.excludeHold),
      this.ledger.reservedOnLots(db, actor.companyId, locationId, ids, opts.excludeOperationId),
    ]);
    const rows = all
      .map((r) => ({ ...r, qty: r.qty.sub(held.get(r.id) ?? ZERO).sub(reserved.get(r.id) ?? ZERO).sub(opts.taken?.get(r.id) ?? ZERO) }))
      .filter((r) => r.qty.gt(0));
    const { picks, shortage, skipped } = this.pick(rows, baseQuantity, serial, false, new Date());
    return { picks: picks.map((p) => ({ lotId: p.row.id, lotNumber: p.row.lotNumber, base: p.take })), shortage, skippedExpired: skipped };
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

      const now = new Date();
      const used = new Map<string, Prisma.Decimal>(); // lotId -> base quantity taken by earlier lines of this run
      const out: Array<{ base: (typeof op.lines)[number]; planned: Prisma.Decimal; done: Prisma.Decimal; lotId: string | null; lotNumber: string | null; id?: string }> = [];

      for (const line of op.lines) {
        const tracked = line.product.trackingMethod !== 'NONE';
        if (!tracked || line.lotId || line.plannedQuantity.lte(0)) {
          out.push({ base: line, planned: line.plannedQuantity, done: line.doneQuantity, lotId: line.lotId, lotNumber: line.lotNumberSnapshot, id: line.id });
          continue;
        }
        const baseQty = toBaseQuantity(line.plannedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
        const rows = (await this.freeLotsAt(tx, actor, line.productId, op.sourceLocationId)).map((r) => ({ ...r, qty: r.qty.sub(used.get(r.id) ?? ZERO) })).filter((r) => r.qty.gt(0));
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
          used.set(p.row.id, (used.get(p.row.id) ?? ZERO).add(p.take));
          const qty = toLine(p.take);
          out.push({ base: line, planned: qty, done: hadDone ? qty : ZERO, lotId: p.row.id, lotNumber: p.row.lotNumber, id: i === 0 ? line.id : undefined });
        });
        if (shortage.gt(0)) out.push({ base: line, planned: toLine(shortage), done: ZERO, lotId: null, lotNumber: null });
        result.push({ lineId: line.id, productName: line.product.name, picks: picks.map((p) => ({ lotNumber: p.row.lotNumber, quantity: toLine(p.take).toString() })), shortage: toLine(shortage).toString() });
      }

      if (result.length === 0) return;
      // Rewrite the lines: existing ones are updated in place, split parts are created, order is kept
      for (let i = 0; i < out.length; i++) {
        const o = out[i]!;
        const data = { sequence: i + 1, plannedQuantity: o.planned, doneQuantity: o.done, lotId: o.lotId, lotNumberSnapshot: o.lotNumber };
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
