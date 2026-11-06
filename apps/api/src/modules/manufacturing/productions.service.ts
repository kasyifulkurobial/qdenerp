import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MrpCostAnalysisRowDto, MrpProductionDetailDto, MrpProductionListItemDto, PageResult } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { StockOperationsService } from '../inventory/stock-operations.service';
import { toBaseQuantity } from '../inventory/inventory.constants';
import { TX, nextDocumentNumber } from '../pos/pos.constants';
import { CancelProductionDto, CreateProductionDto, DoneProductionDto, QueryProductionsDto, UpdateProductionDto, VersionDto, WorkOrderActionDto } from './dto/manufacturing.dto';

const ZERO = new Prisma.Decimal(0);
const CONCURRENCY = 'The order was changed by another user. Reload and try again.';
const q4 = (v: Prisma.Decimal) => v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

const detailInclude = {
  product: { select: { name: true } },
  uom: { select: { symbol: true } },
  bom: { select: { code: true } },
  components: {
    orderBy: { sequence: 'asc' },
    include: { product: { select: { name: true, internalReference: true, baseUom: { select: { conversionFactor: true } } } }, uom: { select: { symbol: true, conversionFactor: true } } },
  },
  workOrders: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { name: true } } } },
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
    scheduledDate: p.scheduledDate.toISOString(),
    totalCost: p.totalCost.toFixed(2),
  };
}

