import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MrpCostAnalysisRowDto, MrpLotGenealogyDto, MrpProductionDetailDto, MrpProductionListItemDto, PageResult } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { StockOperationsService } from '../inventory/stock-operations.service';
import { StockHoldService } from '../inventory/stock-hold.service';
import { ScrapService } from '../inventory/scrap.service';
import type { CreateScrapOrderDto } from '../inventory/dto/inventory.dto';
import { LotFefoService, lotAtKey } from '../inventory/lot-fefo.service';
import { StockLedgerRepository } from '../inventory/stock-ledger.repository';
import { toBaseQuantity } from '../inventory/inventory.constants';
import { TX, nextDocumentNumber } from '../../common/module-support';
import { explodeKits } from './bom-explosion';
import { ScrapDto, CancelProductionDto, CreateProductionDto, DoneProductionDto, QueryProductionsDto, UpdateProductionDto, VersionDto, WorkOrderActionDto } from './dto/manufacturing.dto';

const ZERO = new Prisma.Decimal(0);
const HOLD = 'MRP_PRODUCTION';
const CONCURRENCY = 'The order was changed by another user. Reload and try again.';
const q4 = (v: Prisma.Decimal) => v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

const detailInclude = {
  product: { select: { name: true, trackingMethod: true } },
  uom: { select: { symbol: true } },
  bom: { select: { code: true } },
  components: {
    orderBy: { sequence: 'asc' },
    include: { product: { select: { name: true, internalReference: true, trackingMethod: true, baseUom: { select: { conversionFactor: true } } } }, uom: { select: { symbol: true, conversionFactor: true } }, lots: true },
  },
  workOrders: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { name: true } }, times: { orderBy: { startedAt: 'asc' } } } },
  scraps: { orderBy: { createdAt: 'asc' } },
  byProducts: { orderBy: { sequence: 'asc' }, include: { product: { select: { name: true } }, uom: { select: { symbol: true } } } },
} satisfies Prisma.MrpProductionInclude;

type Row = Prisma.MrpProductionGetPayload<{ include: typeof detailInclude }>;

function toListItem(p: Row): MrpProductionListItemDto {
  return {
    id: p.id,
    number: p.number,
    productId: p.productId,
    productName: p.product.name,
    quantity: p.quantity.toFixed(4),
    producedQuantity: p.producedQuantity.toFixed(4),
    uomSymbol: p.uom.symbol,
    status: p.status,
    bomCode: p.bom.code,
    isSubcontract: p.subcontractorId !== null,
    origin: p.origin,
    scheduledDate: p.scheduledDate.toISOString(),
    totalCost: p.totalCost.toFixed(2),
  };
}

/** A scrap claim that is still pending after this long was left by a request that stopped */
const STALE_SCRAP_CLAIM_MS = 10 * 60 * 1000;

@Injectable()
export class ProductionsService {
  private readonly logger = new Logger(ProductionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockOperationsService,
    private readonly holds: StockHoldService,
    private readonly fefo: LotFefoService,
    private readonly ledger: StockLedgerRepository,
    private readonly scrap: ScrapService,
  ) {}

