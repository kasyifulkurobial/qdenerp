import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MrpResupplyResultDto, MrpSubcontractOverviewDto, MrpSubcontractRequirementDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { DomainEventsService, OrderLifecycleEvent } from '../../core/events/domain-events.service';
import { PostingHooksService, type DocumentPostingContext, type ReturnRoute, type ReturnRouteContext } from '../../core/events/posting-hooks.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { StockOperationsService } from '../inventory/stock-operations.service';
import { StockLedgerRepository } from '../inventory/stock-ledger.repository';
import { LotFefoService } from '../inventory/lot-fefo.service';
import { SUBCONTRACT_LOCATION_PREFIX, WarehousesService } from '../inventory/warehouses.service';
import { InventoryValuationService } from '../inventory/inventory-valuation.service';
import { TX, nextDocumentNumber } from '../../common/module-support';
import { explodeKits, type RecipeLine } from './bom-explosion';
import { ResupplyDto } from './dto/manufacturing.dto';

const ZERO = new Prisma.Decimal(0);
const q4 = (v: Prisma.Decimal) => v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Subcontracting (Odoo 19 mrp_subcontracting): a SUBCONTRACT bill of materials names the vendors that may build the
 * product. Each vendor has its own owned location, so components sent to it stay company stock and it is clear what
 * every subcontractor holds. When the purchase receipt from such a vendor is validated, the components for the quantity
 * received are consumed from that vendor's location and their cost is added to the receipt, so the goods are worth the
 * vendor's price plus the components (mrp_subcontracting_account). A finished order is recorded for traceability and cost.
 * A recipe may send the missing components by itself when a purchase order is confirmed ("Resupply Subcontractor on Order").
 */
@Injectable()
export class SubcontractingService implements OnModuleInit {
  private readonly logger = new Logger(SubcontractingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hooks: PostingHooksService,
    private readonly events: DomainEventsService,
    private readonly stock: StockOperationsService,
    private readonly ledger: StockLedgerRepository,
    private readonly fefo: LotFefoService,
    private readonly warehouses: WarehousesService,
    private readonly valuation: InventoryValuationService,
  ) {}

  onModuleInit(): void {
    this.hooks.register('stock-receipt.validated', (tx, ctx) => this.onReceiptValidated(tx, ctx));
    this.hooks.registerReturnRoute((tx, ctx) => this.routeReturnOfSubcontractReceipt(tx, ctx));
    this.events.on('purchase.order.confirmed', (e) => this.onPurchaseConfirmed(e));
  }