@Injectable()
export class ProductionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockOperationsService,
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
    const [locations, ops, onHand] = await Promise.all([
      this.prisma.stockLocation.findMany({ where: { id: { in: [p.componentLocationId, p.finishedLocationId] } }, select: { id: true, code: true } }),
      this.prisma.stockOperation.findMany({ where: { id: { in: [p.consumeOperationId, p.produceOperationId].filter((v): v is string => Boolean(v)) } }, select: { id: true, documentNumber: true } }),
      this.onHand(this.prisma, actor.companyId, p.componentLocationId, p.components.map((c) => c.productId)),
    ]);
    const code = (lid: string) => locations.find((l) => l.id === lid)?.code ?? '';
    const opNumber = (oid: string | null) => ops.find((o) => o.id === oid)?.documentNumber ?? null;
    const components = p.components.map((c) => {
      // On hand is in base units; show it in the unit of the line
      const perLine = c.uom.conversionFactor.div(c.product.baseUom.conversionFactor);
      return { c, available: q4((onHand.get(c.productId) ?? ZERO).div(perLine)) };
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
        unitCost: c.unitCost.toFixed(4),
        totalCost: c.totalCost.toFixed(2),
      })),
      workOrders: p.workOrders.map((w) => ({ id: w.id, name: w.name, workCenterId: w.workCenterId, workCenterName: w.workCenter.name, plannedMinutes: w.plannedMinutes.toFixed(2), actualMinutes: w.actualMinutes.toFixed(2), costPerHour: w.costPerHour.toFixed(2), status: w.status, startedAt: w.startedAt?.toISOString() ?? null, finishedAt: w.finishedAt?.toISOString() ?? null })),
      byProducts: p.byProducts.map((b) => ({ id: b.id, productId: b.productId, productName: b.product.name, uomSymbol: b.uom.symbol, plannedQuantity: b.plannedQuantity.toFixed(4), producedQuantity: b.producedQuantity.toFixed(4), costShare: b.costShare.toFixed(2), unitCost: b.unitCost.toFixed(4), totalCost: b.totalCost.toFixed(2) })),
      backorderOfId: p.backorderOfId,
      backorderOfNumber: parent?.number ?? null,
      backorders,
      componentsAvailable: p.status === 'DONE' || components.every(({ c, available }) => available.gte(c.plannedQuantity)),
    };
  }

  /** The recipe for the product: the chosen BoM, else the newest active one. */
  private async resolveBom(tx: Prisma.TransactionClient, actor: ModuleActor, productId: string, bomId?: string | null) {
    const bom = await tx.mrpBom.findFirst({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, productId, ...(bomId ? { id: bomId } : {}) },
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
  private async plan(tx: Prisma.TransactionClient, productionId: string, bom: Awaited<ReturnType<ProductionsService['resolveBom']>>, quantity: Prisma.Decimal) {
    const factor = quantity.div(bom.quantity);
    await tx.mrpProductionComponent.deleteMany({ where: { productionId } });
    await tx.mrpWorkOrder.deleteMany({ where: { productionId } });
    await tx.mrpProductionByProduct.deleteMany({ where: { productionId } });
    if (bom.byProducts.length) await tx.mrpProductionByProduct.createMany({ data: bom.byProducts.map((b, i) => ({ productionId, sequence: i + 1, productId: b.productId, uomId: b.uomId, plannedQuantity: q4(b.quantity.mul(factor)), costShare: b.costShare })) });
    await tx.mrpProductionComponent.createMany({ data: bom.lines.map((l, i) => ({ productionId, sequence: i + 1, productId: l.componentId, uomId: l.uomId, plannedQuantity: q4(l.quantity.mul(factor)) })) });
    if (bom.operations.length) {
      await tx.mrpWorkOrder.createMany({
        data: bom.operations.map((o, i) => ({ productionId, sequence: i + 1, name: o.name, workCenterId: o.workCenterId, plannedMinutes: o.minutes.mul(factor).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), costPerHour: o.workCenter.costPerHour })),
      });
    }
  }

  async create(actor: ModuleActor, dto: CreateProductionDto): Promise<MrpProductionDetailDto> {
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
          createdById: actor.userId,
        },
      });
      await this.plan(tx, p.id, bom, new Prisma.Decimal(dto.quantity));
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
      await this.plan(tx, id, bom, new Prisma.Decimal(dto.quantity));
    }, TX);
    return this.get(actor, id);
  }

  async confirm(actor: ModuleActor, id: string, dto: VersionDto): Promise<MrpProductionDetailDto> {
    await this.transition(actor, id, dto.version, ['DRAFT'], 'CONFIRMED', {});
    await this.log(actor, 'manufacturing.order.confirmed', id, {});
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
        const elapsed = wo.startedAt ? new Prisma.Decimal((now.getTime() - wo.startedAt.getTime()) / 60000) : ZERO;
        const minutes = new Prisma.Decimal(dto.actualMinutes ?? elapsed).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        await tx.mrpWorkOrder.update({ where: { id: wo.id }, data: { status: 'DONE', actualMinutes: minutes, startedAt: wo.startedAt ?? now, finishedAt: now } });
      }
      await tx.mrpProduction.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: p.startedAt ?? now, version: { increment: 1 } } });
    }, TX);
    return this.get(actor, id);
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

      const labor = workOrders.reduce((a, w) => a.add((w.actualMinutes.gt(0) ? w.actualMinutes : w.plannedMinutes).div(60).mul(w.costPerHour)), ZERO);
      const res = await this.stock.postProduction(tx, { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId }, {
        componentLocationId: p.componentLocationId,
        finishedLocationId: p.finishedLocationId,
        reference: p.number,
        consume: consumed.map(({ c, qty }) => ({ productId: c.productId, uomId: c.uomId, quantity: qty })),
        produce: { productId: p.productId, uomId: p.uomId, quantity: produced },
        byProducts: byProducts.map((b) => ({ productId: b.productId, uomId: b.uomId, quantity: q4(b.plannedQuantity.mul(scale)), costShare: b.costShare })).filter((b) => b.quantity.gt(0)),
        laborCost: labor,
      });
      for (const [i, { c, qty }] of consumed.entries()) {
        const cost = res.components[i]!;
        await tx.mrpProductionComponent.update({ where: { id: c.id }, data: { consumedQuantity: qty, totalCost: cost.totalValue.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), unitCost: q4(cost.totalValue.div(qty)) } });
      }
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
          finishedAt: new Date(),
          startedAt: p.startedAt ?? new Date(),
          version: { increment: 1 },
        },
      });
      // Backorder: what was not produced stays open as a new confirmed order of the same recipe
      if (dto.createBackorder && produced.lt(p.quantity)) {
        const bom = await tx.mrpBom.findUniqueOrThrow({
          where: { id: p.bomId },
          include: { lines: { orderBy: { sequence: 'asc' } }, byProducts: { orderBy: { sequence: 'asc' } }, operations: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { costPerHour: true, isActive: true } } } } },
        });
        const rest = p.quantity.sub(produced);
        const number = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'MRP_PRODUCTION', 'MO');
        const next = await tx.mrpProduction.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, number, productId: p.productId, bomId: p.bomId, quantity: rest, uomId: p.uomId, status: 'CONFIRMED', componentLocationId: p.componentLocationId, finishedLocationId: p.finishedLocationId, scheduledDate: new Date(), notes: p.notes, backorderOfId: p.id, createdById: actor.userId },
        });
        await this.plan(tx, next.id, bom as Awaited<ReturnType<ProductionsService['resolveBom']>>, rest);
      }
    }, TX);
    await this.log(actor, 'manufacturing.order.done', id, { producedQuantity: dto.producedQuantity ?? null, backorder: Boolean(dto.createBackorder) });
    return this.get(actor, id);
  }

  async cancel(actor: ModuleActor, id: string, dto: CancelProductionDto): Promise<MrpProductionDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lock(tx, actor, id);
      if (p.status === 'DONE' || p.status === 'CANCELLED') throw new BadRequestException(`The order is already ${p.status}`);
      if (p.version !== dto.version) throw new ConflictException(CONCURRENCY);
      await tx.mrpProduction.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason.trim(), version: { increment: 1 } } });
    }, TX);
    await this.log(actor, 'manufacturing.order.cancelled', id, { reason: dto.reason.trim() });
    return this.get(actor, id);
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