  async list(actor: ModuleActor, q: QueryProductionsDto): Promise<PageResult<MrpProductionListItemDto>> {
    const page = q.page ?? 1;
    const limit = Math.min(q.limit ?? 25, 100);
    const where: Prisma.MrpProductionWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: 'insensitive' } }, { product: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.mrpProduction.count({ where }),
      this.prisma.mrpProduction.findMany({ where, include: detailInclude, orderBy: [{ scheduledDate: 'desc' }, { number: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map(toListItem), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  /** On hand of each product at a location, in base units. */
  private async onHand(db: Prisma.TransactionClient | PrismaService, companyId: string, locationId: string, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const [inc, out] = await Promise.all([
      db.stockMovement.groupBy({ by: ['productId'], where: { companyId, productId: { in: productIds }, destinationLocationId: locationId }, _sum: { baseQuantity: true } }),
      db.stockMovement.groupBy({ by: ['productId'], where: { companyId, productId: { in: productIds }, sourceLocationId: locationId }, _sum: { baseQuantity: true } }),
    ]);
    const map = new Map<string, Prisma.Decimal>();
    for (const r of inc) map.set(r.productId, new Prisma.Decimal(r._sum.baseQuantity ?? 0));
    for (const r of out) map.set(r.productId, (map.get(r.productId) ?? ZERO).sub(r._sum.baseQuantity ?? 0));
    return map;
  }

  async get(actor: ModuleActor, id: string): Promise<MrpProductionDetailDto> {
    const p = await this.prisma.mrpProduction.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: detailInclude });
    if (!p) throw new NotFoundException('Manufacturing order not found');
    const [backorders, parent] = await Promise.all([
      this.prisma.mrpProduction.findMany({ where: { backorderOfId: p.id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, number: true }, orderBy: { createdAt: 'asc' } }),
      p.backorderOfId ? this.prisma.mrpProduction.findFirst({ where: { id: p.backorderOfId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { number: true } }) : Promise.resolve(null),
    ]);
    const heldLots = await this.prisma.stockHold.findMany({ where: { companyId: actor.companyId, sourceType: HOLD, sourceId: p.id, lotId: { not: null } }, orderBy: { createdAt: 'asc' } });
    const lotIds = Array.from(new Set([...p.components.flatMap((c) => c.lots.map((l) => l.lotId)), ...heldLots.map((h) => h.lotId!)]));
    const compIds = p.components.map((c) => c.productId);
    const [locations, ops, onHand, otherHeld, lotRows] = await Promise.all([
      this.prisma.stockLocation.findMany({ where: { id: { in: [p.componentLocationId, p.finishedLocationId] } }, select: { id: true, code: true } }),
      this.prisma.stockOperation.findMany({ where: { id: { in: [p.consumeOperationId, p.produceOperationId].filter((v): v is string => Boolean(v)) } }, select: { id: true, documentNumber: true } }),
      this.onHand(this.prisma, actor.companyId, p.componentLocationId, compIds),
      // What other documents hold or reserved does not count as available to this order
      this.ledger.reservedAtLocation(this.prisma, actor.companyId, p.componentLocationId, compIds, undefined, { type: HOLD, id: p.id }),
      lotIds.length ? this.prisma.lotSerial.findMany({ where: { id: { in: lotIds } }, select: { id: true, lotNumber: true, expirationDate: true } }) : Promise.resolve([] as Array<{ id: string; lotNumber: string; expirationDate: Date | null }>),
    ]);
    const userIds = Array.from(new Set(p.workOrders.flatMap((w) => w.times.map((t) => t.userId))));
    const scrapIds = p.scraps.map((x) => x.scrapOrderId);
    const [users, scrapProducts, scrapOrders, scrapLots] = await Promise.all([
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : Promise.resolve([] as Array<{ id: string; fullName: string }>),
      p.scraps.length ? this.prisma.product.findMany({ where: { id: { in: p.scraps.map((x) => x.productId) } }, select: { id: true, name: true } }) : Promise.resolve([] as Array<{ id: string; name: string }>),
      scrapIds.length ? this.prisma.scrapOrder.findMany({ where: { id: { in: scrapIds } }, select: { id: true, scrapNumber: true } }) : Promise.resolve([] as Array<{ id: string; scrapNumber: string }>),
      p.scraps.some((x) => x.lotId) ? this.prisma.lotSerial.findMany({ where: { id: { in: p.scraps.map((x) => x.lotId).filter((v): v is string => Boolean(v)) } }, select: { id: true, lotNumber: true } }) : Promise.resolve([] as Array<{ id: string; lotNumber: string }>),
    ]);
    const subcontractor = p.subcontractorId ? await this.prisma.contact.findUnique({ where: { id: p.subcontractorId }, select: { name: true } }) : null;
    const uomSymbols = p.scraps.length ? await this.prisma.uom.findMany({ where: { id: { in: p.scraps.map((x) => x.uomId) } }, select: { id: true, symbol: true } }) : [];
    const code = (lid: string) => locations.find((l) => l.id === lid)?.code ?? '';
    const opNumber = (oid: string | null) => ops.find((o) => o.id === oid)?.documentNumber ?? null;
    const components = p.components.map((c) => {
      // On hand is in base units; show it in the unit of the line
      const perLine = c.uom.conversionFactor.div(c.product.baseUom.conversionFactor);
      const free = Prisma.Decimal.max(ZERO, (onHand.get(c.productId) ?? ZERO).sub(otherHeld.get(c.productId) ?? ZERO));
      return { c, available: q4(free.div(perLine)) };
    });
    return {
      ...toListItem(p),
      bomId: p.bomId,
      uomId: p.uomId,
      componentLocationId: p.componentLocationId,
      componentLocationCode: code(p.componentLocationId),
      finishedLocationId: p.finishedLocationId,
      finishedLocationCode: code(p.finishedLocationId),
      notes: p.notes,
      cancelReason: p.cancelReason,
      startedAt: p.startedAt?.toISOString() ?? null,
      finishedAt: p.finishedAt?.toISOString() ?? null,
      version: p.version,
      materialCost: p.materialCost.toFixed(2),
      laborCost: p.laborCost.toFixed(2),
      unitCost: p.unitCost.toFixed(4),
      consumeOperationId: p.consumeOperationId,
      consumeOperationNumber: opNumber(p.consumeOperationId),
      produceOperationId: p.produceOperationId,
      produceOperationNumber: opNumber(p.produceOperationId),
      components: components.map(({ c, available }) => ({
        id: c.id,
        productId: c.productId,
        productName: c.product.name,
        productSku: c.product.internalReference,
        uomId: c.uomId,
        uomSymbol: c.uom.symbol,
        plannedQuantity: c.plannedQuantity.toFixed(4),
        consumedQuantity: c.consumedQuantity.toFixed(4),
        availableQuantity: available.toFixed(4),
        reservedQuantity: c.reservedQuantity.toFixed(4),
        tracking: c.product.trackingMethod,
        reservedLots: heldLots.filter((h) => h.productId === c.productId).map((h) => ({ lotId: h.lotId!, lotNumber: lotRows.find((r) => r.id === h.lotId)?.lotNumber ?? '', quantity: q4(h.baseQuantity.div(c.uom.conversionFactor.div(c.product.baseUom.conversionFactor))).toFixed(4), expirationDate: lotRows.find((r) => r.id === h.lotId)?.expirationDate?.toISOString() ?? null })),
        lots: c.lots.map((l) => ({ lotId: l.lotId, lotNumber: lotRows.find((r) => r.id === l.lotId)?.lotNumber ?? '', quantity: l.quantity.toFixed(4), expirationDate: lotRows.find((r) => r.id === l.lotId)?.expirationDate?.toISOString() ?? null })),
        unitCost: c.unitCost.toFixed(4),
        totalCost: c.totalCost.toFixed(2),
      })),
      workOrders: p.workOrders.map((w) => ({ id: w.id, name: w.name, workCenterId: w.workCenterId, workCenterName: w.workCenter.name, plannedMinutes: w.plannedMinutes.toFixed(2), actualMinutes: w.actualMinutes.toFixed(2), costPerHour: w.costPerHour.toFixed(2), status: w.status, startedAt: w.startedAt?.toISOString() ?? null, finishedAt: w.finishedAt?.toISOString() ?? null, times: w.times.map((t) => ({ id: t.id, userId: t.userId, userName: users.find((u) => u.id === t.userId)?.fullName ?? 'Unknown', startedAt: t.startedAt.toISOString(), finishedAt: t.finishedAt?.toISOString() ?? null, minutes: t.minutes.toFixed(2) })) })),
      scraps: p.scraps.filter((x) => !x.scrapOrderId.startsWith('pending:')).map((x) => ({ id: x.id, productId: x.productId, productName: scrapProducts.find((r) => r.id === x.productId)?.name ?? '', quantity: x.quantity.toFixed(4), uomSymbol: uomSymbols.find((u) => u.id === x.uomId)?.symbol ?? '', lotNumber: scrapLots.find((l) => l.id === x.lotId)?.lotNumber ?? null, reason: x.reason, scrapNumber: scrapOrders.find((o) => o.id === x.scrapOrderId)?.scrapNumber ?? '', totalCost: x.totalCost.toFixed(2), createdAt: x.createdAt.toISOString() })),
      bomRevision: p.bomRevision,
      subcontractorName: subcontractor?.name ?? null,
      serviceCost: p.serviceCost.toFixed(2),
      byProducts: p.byProducts.map((b) => ({ id: b.id, productId: b.productId, productName: b.product.name, uomSymbol: b.uom.symbol, plannedQuantity: b.plannedQuantity.toFixed(4), producedQuantity: b.producedQuantity.toFixed(4), costShare: b.costShare.toFixed(2), unitCost: b.unitCost.toFixed(4), totalCost: b.totalCost.toFixed(2) })),
      backorderOfId: p.backorderOfId,
      backorderOfNumber: parent?.number ?? null,
      backorders,
      tracking: p.product.trackingMethod,
      finishedLotNumber: p.finishedLotNumber,
      componentsAvailable: p.status === 'DONE' || components.every(({ c, available }) => available.gte(c.plannedQuantity)),
    };
  }

  /** The recipe for the product: the chosen BoM, else the newest active one. */
  private async resolveBom(tx: Prisma.TransactionClient, actor: ModuleActor, productId: string, bomId?: string | null) {
    const bom = await tx.mrpBom.findFirst({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'NORMAL', productId, ...(bomId ? { id: bomId } : {}) },
      orderBy: { createdAt: 'desc' },
      include: { lines: { orderBy: { sequence: 'asc' } }, byProducts: { orderBy: { sequence: 'asc' } }, operations: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { costPerHour: true, isActive: true } } } } },
    });
    if (!bom) throw new BadRequestException(bomId ? 'The bill of materials was not found, is archived, or belongs to another product' : 'This product has no active bill of materials');
    return bom;
  }

  private async checkLocations(tx: Prisma.TransactionClient, actor: ModuleActor, dto: CreateProductionDto) {
    const locs = await tx.stockLocation.findMany({ where: { id: { in: [dto.componentLocationId, dto.finishedLocationId] }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'INTERNAL' }, select: { id: true } });
    if (new Set(locs.map((l) => l.id)).size !== new Set([dto.componentLocationId, dto.finishedLocationId]).size) throw new BadRequestException('The component and finished goods locations must be active internal locations of this company');
  }

  /** Components and work orders are copies of the recipe scaled to the order quantity, so a later BoM edit does not change an open order. */
  private async plan(tx: Prisma.TransactionClient, actor: ModuleActor, productionId: string, bom: Awaited<ReturnType<ProductionsService['resolveBom']>>, quantity: Prisma.Decimal) {
    const factor = quantity.div(bom.quantity);
    await tx.mrpProductionComponent.deleteMany({ where: { productionId } });
    await tx.mrpWorkOrder.deleteMany({ where: { productionId } });
    await tx.mrpProductionByProduct.deleteMany({ where: { productionId } });
    if (bom.byProducts.length) await tx.mrpProductionByProduct.createMany({ data: bom.byProducts.map((b, i) => ({ productionId, sequence: i + 1, productId: b.productId, uomId: b.uomId, plannedQuantity: q4(b.quantity.mul(factor)), costShare: b.costShare })) });
    // A component that is a kit is replaced by the components of the kit
    const lines = await explodeKits(tx, actor.tenantId, actor.companyId, bom.lines.map((l) => ({ componentId: l.componentId, quantity: l.quantity, uomId: l.uomId })));
    await tx.mrpProductionComponent.createMany({ data: lines.map((l, i) => ({ productionId, sequence: i + 1, productId: l.componentId, uomId: l.uomId, plannedQuantity: q4(l.quantity.mul(factor)) })) });
    if (bom.operations.length) {
      await tx.mrpWorkOrder.createMany({
        data: bom.operations.map((o, i) => ({ productionId, sequence: i + 1, name: o.name, workCenterId: o.workCenterId, plannedMinutes: o.minutes.mul(factor).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), costPerHour: o.workCenter.costPerHour })),
      });
    }
  }

  async create(actor: ModuleActor, dto: CreateProductionDto, source?: { label: string; key: string }): Promise<MrpProductionDetailDto> {
    const id = await this.prisma.$transaction(async (tx) => {
      const bom = await this.resolveBom(tx, actor, dto.productId, dto.bomId);
      await this.checkLocations(tx, actor, dto);
      const number = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'MRP_PRODUCTION', 'MO');
      const p = await tx.mrpProduction.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          number,
          productId: dto.productId,
          bomId: bom.id,
          quantity: dto.quantity,
          uomId: bom.uomId,
          componentLocationId: dto.componentLocationId,
          finishedLocationId: dto.finishedLocationId,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : new Date(),
          notes: dto.notes?.trim() || null,
          bomRevision: bom.revision,
          origin: source?.label ?? null,
          originKey: source?.key ?? null,
          createdById: actor.userId,
        },
      });
      await this.plan(tx, actor, p.id, bom, new Prisma.Decimal(dto.quantity));
      return p.id;
    }, TX);
    await this.log(actor, 'manufacturing.order.created', id, { productId: dto.productId, quantity: dto.quantity });
    return this.get(actor, id);
  }

  async update(actor: ModuleActor, id: string, dto: UpdateProductionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'DRAFT') throw new BadRequestException('Only a draft order can be changed');
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      const bom = await this.resolveBom(tx, actor, dto.productId, dto.bomId ?? (dto.productId === p.productId ? p.bomId : null));
      await this.checkLocations(tx, actor, dto);
      await tx.mrpProduction.update({
        where: { id },
        data: { productId: dto.productId, bomId: bom.id, quantity: dto.quantity, uomId: bom.uomId, componentLocationId: dto.componentLocationId, finishedLocationId: dto.finishedLocationId, scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : p.scheduledDate, notes: dto.notes?.trim() || null, version: { increment: 1 } },
      });
      await this.plan(tx, actor, id, bom, new Prisma.Decimal(dto.quantity));
      await tx.mrpProduction.update({ where: { id }, data: { bomRevision: bom.revision } });
    }, TX);
    return this.get(actor, id);
  }

  /** Hold what is available of the components at the component location (never more than planned). */
  private async reserveFor(tx: Prisma.TransactionClient, actor: ModuleActor, p: { id: string; componentLocationId: string }) {
    const comps = await tx.mrpProductionComponent.findMany({ where: { productionId: p.id } });
    const held = await this.holds.reserve(tx, actor, { sourceType: HOLD, sourceId: p.id, locationId: p.componentLocationId, wants: comps.map((c) => ({ productId: c.productId, uomId: c.uomId, quantity: c.plannedQuantity })) });
    for (const c of comps) await tx.mrpProductionComponent.update({ where: { id: c.id }, data: { reservedQuantity: Prisma.Decimal.min(held.get(c.productId) ?? ZERO, c.plannedQuantity) } });
  }

  private async releaseFor(tx: Prisma.TransactionClient, actor: ModuleActor, productionId: string) {
    await this.holds.release(tx, actor, HOLD, productionId);
    await tx.mrpProductionComponent.updateMany({ where: { productionId }, data: { reservedQuantity: 0 } });
  }

  /** Confirming holds the components that are on hand now, so no other document can take them (Odoo reservation). */
  async confirm(actor: ModuleActor, id: string, dto: VersionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'DRAFT') throw new BadRequestException(`The order is ${p.status}; it cannot move to CONFIRMED`);
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      await tx.mrpProduction.update({ where: { id }, data: { status: 'CONFIRMED', version: { increment: 1 } } });
      await this.reserveFor(tx, actor, p);
    }, TX);
    await this.log(actor, 'manufacturing.order.confirmed', id, {});
    return this.get(actor, id);
  }

  /** "Check availability": tries again to hold what was short when the order was confirmed. */
  async reserve(actor: ModuleActor, id: string): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'CONFIRMED' && p.status !== 'IN_PROGRESS') throw new BadRequestException('Components can only be held for a confirmed or in-progress order');
      await this.reserveFor(tx, actor, p);
    }, TX);
    return this.get(actor, id);
  }

  async start(actor: ModuleActor, id: string, dto: VersionDto): Promise<MrpProductionDetailDto> {
    await this.transition(actor, id, dto.version, ['CONFIRMED'], 'IN_PROGRESS', { startedAt: new Date() });
    return this.get(actor, id);
  }

  private async transition(actor: ModuleActor, id: string, version: number, from: Array<Row['status']>, to: Row['status'], data: Prisma.MrpProductionUpdateInput) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (!from.includes(p.status)) throw new BadRequestException(`The order is ${p.status}; it cannot move to ${to}`);
      if (p.version !== version) throw new ConflictException(CONCURRENCY);
      await tx.mrpProduction.update({ where: { id }, data: { ...data, status: to, version: { increment: 1 } } });
    }, TX);
  }

  async workOrder(actor: ModuleActor, id: string, workOrderId: string, action: 'start' | 'finish', dto: WorkOrderActionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'CONFIRMED' && p.status !== 'IN_PROGRESS') throw new BadRequestException('Work orders can only be worked on while the order is confirmed or in progress');
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      const wo = await tx.mrpWorkOrder.findFirst({ where: { id: workOrderId, productionId: id } });
      if (!wo) throw new NotFoundException('Work order not found');
      const now = new Date();
      if (action === 'start') {
        if (wo.status !== 'PENDING') throw new BadRequestException('The work order was already started');
        await tx.mrpWorkOrder.update({ where: { id: wo.id }, data: { status: 'IN_PROGRESS', startedAt: now } });
      } else {
        if (wo.status === 'DONE') throw new BadRequestException('The work order is already finished');
        // Anyone still clocked in is clocked out now; minutes given by hand win, then the workers' time, then the time since start
        const open = await tx.mrpWorkOrderTime.findMany({ where: { workOrderId: wo.id, finishedAt: null } });
        for (const t of open) await tx.mrpWorkOrderTime.update({ where: { id: t.id }, data: { finishedAt: now, minutes: new Prisma.Decimal((now.getTime() - t.startedAt.getTime()) / 60000).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
        const logged = (await tx.mrpWorkOrderTime.aggregate({ where: { workOrderId: wo.id }, _sum: { minutes: true } }))._sum.minutes ?? ZERO;
        const elapsed = wo.startedAt ? new Prisma.Decimal((now.getTime() - wo.startedAt.getTime()) / 60000) : ZERO;
        const minutes = new Prisma.Decimal(dto.actualMinutes ?? (new Prisma.Decimal(logged).gt(0) ? logged : elapsed)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        await tx.mrpWorkOrder.update({ where: { id: wo.id }, data: { status: 'DONE', actualMinutes: minutes, startedAt: wo.startedAt ?? now, finishedAt: now } });
      }
      await tx.mrpProduction.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: p.startedAt ?? now, version: { increment: 1 } } });
    }, TX);
    return this.get(actor, id);
  }

  /** A worker clocks in or out of a work order. No version is needed: several workers use the same order at once. */
  async clock(actor: ModuleActor, id: string, workOrderId: string, action: 'in' | 'out'): Promise<MrpProductionDetailDto> {
    if (!actor.userId) throw new BadRequestException('A signed-in user is needed to clock in');
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'CONFIRMED' && p.status !== 'IN_PROGRESS') throw new BadRequestException('Work orders can only be worked on while the order is confirmed or in progress');
      const wo = await tx.mrpWorkOrder.findFirst({ where: { id: workOrderId, productionId: id } });
      if (!wo) throw new NotFoundException('Work order not found');
      if (wo.status === 'DONE') throw new BadRequestException('The work order is already finished');
      const now = new Date();
      const mine = await tx.mrpWorkOrderTime.findFirst({ where: { workOrderId, userId: actor.userId!, finishedAt: null } });
      if (action === 'in') {
        if (mine) throw new BadRequestException('You are already clocked in on this work order');
        await tx.mrpWorkOrderTime.create({ data: { workOrderId, userId: actor.userId!, startedAt: now } });
        if (wo.status === 'PENDING') await tx.mrpWorkOrder.update({ where: { id: wo.id }, data: { status: 'IN_PROGRESS', startedAt: now } });
        if (p.status === 'CONFIRMED') await tx.mrpProduction.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: p.startedAt ?? now } });
      } else {
        if (!mine) throw new BadRequestException('You are not clocked in on this work order');
        await tx.mrpWorkOrderTime.update({ where: { id: mine.id }, data: { finishedAt: now, minutes: new Prisma.Decimal((now.getTime() - mine.startedAt.getTime()) / 60000).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
        const total = (await tx.mrpWorkOrderTime.aggregate({ where: { workOrderId, finishedAt: { not: null } }, _sum: { minutes: true } }))._sum.minutes ?? ZERO;
        await tx.mrpWorkOrder.update({ where: { id: wo.id }, data: { actualMinutes: total } });
      }
    }, TX);
    return this.get(actor, id);
  }

  /**
   * Scrap a component during the order (spoiled, dropped). Inventory's scrap posts the loss; it is not part of the
   * finished goods' cost. The order's hold is lifted while the scrap is validated, then taken again.
   */
  async scrapMaterial(actor: ModuleActor, id: string, dto: ScrapDto): Promise<MrpProductionDetailDto> {
    const p = await this.prisma.mrpProduction.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: { components: true } });
    if (!p) throw new NotFoundException('Manufacturing order not found');
    if (p.status !== 'CONFIRMED' && p.status !== 'IN_PROGRESS') throw new BadRequestException('Material can only be scrapped while the order is confirmed or in progress');
    const comp = p.components.find((c) => c.productId === dto.productId);
    if (!comp) throw new BadRequestException('Only a component of this order can be scrapped here');
    // Scrap during an order covers spoiled material, not stock the order never needed: all scrap of a component on one order together
    // stays within what the order plans to use of it. A larger write-off is an inventory scrap (inventory.adjustments.manage).
    // The room is claimed first: under a lock per order (held for these few statements only, on one connection) the scrap of the
    // component so far, claims included, is read and a claim row for this request is written. Parallel requests then see each other's
    // claims instead of all reading the same unused room; the write-off follows, and a failed one gives its claim back.
    const claim = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`mo-scrap:${id}`}))`;
      await this.settleStaleScrapClaims(tx, actor, id, p.number);
      const scrapped = await tx.mrpProductionScrap.aggregate({ where: { productionId: id, productId: dto.productId }, _sum: { quantity: true } });
      const room = comp.plannedQuantity.sub(scrapped._sum.quantity ?? ZERO);
      if (new Prisma.Decimal(dto.quantity).gt(room)) {
        throw new BadRequestException(`At most ${room.gt(0) ? room.toString() : '0'} more of this component can be scrapped on this order (it plans to use ${comp.plannedQuantity.toString()}). A larger write-off is a stock scrap in Inventory.`);
      }
      return tx.mrpProductionScrap.create({ data: { productionId: id, productId: dto.productId, quantity: dto.quantity, uomId: comp.uomId, lotId: dto.lotId ?? null, reason: dto.reason?.trim() || null, scrapOrderId: `pending:${randomUUID()}`, totalCost: ZERO, createdById: actor.userId }, select: { id: true } });
    }, TX);
    let written = false;
    try {
      await this.prisma.$transaction((tx) => this.releaseFor(tx, actor, id), TX);
      try {
        const done = await this.scrap.create(actor, { productId: dto.productId, lotId: dto.lotId ?? null, sourceLocationId: p.componentLocationId, quantity: dto.quantity, uomId: comp.uomId, reason: dto.reason?.trim() || null, origin: p.number, autoValidate: true } as CreateScrapOrderDto);
        // The stock IS written off from here on: the claim must not be given back whatever happens next (the room stays used). A failed
        // link is retried; if it still fails the claim stays pending and is matched to this write-off later (settleStaleScrapClaims).
        written = true;
        await this.linkScrapClaim(claim.id, done);
      } finally {
        // The order may have been cancelled or finished while the write-off ran: its status is read again under the order lock, and the
        // components are held only for an order that is still running (holds of a finished order would never be released)
        await this.prisma.$transaction(async (tx) => {
          const current = await this.lock(tx, actor, id);
          if (current.status === 'CONFIRMED' || current.status === 'IN_PROGRESS') await this.reserveFor(tx, actor, current);
        }, TX);
      }
    } catch (err) {
      // nothing was written off: the room that was claimed is free again (after a write-off the claim stays: the stock is gone)
      if (!written) await this.prisma.mrpProductionScrap.deleteMany({ where: { id: claim.id, scrapOrderId: { startsWith: 'pending:' } } });
      throw err;
    }
    await this.log(actor, 'manufacturing.order.scrapped', id, { productId: dto.productId, quantity: dto.quantity });
    return this.get(actor, id);
  }

  /** Attach the validated write-off to the claim made for it; three tries, then the claim is matched later by settleStaleScrapClaims. */
  private async linkScrapClaim(claimId: string, done: { id: string; lotId?: string | null; totalCost?: unknown }): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.prisma.mrpProductionScrap.update({ where: { id: claimId }, data: { lotId: done.lotId ?? null, scrapOrderId: done.id, totalCost: new Prisma.Decimal((done.totalCost as Prisma.Decimal.Value) ?? 0) } });
        return;
      } catch (err) {
        if (attempt === 3) {
          // not rethrown: the write-off is real, the request succeeded; the claim keeps the room used until it is matched
          this.logger.error(`Scrap claim ${claimId} could not be linked to write-off ${done.id}: ${(err as Error).message}`);
          return;
        }
      }
    }
  }

  /**
   * A claim that stays "pending" (the process stopped between the claim and the end of the write-off) is settled the next time the
   * order scraps: when a validated write-off exists for what the claim was made for, the claim is linked to it, otherwise nothing was
   * written off and the claim is dropped (it would hold scrap room for good). Runs under the per-order scrap lock.
   */
  private async settleStaleScrapClaims(tx: Prisma.TransactionClient, actor: ModuleActor, productionId: string, number: string): Promise<void> {
    const stale = await tx.mrpProductionScrap.findMany({ where: { productionId, scrapOrderId: { startsWith: 'pending:' }, createdAt: { lt: new Date(Date.now() - STALE_SCRAP_CLAIM_MS) } } });
    for (const claim of stale) {
      const candidates = await tx.scrapOrder.findMany({
        where: { tenantId: actor.tenantId, companyId: actor.companyId, origin: number, productId: claim.productId, quantity: claim.quantity, status: 'VALIDATED', createdAt: { gte: claim.createdAt } },
        select: { id: true, lotId: true, totalCost: true },
        orderBy: { createdAt: 'asc' },
      });
      const linked = new Set((await tx.mrpProductionScrap.findMany({ where: { scrapOrderId: { in: candidates.map((c) => c.id) } }, select: { scrapOrderId: true } })).map((x) => x.scrapOrderId));
      const match = candidates.find((c) => !linked.has(c.id));
      if (match) await tx.mrpProductionScrap.update({ where: { id: claim.id }, data: { scrapOrderId: match.id, lotId: match.lotId, totalCost: match.totalCost } });
      else await tx.mrpProductionScrap.delete({ where: { id: claim.id } });
    }
  }

  /**
   * Produce: components are consumed from the component location and the finished goods enter stock at
   * components + work-order cost, all in one transaction with the stock and ledger postings.
   */
  async done(actor: ModuleActor, id: string, dto: DoneProductionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status !== 'CONFIRMED' && p.status !== 'IN_PROGRESS') throw new BadRequestException('Only a confirmed or in-progress order can be marked done');
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      const [components, workOrders, byProducts] = await Promise.all([
        tx.mrpProductionComponent.findMany({ where: { productionId: id }, orderBy: { sequence: 'asc' } }),
        tx.mrpWorkOrder.findMany({ where: { productionId: id }, orderBy: { sequence: 'asc' } }),
        tx.mrpProductionByProduct.findMany({ where: { productionId: id }, orderBy: { sequence: 'asc' } }),
      ]);
      if (workOrders.some((w) => w.status !== 'DONE')) throw new BadRequestException('Finish every work order before marking the order done');
      const produced = new Prisma.Decimal(dto.producedQuantity ?? p.quantity);
      const scale = produced.div(p.quantity);
      const explicit = new Map((dto.components ?? []).map((c) => [c.id, new Prisma.Decimal(c.consumedQuantity)]));
      for (const id2 of explicit.keys()) if (!components.some((c) => c.id === id2)) throw new BadRequestException('Component not found on this order');
      const consumed = components.map((c) => ({ c, qty: q4(explicit.get(c.id) ?? c.plannedQuantity.mul(scale)) })).filter((x) => x.qty.gt(0));
      if (consumed.length === 0) throw new BadRequestException('Nothing is consumed; enter the quantities used');

      // Lots: tracked components take the lots given, else the earliest-expiring ones that have not expired (FEFO)
      const [compProducts, compUoms, fg] = await Promise.all([
        tx.product.findMany({ where: { id: { in: consumed.map((x) => x.c.productId) } }, select: { id: true, name: true, trackingMethod: true, baseUom: { select: { conversionFactor: true } } } }),
        tx.uom.findMany({ where: { id: { in: consumed.map((x) => x.c.uomId) } }, select: { id: true, conversionFactor: true } }),
        tx.product.findUniqueOrThrow({ where: { id: p.productId }, select: { trackingMethod: true } }),
      ]);
      const givenLots = new Map((dto.lots ?? []).map((x) => [x.componentId, x.lots]));
      for (const cid of givenLots.keys()) if (!components.some((c) => c.id === cid)) throw new BadRequestException('Component not found on this order');
      const requestLines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }> = [];
      const lineOwner: string[] = [];
      for (const { c, qty } of consumed) {
        const prod = compProducts.find((x) => x.id === c.productId)!;
        if (prod.trackingMethod === 'NONE') {
          if (givenLots.has(c.id)) throw new BadRequestException(`"${prod.name}" is not tracked by lot or serial`);
          requestLines.push({ productId: c.productId, uomId: c.uomId, quantity: qty });
          lineOwner.push(c.id);
          continue;
        }
        const chosen = givenLots.get(c.id);
        if (chosen?.length) {
          const sum = chosen.reduce((a, l) => a.add(l.quantity), ZERO);
          if (!sum.eq(qty)) throw new BadRequestException(`The lots of "${prod.name}" add up to ${sum.toString()}, not the ${qty.toString()} consumed`);
          for (const l of chosen) {
            requestLines.push({ productId: c.productId, uomId: c.uomId, quantity: new Prisma.Decimal(l.quantity), lotId: l.lotId });
            lineOwner.push(c.id);
          }
          continue;
        }
        const perLine = compUoms.find((u) => u.id === c.uomId)!.conversionFactor.div(prod.baseUom.conversionFactor);
        // The lots held for this order at confirmation come first; what they do not cover is taken from the earliest-expiring free lots
        const heldRows = await tx.stockHold.findMany({ where: { companyId: actor.companyId, sourceType: HOLD, sourceId: id, productId: c.productId, lotId: { not: null } }, orderBy: { createdAt: 'asc' } });
        let needBase = qty.mul(perLine);
        const parts: Array<{ lotId: string; base: Prisma.Decimal }> = [];
        const taken = new Map<string, Prisma.Decimal>();
        for (const h of heldRows) {
          if (needBase.lte(0)) break;
          const use = Prisma.Decimal.min(needBase, h.baseQuantity);
          parts.push({ lotId: h.lotId!, base: use });
          taken.set(lotAtKey(h.lotId!, p.componentLocationId), (taken.get(lotAtKey(h.lotId!, p.componentLocationId)) ?? ZERO).add(use));
          needBase = needBase.sub(use);
        }
        if (needBase.gt(0)) {
          const picked = await this.fefo.autoPick(tx, actor, c.productId, p.componentLocationId, needBase, prod.trackingMethod === 'SERIAL', { excludeHold: { type: HOLD, id }, taken });
          if (picked.shortage.gt(0)) throw new BadRequestException(`Not enough stock of "${prod.name}" in lots that have not expired or are not held for another order${picked.skippedExpired ? ` (${picked.skippedExpired} expired lot(s) are skipped)` : ''}`);
          for (const pk of picked.picks) parts.push({ lotId: pk.lotId, base: pk.base });
        }
        let left = qty;
        for (const [i, part] of parts.entries()) {
          const q = i === parts.length - 1 ? left : q4(part.base.div(perLine));
          left = left.sub(q);
          requestLines.push({ productId: c.productId, uomId: c.uomId, quantity: q, lotId: part.lotId });
          lineOwner.push(c.id);
        }
      }

      // Finished goods: one lot (or one serial per unit) when the product is tracked
      const lotNumber = (dto.finishedLotNumber?.trim() || p.number.replace(/[^A-Za-z0-9]+/g, '-')).slice(0, 80);
      const lotsFor = (tracking: 'NONE' | 'LOT' | 'SERIAL', qty: Prisma.Decimal, prefix: string) => {
        if (tracking === 'NONE') return undefined;
        if (tracking === 'LOT') return [{ lotNumber: prefix, quantity: qty }];
        if (!qty.mod(1).isZero() || qty.gt(1000)) throw new BadRequestException('Serial-numbered goods are produced in whole units (at most 1000 per order)');
        return Array.from({ length: qty.toNumber() }, (_, i) => ({ lotNumber: `${prefix}-${String(i + 1).padStart(3, '0')}`, quantity: new Prisma.Decimal(1) }));
      };
      const byTracking = await tx.product.findMany({ where: { id: { in: byProducts.map((b) => b.productId) } }, select: { id: true, trackingMethod: true } });

      // Time that was worked is what it is. Without any, the plan is charged for the quantity actually made: the plan covers
      // the whole order, and what is left over is planned again on the backorder (charging all of it here billed it twice)
      const labor = workOrders.reduce((a, w) => a.add((w.actualMinutes.gt(0) ? w.actualMinutes : w.plannedMinutes.mul(scale)).div(60).mul(w.costPerHour)), ZERO);
      const res = await this.stock.postProduction(tx, { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId }, {
        componentLocationId: p.componentLocationId,
        finishedLocationId: p.finishedLocationId,
        reference: p.number,
        consume: requestLines,
        produce: { productId: p.productId, uomId: p.uomId, quantity: produced, lots: lotsFor(fg.trackingMethod, produced, lotNumber) },
        byProducts: byProducts.map((b, i) => ({ b, i, qty: q4(b.plannedQuantity.mul(scale)) })).filter((x) => x.qty.gt(0)).map(({ b, i, qty }) => ({ productId: b.productId, uomId: b.uomId, quantity: qty, costShare: b.costShare, lots: lotsFor(byTracking.find((t) => t.id === b.productId)?.trackingMethod ?? 'NONE', qty, `${lotNumber}${byTracking.find((t) => t.id === b.productId)?.trackingMethod === 'SERIAL' ? `-B${i + 1}` : ''}`) })),
        holdSource: { type: HOLD, id },
        laborCost: labor,
      });
      // Costs come back per request line; a component consumed from several lots has several lines
      const costOf = new Map<string, Prisma.Decimal>();
      res.components.forEach((cost, i) => costOf.set(lineOwner[i]!, (costOf.get(lineOwner[i]!) ?? ZERO).add(cost.totalValue)));
      for (const { c, qty } of consumed) {
        const total = costOf.get(c.id) ?? ZERO;
        await tx.mrpProductionComponent.update({ where: { id: c.id }, data: { consumedQuantity: qty, totalCost: total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), unitCost: q4(total.div(qty)) } });
      }
      const lotLines = requestLines.map((l, i) => ({ l, owner: lineOwner[i]! })).filter((x) => x.l.lotId);
      if (lotLines.length) await tx.mrpProductionComponentLot.createMany({ data: lotLines.map(({ l, owner }) => ({ componentId: owner, lotId: l.lotId!, quantity: l.quantity })) });
      const madeBy = byProducts.map((b) => ({ b, qty: q4(b.plannedQuantity.mul(scale)) })).filter((x) => x.qty.gt(0));
      for (const [i, { b, qty }] of madeBy.entries()) {
        const cost = res.byProducts[i]!;
        await tx.mrpProductionByProduct.update({ where: { id: b.id }, data: { producedQuantity: qty, totalCost: cost.totalValue, unitCost: cost.unitCost } });
      }
      // Components that were skipped record zero consumption
      await tx.mrpProductionComponent.updateMany({ where: { productionId: id, id: { notIn: consumed.map((x) => x.c.id) } }, data: { consumedQuantity: 0 } });
      await tx.mrpProduction.update({
        where: { id },
        data: {
          status: 'DONE',
          producedQuantity: produced,
          materialCost: res.materialCost,
          laborCost: labor.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
          // The whole run; unitCost is the finished product's own, after the by-products took their share
          totalCost: res.materialCost.add(labor.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)),
          unitCost: res.unitCost,
          consumeOperationId: res.consumeOperationId,
          produceOperationId: res.produceOperationId,
          laborEntryId: res.laborEntryId,
          finishedLotNumber: fg.trackingMethod !== 'NONE' || byTracking.some((t) => t.trackingMethod !== 'NONE') ? lotNumber : null,
          finishedAt: new Date(),
          startedAt: p.startedAt ?? new Date(),
          version: { increment: 1 },
        },
      });
      await this.releaseFor(tx, actor, id);
      // Backorder: what was not produced stays open as a new confirmed order of the same recipe
      if (dto.createBackorder && produced.lt(p.quantity)) {
        const bom = await tx.mrpBom.findUniqueOrThrow({
          where: { id: p.bomId },
          include: { lines: { orderBy: { sequence: 'asc' } }, byProducts: { orderBy: { sequence: 'asc' } }, operations: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { costPerHour: true, isActive: true } } } } },
        });
        const rest = p.quantity.sub(produced);
        const number = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'MRP_PRODUCTION', 'MO');
        const next = await tx.mrpProduction.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, number, productId: p.productId, bomId: p.bomId, quantity: rest, uomId: p.uomId, status: 'CONFIRMED', componentLocationId: p.componentLocationId, finishedLocationId: p.finishedLocationId, scheduledDate: new Date(), notes: p.notes, backorderOfId: p.id, bomRevision: p.bomRevision, origin: p.origin, createdById: actor.userId },
        });
        await this.plan(tx, actor, next.id, bom as Awaited<ReturnType<ProductionsService['resolveBom']>>, rest);
        await this.reserveFor(tx, actor, next);
      }
    }, TX);
    await this.log(actor, 'manufacturing.order.done', id, { producedQuantity: dto.producedQuantity ?? null, backorder: Boolean(dto.createBackorder) });
    // What was produced is stock now: deliveries that wait for it reserve it
    const made = await this.prisma.mrpProduction.findUnique({ where: { id }, select: { productId: true, finishedLocationId: true, byProducts: { select: { productId: true } } } });
    if (made) await this.stock.assignWaiting(actor, [made.finishedLocationId], [made.productId, ...made.byProducts.map((b) => b.productId)]);
    return this.get(actor, id);
  }

  async cancel(actor: ModuleActor, id: string, dto: CancelProductionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status === 'DONE' || p.status === 'CANCELLED') throw new BadRequestException(`The order is already ${p.status}`);
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      await tx.mrpProduction.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason.trim(), version: { increment: 1 } } });
      await this.releaseFor(tx, actor, id);
    }, TX);
    await this.log(actor, 'manufacturing.order.cancelled', id, { reason: dto.reason.trim() });
    return this.get(actor, id);
  }

  /** Where a lot came from (the lots that made it) and where it went (the orders that consumed it). */
  async lotGenealogy(actor: ModuleActor, lotId: string): Promise<MrpLotGenealogyDto> {
    const lot = await this.prisma.lotSerial.findFirst({ where: { id: lotId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, lotNumber: true, productId: true } });
    if (!lot) throw new NotFoundException('Lot not found');
    const candidates = await this.prisma.mrpProduction.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, status: 'DONE', finishedLotNumber: { not: null }, OR: [{ productId: lot.productId }, { byProducts: { some: { productId: lot.productId } } }] },
      orderBy: { finishedAt: 'desc' },
      take: 200,
      include: { components: { orderBy: { sequence: 'asc' }, include: { product: { select: { name: true } }, uom: { select: { symbol: true } }, lots: true } } },
    });
    // Serials carry the order's prefix: PREFIX-001, PREFIX-002, ...
    const made = candidates.find((c) => lot.lotNumber === c.finishedLotNumber || lot.lotNumber.startsWith(`${c.finishedLotNumber}-`));
    const madeLotIds = Array.from(new Set((made?.components ?? []).flatMap((c) => c.lots.map((l) => l.lotId))));
    const madeLots = madeLotIds.length ? await this.prisma.lotSerial.findMany({ where: { id: { in: madeLotIds } }, select: { id: true, lotNumber: true } }) : [];
    const uses = await this.prisma.mrpProductionComponentLot.findMany({
      where: { lotId },
      include: { component: { include: { uom: { select: { symbol: true } }, production: { include: { product: { select: { name: true } } } } } } },
      orderBy: { component: { production: { createdAt: 'desc' } } },
      take: 100,
    });
    return {
      producedBy: made
        ? {
            productionId: made.id,
            number: made.number,
            finishedAt: made.finishedAt?.toISOString() ?? null,
            components: made.components.flatMap((c) => c.lots.map((l) => ({ productName: c.product.name, lotNumber: madeLots.find((m) => m.id === l.lotId)?.lotNumber ?? '', quantity: l.quantity.toFixed(4), uomSymbol: c.uom.symbol }))),
          }
        : null,
      consumedIn: uses.map((u) => ({ productionId: u.component.productionId, number: u.component.production.number, finishedAt: u.component.production.finishedAt?.toISOString() ?? null, productName: u.component.production.product.name, finishedLotNumber: u.component.production.finishedLotNumber, quantity: u.quantity.toFixed(4), uomSymbol: u.component.uom.symbol })),
    };
  }

  /** Cost of finished runs of a product, newest first: components, work orders and the resulting unit cost. */
  async costAnalysis(actor: ModuleActor, productId: string): Promise<MrpCostAnalysisRowDto[]> {
    const rows = await this.prisma.mrpProduction.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, productId, status: 'DONE' }, orderBy: { finishedAt: 'desc' }, take: 50 });
    return rows.map((r) => ({ productionId: r.id, number: r.number, finishedAt: r.finishedAt?.toISOString() ?? null, producedQuantity: r.producedQuantity.toFixed(4), materialCost: r.materialCost.toFixed(2), laborCost: r.laborCost.toFixed(2), totalCost: r.totalCost.toFixed(2), unitCost: r.unitCost.toFixed(4) }));
  }

  private async lock(tx: Prisma.TransactionClient, actor: ModuleActor, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_mrp_productions WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Manufacturing order not found');
    return tx.mrpProduction.findUniqueOrThrow({ where: { id } });
  }

  private async log(actor: ModuleActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'MrpProduction', entityId, payload });
  }
}