  private async installed(db: Db, tenantId: string): Promise<boolean> {
    const row = await db.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId, moduleId: 'manufacturing' } }, select: { status: true } });
    return row?.status === 'INSTALLED';
  }

  /** The recipe's components for `runs` runs of the recipe: kits exploded, quantities scaled. */
  private async scaledComponents(db: Db, tenantId: string, companyId: string, bom: { lines: Array<{ componentId: string; quantity: Prisma.Decimal; uomId: string }> }, runs: Prisma.Decimal): Promise<RecipeLine[]> {
    const exploded = await explodeKits(db, tenantId, companyId, bom.lines.map((l) => ({ componentId: l.componentId, quantity: l.quantity, uomId: l.uomId })));
    return exploded.map((l) => ({ ...l, quantity: q4(l.quantity.mul(runs)) })).filter((l) => l.quantity.gt(0));
  }

  /**
   * Request lines for a set of components: untracked ones as they are, tracked ones split over the earliest-expiring lots
   * at `locationId` (FEFO). `owner` tells which component each line belongs to, for costs and traceability.
   */
  private async withLots(db: Prisma.TransactionClient, actor: ModuleActor, locationId: string, comps: RecipeLine[]) {
    const [products, uoms] = await Promise.all([
      db.product.findMany({ where: { id: { in: comps.map((c) => c.componentId) } }, select: { id: true, name: true, trackingMethod: true, baseUom: { select: { symbol: true, conversionFactor: true } } } }),
      db.uom.findMany({ where: { id: { in: comps.map((c) => c.uomId) } }, select: { id: true, symbol: true, conversionFactor: true } }),
    ]);
    const lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }> = [];
    const owner: number[] = [];
    for (const [i, c] of comps.entries()) {
      const p = products.find((x) => x.id === c.componentId)!;
      if (p.trackingMethod === 'NONE') {
        lines.push({ productId: c.componentId, uomId: c.uomId, quantity: c.quantity });
        owner.push(i);
        continue;
      }
      const perLine = uoms.find((u) => u.id === c.uomId)!.conversionFactor.div(p.baseUom.conversionFactor);
      const picked = await this.fefo.autoPick(db, actor, c.componentId, locationId, c.quantity.mul(perLine), p.trackingMethod === 'SERIAL');
      if (picked.shortage.gt(0)) throw new BadRequestException(`Not enough stock of "${p.name}" in lots that have not expired${picked.skippedExpired ? ` (${picked.skippedExpired} expired lot(s) are skipped)` : ''}`);
      let left = c.quantity;
      for (const [k, pick] of picked.picks.entries()) {
        const q = k === picked.picks.length - 1 ? left : q4(pick.base.div(perLine));
        left = left.sub(q);
        lines.push({ productId: c.componentId, uomId: c.uomId, quantity: q, lotId: pick.lotId });
        owner.push(i);
      }
    }
    return { lines, owner, products, uoms };
  }

  // ---------------------------------------------------------------
  // Receipt validated: complete the subcontract order
  // ---------------------------------------------------------------

  private async onReceiptValidated(tx: Prisma.TransactionClient, ctx: DocumentPostingContext): Promise<void> {
    if (!(await this.installed(tx, ctx.tenantId))) return;
    const op = await tx.stockOperation.findFirst({
      where: { id: ctx.documentId, tenantId: ctx.tenantId, companyId: ctx.companyId },
      include: { lines: { orderBy: { sequence: 'asc' }, include: { uom: { select: { conversionFactor: true } } } } },
    });
    if (!op?.partnerId) return;
    const actor: ModuleActor = { tenantId: ctx.tenantId, companyId: ctx.companyId, userId: ctx.userId ?? null, can: () => true };

    for (const line of op.lines) {
      if (line.doneQuantity.lte(0)) continue;
      const bom = await tx.mrpBom.findFirst({
        where: { tenantId: ctx.tenantId, companyId: ctx.companyId, isActive: true, type: 'SUBCONTRACT', productId: line.productId, subcontractors: { some: { partnerId: op.partnerId } } },
        orderBy: { createdAt: 'desc' },
        include: { lines: { orderBy: { sequence: 'asc' } }, uom: { select: { conversionFactor: true } } },
      });
      if (!bom) continue; // not a subcontracted product, or not from one of its subcontractors

      const subLocation = await this.warehouses.ensureSubcontractLocation(tx, ctx.tenantId, ctx.companyId, op.partnerId);
      const made = q4(line.doneQuantity.mul(line.uom.conversionFactor).div(bom.uom.conversionFactor));
      const comps = await this.scaledComponents(tx, ctx.tenantId, ctx.companyId, bom, made.div(bom.quantity));
      if (comps.length === 0) continue;
      const withLots = await this.withLots(tx, actor, subLocation, comps);

      let used;
      try {
        used = await this.stock.postSubcontractConsumption(tx, actor, { locationId: subLocation, reference: op.documentNumber, lines: withLots.lines });
      } catch (err) {
        if (err instanceof BadRequestException) {
          throw new BadRequestException(`The subcontractor does not hold the components for ${bom.code}: ${err.message}. Send them first (Manufacturing > Subcontracting).`);
        }
        throw err;
      }
      // The receipt was valued at the vendor's price (the service); the components make the goods worth more
      const { serviceValue } = await this.valuation.addValueToReceiptLine(tx, actor, { operationId: op.id, operationLineId: line.id, amount: used.materialCost, consumeOperationId: used.operationId, reference: op.documentNumber });

      // A finished order, for cost and traceability (Odoo creates the subcontract MO)
      const number = await nextDocumentNumber(tx, ctx.tenantId, ctx.companyId, 'MRP_PRODUCTION', 'MO');
      const total = used.materialCost.add(serviceValue);
      const now = new Date();
      const mo = await tx.mrpProduction.create({
        data: {
          tenantId: ctx.tenantId,
          companyId: ctx.companyId,
          number,
          productId: line.productId,
          bomId: bom.id,
          quantity: made,
          uomId: bom.uomId,
          status: 'DONE',
          componentLocationId: subLocation,
          finishedLocationId: op.destinationLocationId,
          scheduledDate: now,
          producedQuantity: made,
          materialCost: used.materialCost,
          laborCost: 0,
          serviceCost: serviceValue,
          totalCost: total,
          unitCost: made.gt(0) ? total.div(made).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO,
          consumeOperationId: used.operationId,
          produceOperationId: op.id,
          subcontractorId: op.partnerId,
          bomRevision: bom.revision,
          origin: op.documentNumber,
          finishedLotNumber: line.lotNumberSnapshot,
          startedAt: now,
          finishedAt: now,
          createdById: ctx.userId ?? null,
        },
      });
      for (const [i, c] of comps.entries()) {
        const mine = withLots.lines.map((l, k) => ({ l, k })).filter(({ k }) => withLots.owner[k] === i);
        const cost = mine.reduce((a, { k }) => a.add(used.components[k]!.totalValue), ZERO);
        const row = await tx.mrpProductionComponent.create({
          data: { productionId: mo.id, sequence: i + 1, productId: c.componentId, uomId: c.uomId, plannedQuantity: c.quantity, consumedQuantity: c.quantity, totalCost: cost.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), unitCost: q4(cost.div(c.quantity)) },
        });
        const lots = mine.filter(({ l }) => l.lotId);
        if (lots.length) await tx.mrpProductionComponentLot.createMany({ data: lots.map(({ l }) => ({ componentId: row.id, lotId: l.lotId!, quantity: l.quantity })) });
      }
      await this.audit.log({ tenantId: ctx.tenantId, companyId: ctx.companyId, userId: ctx.userId ?? null, action: 'manufacturing.subcontract.completed', entity: 'MrpProduction', entityId: mo.id, payload: { receipt: op.documentNumber, bom: bom.code, made: made.toString(), componentCost: used.materialCost.toString(), serviceCost: serviceValue.toString() } });
    }
  }

  /**
   * Returning subcontracted goods (Odoo mrp_subcontracting, stock.return.picking): the goods do not go back to the vendor
   * as a seller but to the subcontractor's own location, which is still company stock, so nothing is valued and the books
   * stay as they were; the quantity received on the order goes down. The return is an internal transfer, validated like one.
   * Subcontracted goods and other goods of the same receipt cannot be returned together.
   */
  private async routeReturnOfSubcontractReceipt(tx: Prisma.TransactionClient, ctx: ReturnRouteContext): Promise<ReturnRoute | null> {
    if (!(await this.installed(tx, ctx.tenantId))) return null;
    const made = await tx.mrpProduction.findMany({ where: { tenantId: ctx.tenantId, companyId: ctx.companyId, produceOperationId: ctx.operationId, subcontractorId: { not: null } }, select: { productId: true, subcontractorId: true } });
    if (made.length === 0) return null;
    const subcontracted = new Set(made.map((m) => m.productId));
    const subcontractedLines = ctx.productIds.filter((p) => subcontracted.has(p));
    if (subcontractedLines.length === 0) return null;
    if (subcontractedLines.length !== ctx.productIds.length) {
      throw new BadRequestException('Return the subcontracted goods and the other goods of this receipt separately: the subcontracted goods go back to the subcontractor.');
    }
    const vendorId = made.find((m) => subcontracted.has(m.productId))!.subcontractorId!;
    return { destinationLocationId: await this.warehouses.ensureSubcontractLocation(tx, ctx.tenantId, ctx.companyId, vendorId) };
  }

  // ---------------------------------------------------------------
  // Resupply on purchase order confirmation
  // ---------------------------------------------------------------

  private async onPurchaseConfirmed(e: OrderLifecycleEvent): Promise<void> {
    if (!(await this.installed(this.prisma, e.tenantId))) return;
    const actor: ModuleActor = { tenantId: e.tenantId, companyId: e.companyId, userId: e.userId, can: () => true };
    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: e.orderId, tenantId: e.tenantId, companyId: e.companyId },
      select: { documentNumber: true, vendorId: true, lines: { where: { productId: { not: null } }, select: { productId: true, quantity: true, uomId: true } } },
    });
    if (!po) return;
    // Components come from the stock of the first active warehouse, as the receipt of the order goes to it
    const warehouse = await this.prisma.warehouse.findFirst({ where: { tenantId: e.tenantId, companyId: e.companyId, isActive: true, stockLocationId: { not: null } }, orderBy: { createdAt: 'asc' }, select: { stockLocationId: true } });
    if (!warehouse?.stockLocationId) return;
    for (const line of po.lines) {
      const bom = await this.prisma.mrpBom.findFirst({
        where: { tenantId: e.tenantId, companyId: e.companyId, isActive: true, type: 'SUBCONTRACT', autoResupply: true, productId: line.productId!, subcontractors: { some: { partnerId: po.vendorId } } },
        orderBy: { createdAt: 'desc' },
        include: { uom: { select: { conversionFactor: true } } },
      });
      if (!bom) continue;
      const lineUom = await this.prisma.uom.findUnique({ where: { id: line.uomId }, select: { conversionFactor: true } });
      const quantity = q4(line.quantity.mul(lineUom?.conversionFactor ?? bom.uom.conversionFactor).div(bom.uom.conversionFactor));
      try {
        const sent = await this.send(actor, { bomId: bom.id, vendorId: po.vendorId, quantity, sourceLocationId: warehouse.stockLocationId, onlyShortfall: true, note: `Resupply ${po.documentNumber}` });
        if (sent) this.logger.log(`Purchase order ${po.documentNumber}: components for ${bom.code} sent in ${sent.documentNumber}`);
      } catch (err) {
        // Not enough in stock yet: the order stays confirmed and the Subcontracting screen shows what is left to send
        if (err instanceof BadRequestException || err instanceof NotFoundException) {
          this.logger.warn(`Purchase order ${po.documentNumber}: components for ${bom.code} were not sent: ${err.message}`);
          continue;
        }
        throw err;
      }
    }
  }

  // ---------------------------------------------------------------
  // Screens
  // ---------------------------------------------------------------

  private async heldAt(db: Db, companyId: string, locationId: string | null, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    return locationId && productIds.length ? this.ledger.onHandAtLocation(db, companyId, locationId, productIds) : new Map();
  }

  /** What each subcontractor holds, and the recipes. */
  async overview(actor: ModuleActor): Promise<MrpSubcontractOverviewDto> {
    const boms = await this.prisma.mrpBom.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'SUBCONTRACT' },
      orderBy: { code: 'asc' },
      include: { product: { select: { name: true } }, uom: { select: { symbol: true } }, subcontractors: true, lines: { orderBy: { sequence: 'asc' }, include: { component: { select: { name: true } }, uom: { select: { symbol: true } } } } },
    });
    // Every vendor of a recipe, and every vendor that holds stock (a vendor removed from a recipe still has its location)
    const locations = await this.prisma.stockLocation.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, code: { startsWith: SUBCONTRACT_LOCATION_PREFIX } }, select: { id: true, code: true } });
    const idPrefixes = locations.map((l) => l.code.slice(SUBCONTRACT_LOCATION_PREFIX.length).toLowerCase());
    const partners = await this.prisma.contact.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, OR: [{ id: { in: boms.flatMap((b) => b.subcontractors.map((s) => s.partnerId)) } }, ...idPrefixes.map((p) => ({ id: { startsWith: p } }))] },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const vendors: MrpSubcontractOverviewDto['vendors'] = [];
    for (const partner of partners) {
      const locationId = await this.warehouses.findSubcontractLocation(this.prisma, actor.companyId, partner.id);
      let held: MrpSubcontractOverviewDto['vendors'][number]['held'] = [];
      if (locationId) {
        const moved = await this.prisma.stockMovement.findMany({ where: { companyId: actor.companyId, OR: [{ destinationLocationId: locationId }, { sourceLocationId: locationId }] }, distinct: ['productId'], select: { productId: true } });
        const ids = moved.map((m) => m.productId);
        const onHand = await this.heldAt(this.prisma, actor.companyId, locationId, ids);
        const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, baseUom: { select: { symbol: true } } } });
        held = ids.filter((id) => (onHand.get(id) ?? ZERO).gt(0)).map((id) => ({ productId: id, productName: products.find((p) => p.id === id)?.name ?? '', uomSymbol: products.find((p) => p.id === id)?.baseUom.symbol ?? '', quantity: (onHand.get(id) ?? ZERO).toFixed(4) }));
      }
      vendors.push({ partnerId: partner.id, name: partner.name, locationId, locationCode: locationId ? locations.find((l) => l.id === locationId)?.code ?? null : null, held });
    }
    return {
      vendors,
      recipes: boms.map((b) => ({
        bomId: b.id,
        code: b.code,
        productId: b.productId,
        productName: b.product.name,
        quantity: b.quantity.toFixed(4),
        uomSymbol: b.uom.symbol,
        autoResupply: b.autoResupply,
        subcontractors: b.subcontractors.map((s) => ({ partnerId: s.partnerId, name: partners.find((p) => p.id === s.partnerId)?.name ?? '' })),
        components: b.lines.map((l) => ({ productId: l.componentId, productName: l.component.name, uomSymbol: l.uom.symbol, perRun: l.quantity.toFixed(4) })),
      })),
    };
  }

  /** For a purchase order: its subcontracted lines, what is still to be received, and which components to send. */
  async requirements(actor: ModuleActor, purchaseOrderId: string): Promise<MrpSubcontractRequirementDto> {
    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: purchaseOrderId, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { id: true, documentNumber: true, vendorId: true, lines: { where: { productId: { not: null } }, orderBy: { sequence: 'asc' }, select: { id: true, productId: true, quantity: true, uomId: true } } },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    const vendor = await this.prisma.contact.findUnique({ where: { id: po.vendorId }, select: { name: true } });
    const locationId = await this.warehouses.findSubcontractLocation(this.prisma, actor.companyId, po.vendorId);
    const posted = await this.ledger.postedForOrderLines(this.prisma, 'purchaseOrderLineId', po.lines.map((l) => l.id));
    const out: MrpSubcontractRequirementDto['lines'] = [];
    for (const l of po.lines) {
      const bom = await this.prisma.mrpBom.findFirst({
        where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'SUBCONTRACT', productId: l.productId!, subcontractors: { some: { partnerId: po.vendorId } } },
        orderBy: { createdAt: 'desc' },
        include: { product: { select: { name: true, baseUom: { select: { conversionFactor: true } } } }, uom: { select: { symbol: true, conversionFactor: true } }, lines: { orderBy: { sequence: 'asc' } } },
      });
      if (!bom) continue;
      const lineUom = await this.prisma.uom.findUnique({ where: { id: l.uomId }, select: { conversionFactor: true, symbol: true } });
      const toBom = (qty: Prisma.Decimal, factor: Prisma.Decimal) => q4(qty.mul(factor).div(bom.uom.conversionFactor));
      const ordered = toBom(l.quantity, lineUom?.conversionFactor ?? bom.uom.conversionFactor);
      // Received is posted in base units of the product
      const received = toBom(posted.get(l.id) ?? ZERO, bom.product.baseUom.conversionFactor);
      const remaining = Prisma.Decimal.max(ZERO, ordered.sub(received));
      const comps = await this.scaledComponents(this.prisma, actor.tenantId, actor.companyId, bom, remaining.div(bom.quantity));
      const [onHand, products, uoms] = await Promise.all([
        this.heldAt(this.prisma, actor.companyId, locationId, comps.map((c) => c.componentId)),
        this.prisma.product.findMany({ where: { id: { in: comps.map((c) => c.componentId) } }, select: { id: true, name: true, baseUom: { select: { conversionFactor: true } } } }),
        this.prisma.uom.findMany({ where: { id: { in: comps.map((c) => c.uomId) } }, select: { id: true, symbol: true, conversionFactor: true } }),
      ]);
      out.push({
        lineId: l.id,
        productId: l.productId!,
        productName: bom.product.name,
        bomId: bom.id,
        bomCode: bom.code,
        uomSymbol: bom.uom.symbol,
        ordered: ordered.toFixed(4),
        received: received.toFixed(4),
        remaining: remaining.toFixed(4),
        components: comps.map((c) => {
          const p = products.find((x) => x.id === c.componentId)!;
          const u = uoms.find((x) => x.id === c.uomId)!;
          const held = q4((onHand.get(c.componentId) ?? ZERO).div(u.conversionFactor.div(p.baseUom.conversionFactor)));
          return { productId: c.componentId, productName: p.name, uomSymbol: u.symbol, needed: c.quantity.toFixed(4), atSubcontractor: held.toFixed(4), toSend: Prisma.Decimal.max(ZERO, c.quantity.sub(held)).toFixed(4) };
        }),
      });
    }
    return { purchaseOrderId: po.id, purchaseOrderNumber: po.documentNumber, vendorId: po.vendorId, vendorName: vendor?.name ?? '', lines: out };
  }

  /**
   * Send the components for `quantity` finished goods to the vendor's location (an internal transfer). With `onlyShortfall`
   * only what the vendor does not hold yet is sent; nothing is sent (and null returned) when it already holds enough.
   */
  private async send(actor: ModuleActor, req: { bomId: string; vendorId: string; quantity: Prisma.Decimal; sourceLocationId: string; onlyShortfall?: boolean; note?: string }): Promise<MrpResupplyResultDto | null> {
    const bom = await this.prisma.mrpBom.findFirst({
      where: { id: req.bomId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'SUBCONTRACT' },
      include: { lines: { orderBy: { sequence: 'asc' } }, subcontractors: true },
    });
    if (!bom) throw new NotFoundException('Subcontract bill of materials not found');
    if (!bom.subcontractors.some((s) => s.partnerId === req.vendorId)) throw new BadRequestException('That vendor is not a subcontractor of this bill of materials');
    const res = await this.prisma.$transaction(async (tx) => {
      const vendorLocation = await this.warehouses.ensureSubcontractLocation(tx, actor.tenantId, actor.companyId, req.vendorId);
      if (req.sourceLocationId === vendorLocation) throw new BadRequestException('Choose where the components come from; they cannot come from the subcontractor itself');
      let comps = await this.scaledComponents(tx, actor.tenantId, actor.companyId, bom, req.quantity.div(bom.quantity));
      if (req.onlyShortfall) {
        const [onHand, products, uoms] = await Promise.all([
          this.ledger.onHandAtLocation(tx, actor.companyId, vendorLocation, comps.map((c) => c.componentId)),
          tx.product.findMany({ where: { id: { in: comps.map((c) => c.componentId) } }, select: { id: true, baseUom: { select: { conversionFactor: true } } } }),
          tx.uom.findMany({ where: { id: { in: comps.map((c) => c.uomId) } }, select: { id: true, conversionFactor: true } }),
        ]);
        comps = comps
          .map((c) => {
            const perLine = uoms.find((u) => u.id === c.uomId)!.conversionFactor.div(products.find((p) => p.id === c.componentId)!.baseUom.conversionFactor);
            return { ...c, quantity: q4(Prisma.Decimal.max(ZERO, c.quantity.sub((onHand.get(c.componentId) ?? ZERO).div(perLine)))) };
          })
          .filter((c) => c.quantity.gt(0));
        if (comps.length === 0) return null;
      }
      const withLots = await this.withLots(tx, actor, req.sourceLocationId, comps);
      const moved = await this.stock.postTransfer(tx, actor, { fromLocationId: req.sourceLocationId, toLocationId: vendorLocation, notes: req.note ?? `Resupply subkontrak ${bom.code}`, lines: withLots.lines });
      const lots = await tx.lotSerial.findMany({ where: { id: { in: withLots.lines.map((l) => l.lotId).filter((v): v is string => Boolean(v)) } }, select: { id: true, lotNumber: true } });
      return {
        operationId: moved.operationId,
        documentNumber: moved.documentNumber,
        lines: withLots.lines.map((l) => ({
          productName: withLots.products.find((p) => p.id === l.productId)?.name ?? '',
          quantity: l.quantity.toFixed(4),
          uomSymbol: withLots.uoms.find((u) => u.id === l.uomId)?.symbol ?? '',
          lotNumber: lots.find((x) => x.id === l.lotId)?.lotNumber ?? null,
        })),
      };
    }, TX);
    if (res) await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'manufacturing.subcontract.resupplied', entity: 'MrpBom', entityId: bom.id, payload: { transfer: res.documentNumber, vendorId: req.vendorId, quantity: req.quantity.toString(), auto: Boolean(req.onlyShortfall) } });
    return res;
  }

  async resupply(actor: ModuleActor, dto: ResupplyDto): Promise<MrpResupplyResultDto> {
    const res = await this.send(actor, { bomId: dto.bomId, vendorId: dto.subcontractorId, quantity: new Prisma.Decimal(dto.quantity), sourceLocationId: dto.sourceLocationId });
    return res!;
  }
}
