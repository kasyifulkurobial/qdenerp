import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { StockLedgerRepository } from './stock-ledger.repository';
import { LotFefoService, lotAtKey } from './lot-fefo.service';
import { toBaseQuantity } from './inventory.constants';
import type { InventoryActor } from './inventory-access';

const ZERO = new Prisma.Decimal(0);

export interface StockHoldWant {
  productId: string;
  uomId: string;
  quantity: Prisma.Decimal;
}

/**
 * Stock set aside for a document that has no stock operation yet (a confirmed manufacturing order). A hold is
 * counted as reserved everywhere availability is computed, so deliveries, transfers, POS sales and other orders cannot
 * take what is held. Like Odoo's reservation it holds what is available now, never more than needed.
 */
@Injectable()
export class StockHoldService {
  constructor(
    private readonly ledger: StockLedgerRepository,
    private readonly fefo: LotFefoService,
  ) {}

  /**
   * Replace the holds of `sourceId` at `locationId` with what is available now, up to each wanted quantity.
   * Returns the held quantity per product in the unit of the want (so a screen can show "held 3 of 4").
   */
  async reserve(tx: Prisma.TransactionClient, actor: InventoryActor, req: { sourceType: string; sourceId: string; locationId: string; wants: StockHoldWant[] }): Promise<Map<string, Prisma.Decimal>> {
    const { tenantId, companyId } = actor;
    const location = await tx.stockLocation.findFirst({ where: { id: req.locationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true } });
    if (!location) throw new BadRequestException('The location was not found, is inactive, or is not an internal location of this company');
    const productIds = Array.from(new Set(req.wants.map((w) => w.productId)));
    const [products, uoms] = await Promise.all([
      tx.product.findMany({ where: { id: { in: productIds }, tenantId, companyId }, select: { id: true, trackingMethod: true, baseUom: { select: { conversionFactor: true } } } }),
      tx.uom.findMany({ where: { id: { in: req.wants.map((w) => w.uomId) }, tenantId }, select: { id: true, conversionFactor: true } }),
    ]);
    // Per-product locks keep two orders from holding the same last units
    await this.ledger.lockProducts(tx, companyId, productIds);
    await tx.stockHold.deleteMany({ where: { companyId, sourceType: req.sourceType, sourceId: req.sourceId } });
    const [onHand, reserved] = await Promise.all([
      this.ledger.onHandAtLocation(tx, companyId, location.id, productIds),
      this.ledger.reservedAtLocation(tx, companyId, location.id, productIds),
    ]);
    const free = new Map(productIds.map((id) => [id, Prisma.Decimal.max(ZERO, (onHand.get(id) ?? ZERO).sub(reserved.get(id) ?? ZERO))]));
    const held = new Map<string, Prisma.Decimal>();
    const rows: Prisma.StockHoldCreateManyInput[] = [];
    // Lots already picked by earlier wants of this call, by lotAtKey (two wants of one tracked product must not take the same lot twice)
    const taken = new Map<string, Prisma.Decimal>();
    for (const w of req.wants) {
      const product = products.find((p) => p.id === w.productId);
      const uom = uoms.find((u) => u.id === w.uomId);
      if (!product || !uom || !w.quantity.gt(0)) continue;
      const need = toBaseQuantity(w.quantity, uom.conversionFactor, product.baseUom.conversionFactor);
      const take = Prisma.Decimal.min(need, free.get(w.productId) ?? ZERO);
      if (!take.gt(0)) continue;
      // Tracked products are held lot by lot, earliest expiry first, never a lot another document holds or one that expired
      let heldBase = take;
      if (product.trackingMethod === 'NONE') {
        rows.push({ tenantId, companyId, productId: w.productId, locationId: location.id, baseQuantity: take, sourceType: req.sourceType, sourceId: req.sourceId });
      } else {
        const picked = await this.fefo.autoPick(tx, actor, w.productId, location.id, take, product.trackingMethod === 'SERIAL', { taken });
        heldBase = picked.picks.reduce((a, p) => a.add(p.base), ZERO);
        for (const p of picked.picks) taken.set(lotAtKey(p.lotId, p.locationId), (taken.get(lotAtKey(p.lotId, p.locationId)) ?? ZERO).add(p.base));
        for (const p of picked.picks) rows.push({ tenantId, companyId, productId: w.productId, locationId: location.id, lotId: p.lotId, baseQuantity: p.base, sourceType: req.sourceType, sourceId: req.sourceId });
      }
      if (!heldBase.gt(0)) continue;
      free.set(w.productId, (free.get(w.productId) ?? ZERO).sub(heldBase));
      // Back to the unit of the want
      const perLine = uom.conversionFactor.div(product.baseUom.conversionFactor);
      held.set(w.productId, heldBase.div(perLine).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
    }
    if (rows.length) await tx.stockHold.createMany({ data: rows });
    return held;
  }

  async release(tx: Prisma.TransactionClient, actor: InventoryActor, sourceType: string, sourceId: string): Promise<void> {
    await tx.stockHold.deleteMany({ where: { companyId: actor.companyId, sourceType, sourceId } });
  }
}
