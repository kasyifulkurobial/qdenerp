import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MrpBomSubcontractorDto, MrpBomDetailDto, MrpBomListItemDto, MrpBomRevisionDto, MrpWorkCenterDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { toBaseQuantity } from '../inventory/inventory.constants';
import { explodeKits, MAX_KIT_EXPANSION } from './bom-explosion';
import { endOfLocalDay, startOfLocalDay } from '../../common/date-range';
import { BomDto, QueryBomsDto, WorkCenterDto } from './dto/manufacturing.dto';

const ZERO = new Prisma.Decimal(0);
const CONCURRENCY = 'The record was changed by another user. Reload and try again.';
const money = (v: Prisma.Decimal) => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

const bomInclude = {
  product: { select: { name: true, internalReference: true } },
  uom: { select: { symbol: true } },
  lines: {
    orderBy: { sequence: 'asc' },
    include: {
      component: { select: { name: true, internalReference: true, averageCost: true, purchasePrice: true, baseUom: { select: { conversionFactor: true } } } },
      uom: { select: { symbol: true, conversionFactor: true } },
    },
  },
  operations: { orderBy: { sequence: 'asc' }, include: { workCenter: { select: { name: true, costPerHour: true } } } },
  byProducts: { orderBy: { sequence: 'asc' }, include: { product: { select: { name: true } }, uom: { select: { symbol: true } } } },
  subcontractors: true,
} satisfies Prisma.MrpBomInclude;

type BomRow = Prisma.MrpBomGetPayload<{ include: typeof bomInclude }>;

/** What a revision remembers: the whole recipe in the shape the form saves. */
interface BomSnapshot {
  code: string;
  productId: string;
  quantity: number;
  uomId: string;
  notes: string | null;
  isActive: boolean;
  type: 'NORMAL' | 'PHANTOM' | 'SUBCONTRACT';
  makeToOrder: boolean;
  autoResupply: boolean;
  subcontractorIds: string[];
  lines: Array<{ componentId: string; quantity: number; uomId: string }>;
  operations: Array<{ name: string; workCenterId: string; minutes: number }>;
  byProducts: Array<{ productId: string; quantity: number; uomId: string; costShare: number }>;
}

function snapshotOf(b: BomRow): BomSnapshot {
  return {
    code: b.code,
    productId: b.productId,
    quantity: Number(b.quantity),
    uomId: b.uomId,
    notes: b.notes,
    isActive: b.isActive,
    type: b.type,
    makeToOrder: b.makeToOrder,
    autoResupply: b.autoResupply,
    subcontractorIds: b.subcontractors.map((x) => x.partnerId),
    lines: b.lines.map((l) => ({ componentId: l.componentId, quantity: Number(l.quantity), uomId: l.uomId })),
    operations: b.operations.map((o) => ({ name: o.name, workCenterId: o.workCenterId, minutes: Number(o.minutes) })),
    byProducts: b.byProducts.map((x) => ({ productId: x.productId, quantity: Number(x.quantity), uomId: x.uomId, costShare: Number(x.costShare) })),
  };
}

const toWorkCenter = (w: Prisma.MrpWorkCenterGetPayload<object>): MrpWorkCenterDto => ({ id: w.id, code: w.code, name: w.name, costPerHour: w.costPerHour.toFixed(2), isActive: w.isActive, version: w.version });

/** Cost of one run at current costs: every component at its average cost (else purchase price) plus work-center minutes. */
export function costBom(b: BomRow, kitCost: Map<string, Prisma.Decimal> = new Map(), serviceCost: Prisma.Decimal = ZERO) {
  const lines = b.lines.map((l) => {
    const kit = kitCost.get(l.id);
    if (kit) return { l, unitCost: l.quantity.gt(0) ? kit.div(l.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO, lineCost: money(kit), isKit: true };
    const perBase = new Prisma.Decimal(l.component.averageCost ?? 0).gt(0) ? new Prisma.Decimal(l.component.averageCost) : new Prisma.Decimal(l.component.purchasePrice ?? 0);
    const base = toBaseQuantity(l.quantity, l.uom.conversionFactor, l.component.baseUom.conversionFactor);
    const lineCost = money(base.mul(perBase));
    const unitCost = l.quantity.gt(0) ? lineCost.div(l.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
    return { l, unitCost, lineCost, isKit: false };
  });
  const operations = b.operations.map((o) => ({ o, cost: money(o.minutes.div(60).mul(o.workCenter.costPerHour)) }));
  const materialCost = lines.reduce((a, x) => a.add(x.lineCost), ZERO);
  const laborCost = operations.reduce((a, x) => a.add(x.cost), ZERO);
  const totalCost = materialCost.add(laborCost).add(serviceCost);
  // By-products carry their share of the run; the finished product keeps the rest
  const share = b.byProducts.reduce((a, x) => a.add(x.costShare), ZERO);
  const mainCost = totalCost.mul(new Prisma.Decimal(100).sub(share)).div(100);
  return { lines, operations, materialCost, laborCost, totalCost, unitCost: b.quantity.gt(0) ? mainCost.div(b.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO };
}

function toListItem(b: BomRow, kitCost?: Map<string, Prisma.Decimal>, serviceCost?: Prisma.Decimal): MrpBomListItemDto {
  const c = costBom(b, kitCost, serviceCost);
  return {
    id: b.id,
    code: b.code,
    productId: b.productId,
    productName: b.product.name,
    productSku: b.product.internalReference,
    quantity: b.quantity.toFixed(4),
    uomSymbol: b.uom.symbol,
    isActive: b.isActive,
    type: b.type,
    makeToOrder: b.makeToOrder,
    autoResupply: b.autoResupply,
    revision: b.revision,
    componentCount: b.lines.length,
    operationCount: b.operations.length,
    totalCost: c.totalCost.toFixed(2),
    unitCost: c.unitCost.toFixed(4),
  };
}

@Injectable()
export class BomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------- work centers ----------------

  async workCenters(actor: ModuleActor, includeInactive = true): Promise<MrpWorkCenterDto[]> {
    const rows = await this.prisma.mrpWorkCenter.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(includeInactive ? {} : { isActive: true }) }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
    return rows.map(toWorkCenter);
  }

  async saveWorkCenter(actor: ModuleActor, id: string | null, dto: WorkCenterDto): Promise<MrpWorkCenterDto> {
    const code = dto.code.trim().toUpperCase();
    try {
      let row;
      if (id) {
        const res = await this.prisma.mrpWorkCenter.updateMany({
          where: { id, tenantId: actor.tenantId, companyId: actor.companyId, ...(dto.version !== undefined ? { version: dto.version } : {}) },
          data: { code, name: dto.name.trim(), costPerHour: dto.costPerHour, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}), version: { increment: 1 } },
        });
        if (res.count === 0) {
          const exists = await this.prisma.mrpWorkCenter.count({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
          throw exists ? new ConflictException(CONCURRENCY) : new NotFoundException('Work center not found');
        }
        row = await this.prisma.mrpWorkCenter.findUniqueOrThrow({ where: { id } });
      } else {
        row = await this.prisma.mrpWorkCenter.create({ data: { tenantId: actor.tenantId, companyId: actor.companyId, code, name: dto.name.trim(), costPerHour: dto.costPerHour, isActive: dto.isActive ?? true } });
      }
      await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: id ? 'manufacturing.work-center.updated' : 'manufacturing.work-center.created', entity: 'MrpWorkCenter', entityId: row.id, payload: { code, costPerHour: dto.costPerHour } });
      return toWorkCenter(row);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`The work center code ${code} is already used`);
      throw err;
    }
  }

  // ---------------- bills of materials ----------------

  async list(actor: ModuleActor, q: QueryBomsDto): Promise<MrpBomListItemDto[]> {
    const rows = await this.prisma.mrpBom.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(q.includeArchived ? {} : { isActive: true }),
        ...(q.productId ? { productId: q.productId } : {}),
        ...(q.search ? { OR: [{ code: { contains: q.search, mode: 'insensitive' } }, { product: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
      },
      include: bomInclude,
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
      take: 500,
    });
    const [kits, services] = await Promise.all([this.kitCosts(actor, rows), this.vendorPrices(actor, rows)]);
    return rows.map((b) => toListItem(b, kits, services.get(b.id)));
  }

  async get(actor: ModuleActor, id: string): Promise<MrpBomDetailDto> {
    const b = await this.prisma.mrpBom.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: bomInclude });
    if (!b) throw new NotFoundException('Bill of materials not found');
    const names = await this.prisma.contact.findMany({ where: { id: { in: b.subcontractors.map((x) => x.partnerId) } }, select: { id: true, name: true } });
    const subcontractors: MrpBomSubcontractorDto[] = b.subcontractors.map((x) => ({ partnerId: x.partnerId, partnerName: names.find((n) => n.id === x.partnerId)?.name ?? '' }));
    const [kits, services] = await Promise.all([this.kitCosts(actor, [b]), this.vendorPrices(actor, [b])]);
    return { ...this.toDetail(b, kits, services.get(b.id)), subcontractors };
  }

  /**
   * Subcontract recipes: what the vendor charges for one run (Odoo adds the seller price to the BoM cost). The cheapest
   * valid Vendor Price among the recipe's subcontractors for the quantity of a run; none when no price is set.
   */
  private async vendorPrices(actor: ModuleActor, rows: BomRow[]): Promise<Map<string, Prisma.Decimal>> {
    const out = new Map<string, Prisma.Decimal>();
    const subs = rows.filter((b) => b.type === 'SUBCONTRACT' && b.subcontractors.length > 0);
    if (subs.length === 0) return out;
    const now = new Date();
    const prices = await this.prisma.vendorProductPrice.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, currencyCode: 'IDR', productId: { in: subs.map((b) => b.productId) }, vendorId: { in: subs.flatMap((b) => b.subcontractors.map((x) => x.partnerId)) }, AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: endOfLocalDay(now) } }] }, { OR: [{ validTo: null }, { validTo: { gte: startOfLocalDay(now) } }] }] },
      include: { uom: { select: { conversionFactor: true } } },
    });
    const bomUoms = await this.prisma.uom.findMany({ where: { id: { in: subs.map((b) => b.uomId) } }, select: { id: true, conversionFactor: true } });
    for (const b of subs) {
      const bomFactor = bomUoms.find((u) => u.id === b.uomId)?.conversionFactor;
      if (!bomFactor) continue;
      const perRun = prices
        .filter((p) => p.productId === b.productId && b.subcontractors.some((x) => x.partnerId === p.vendorId))
        // the price tier applies when a run is at least its minimum quantity, both in the price's own unit
        .filter((p) => b.quantity.mul(bomFactor).div(p.uom.conversionFactor).gte(p.minQuantity))
        .map((p) => p.unitPrice.mul(bomFactor).div(p.uom.conversionFactor).mul(b.quantity));
      if (perRun.length) out.set(b.id, money(Prisma.Decimal.min(...perRun)));
    }
    return out;
  }

  /**
   * Cost of every line that is a kit: its components, found by exploding the kit (nested kits included), each at its
   * average cost (else purchase price). Keyed by BoM line id.
   */
  private async kitCosts(actor: ModuleActor, rows: BomRow[]): Promise<Map<string, Prisma.Decimal>> {
    const out = new Map<string, Prisma.Decimal>();
    const ids = Array.from(new Set(rows.flatMap((b) => b.lines.map((l) => l.componentId))));
    if (ids.length === 0) return out;
    const kitProducts = new Set((await this.prisma.mrpBom.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'PHANTOM', productId: { in: ids } }, select: { productId: true } })).map((k) => k.productId));
    if (kitProducts.size === 0) return out;
    // One allowance for the whole list: a page of BOMs with very wide kit trees cannot cost more than one explosion would
    const budget = { left: MAX_KIT_EXPANSION };
    for (const b of rows) {
      for (const l of b.lines) {
        if (!kitProducts.has(l.componentId)) continue;
        // A broken kit (a loop stored before the check existed) must not make the whole list unreadable
        const parts = await explodeKits(this.prisma, actor.tenantId, actor.companyId, [{ componentId: l.componentId, quantity: l.quantity, uomId: l.uomId }], 0, budget).catch(() => []);
        const products = await this.prisma.product.findMany({ where: { id: { in: parts.map((p) => p.componentId) } }, select: { id: true, averageCost: true, purchasePrice: true, baseUom: { select: { conversionFactor: true } } } });
        const uoms = await this.prisma.uom.findMany({ where: { id: { in: parts.map((p) => p.uomId) } }, select: { id: true, conversionFactor: true } });
        let cost = ZERO;
        for (const part of parts) {
          const pr = products.find((x) => x.id === part.componentId);
          const uom = uoms.find((x) => x.id === part.uomId);
          if (!pr || !uom) continue;
          const perBase = new Prisma.Decimal(pr.averageCost ?? 0).gt(0) ? new Prisma.Decimal(pr.averageCost) : new Prisma.Decimal(pr.purchasePrice ?? 0);
          cost = cost.add(toBaseQuantity(part.quantity, uom.conversionFactor, pr.baseUom.conversionFactor).mul(perBase));
        }
        out.set(l.id, cost);
      }
    }
    return out;
  }

  private toDetail(b: BomRow, kitCost: Map<string, Prisma.Decimal>, serviceCost: Prisma.Decimal = ZERO): MrpBomDetailDto {
    const c = costBom(b, kitCost, serviceCost);
    return {
      ...toListItem(b, kitCost, serviceCost),
      serviceCost: money(serviceCost).toFixed(2),
      uomId: b.uomId,
      notes: b.notes,
      version: b.version,
      materialCost: c.materialCost.toFixed(2),
      laborCost: c.laborCost.toFixed(2),
      subcontractors: [],
      lines: c.lines.map(({ l, unitCost, lineCost, isKit }) => ({ id: l.id, componentId: l.componentId, componentName: l.component.name, componentSku: l.component.internalReference, quantity: l.quantity.toFixed(4), uomId: l.uomId, uomSymbol: l.uom.symbol, isKit, unitCost: unitCost.toFixed(4), lineCost: lineCost.toFixed(2) })),
      byProducts: b.byProducts.map((x) => ({ id: x.id, productId: x.productId, productName: x.product.name, quantity: x.quantity.toFixed(4), uomId: x.uomId, uomSymbol: x.uom.symbol, costShare: x.costShare.toFixed(2) })),
      operations: c.operations.map(({ o, cost }) => ({ id: o.id, name: o.name, workCenterId: o.workCenterId, workCenterName: o.workCenter.name, minutes: o.minutes.toFixed(2), costPerHour: o.workCenter.costPerHour.toFixed(2), cost: cost.toFixed(2) })),
    };
  }

  /** Components must be goods of the company, in a unit of their own category, and never the finished product itself. */
  /** A kit must not end up inside itself, however many kits lie in between. */
  private async assertNoKitLoop(actor: ModuleActor, dto: BomDto, id: string | null): Promise<void> {
    const seen = new Set<string>();
    let level = dto.lines.map((l) => l.componentId);
    for (let depth = 0; level.length > 0 && depth < 10; depth++) {
      if (level.includes(dto.productId)) throw new BadRequestException('A kit cannot contain itself, directly or through other kits');
      const fresh = level.filter((p) => !seen.has(p));
      fresh.forEach((p) => seen.add(p));
      if (fresh.length === 0) return;
      const kits = await this.prisma.mrpBom.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'PHANTOM', productId: { in: fresh }, ...(id ? { id: { not: id } } : {}) }, select: { lines: { select: { componentId: true } } } });
      level = kits.flatMap((k) => k.lines.map((l) => l.componentId));
    }
  }

  private async validate(actor: ModuleActor, dto: BomDto, id: string | null): Promise<void> {
    const ids = Array.from(new Set([dto.productId, ...dto.lines.map((l) => l.componentId), ...(dto.byProducts ?? []).map((x) => x.productId)]));
    const products = await this.prisma.product.findMany({ where: { id: { in: ids }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true, name: true, productType: true, baseUom: { select: { categoryId: true } } } });
    const byId = new Map(products.map((p) => [p.id, p]));
    const finished = byId.get(dto.productId);
    if (!finished) throw new BadRequestException('The finished product was not found or is inactive');
    if (finished.productType !== 'GOODS') throw new BadRequestException('Only goods products can be manufactured');
    const uomIds = Array.from(new Set([dto.uomId, ...dto.lines.map((l) => l.uomId), ...(dto.byProducts ?? []).map((x) => x.uomId)]));
    const uoms = await this.prisma.uom.findMany({ where: { id: { in: uomIds }, tenantId: actor.tenantId, isActive: true }, select: { id: true, categoryId: true } });
    const uomById = new Map(uoms.map((u) => [u.id, u]));
    if (uomById.get(dto.uomId)?.categoryId !== finished.baseUom.categoryId) throw new BadRequestException(`The unit does not match "${finished.name}"`);
    const seen = new Set<string>();
    for (const l of dto.lines) {
      const c = byId.get(l.componentId);
      if (!c) throw new BadRequestException('A component was not found or is inactive');
      if (c.id === dto.productId) throw new BadRequestException('A product cannot be a component of itself');
      if (c.productType !== 'GOODS') throw new BadRequestException(`"${c.name}" is a service; only goods are consumed in production`);
      if (uomById.get(l.uomId)?.categoryId !== c.baseUom.categoryId) throw new BadRequestException(`The unit does not match "${c.name}"`);
      if (seen.has(c.id)) throw new BadRequestException(`"${c.name}" is listed twice; add the quantities together`);
      seen.add(c.id);
    }
    const type = dto.type ?? 'NORMAL';
    if (type === 'SUBCONTRACT') {
      if (dto.operations?.length) throw new BadRequestException('A subcontract bill of materials has no operations: the vendor does the work');
      if (dto.byProducts?.length) throw new BadRequestException('A subcontract bill of materials has no by-products');
      if (dto.makeToOrder) throw new BadRequestException('A subcontract recipe is not made to order');
      const ids = Array.from(new Set(dto.subcontractorIds ?? []));
      if (ids.length === 0) throw new BadRequestException('Choose at least one subcontractor');
      const vendors = await this.prisma.contact.findMany({ where: { id: { in: ids }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, isVendor: true }, select: { id: true } });
      if (vendors.length !== ids.length) throw new BadRequestException('A subcontractor was not found, is inactive, or is not a vendor of this company');
      const category = await this.prisma.product.findUnique({ where: { id: dto.productId }, select: { category: { select: { costingMethod: true } } } });
      if ((category?.category?.costingMethod ?? 'AVCO') === 'STANDARD') throw new BadRequestException('Subcontracting needs average or FIFO costing on the finished product: the components are added to the cost of the receipt');
    } else if (dto.subcontractorIds?.length) {
      throw new BadRequestException('Subcontractors belong to a subcontract bill of materials');
    }
    if (dto.autoResupply && type !== 'SUBCONTRACT') throw new BadRequestException('Automatic resupply belongs to a subcontract bill of materials');
    if (type === 'PHANTOM') {
      if (dto.operations?.length) throw new BadRequestException('A kit has no operations: it is never built');
      if (dto.byProducts?.length) throw new BadRequestException('A kit has no by-products');
      if (dto.makeToOrder) throw new BadRequestException('A kit is not made to order');
    }
    // A product is either built or a kit, not both: orders would not know which recipe to follow
    // A kit excludes every other recipe of the product; built and subcontracted recipes may coexist (Odoo allows both)
    const other = await this.prisma.mrpBom.findFirst({ where: { tenantId: actor.tenantId, companyId: actor.companyId, productId: dto.productId, isActive: true, ...(type === 'PHANTOM' ? { type: { not: 'PHANTOM' } } : { type: 'PHANTOM' }), ...(id ? { id: { not: id } } : {}) }, select: { code: true } });
    if (other && dto.isActive !== false) throw new BadRequestException(`"${finished.name}" already has the ${type === 'PHANTOM' ? 'manufactured' : 'kit'} bill of materials ${other.code}; a product is either built or a kit`);
    if (type === 'PHANTOM') await this.assertNoKitLoop(actor, dto, id);
    const shares = (dto.byProducts ?? []).reduce((a, x) => a + Number(x.costShare), 0);
    if (shares >= 100) throw new BadRequestException('The cost shares of the by-products must stay below 100%: the finished product carries the rest');
    const seenBy = new Set<string>();
    for (const x of dto.byProducts ?? []) {
      const c = byId.get(x.productId);
      if (!c) throw new BadRequestException('A by-product was not found or is inactive');
      if (c.id === dto.productId) throw new BadRequestException('The finished product cannot also be its own by-product');
      if (c.productType !== 'GOODS') throw new BadRequestException(`"${c.name}" is a service; only goods can come out as by-products`);
      if (uomById.get(x.uomId)?.categoryId !== c.baseUom.categoryId) throw new BadRequestException(`The unit does not match "${c.name}"`);
      if (seenBy.has(c.id)) throw new BadRequestException(`"${c.name}" is listed twice as a by-product`);
      seenBy.add(c.id);
    }
    if (dto.operations?.length) {
      const wcs = await this.prisma.mrpWorkCenter.findMany({ where: { id: { in: dto.operations.map((o) => o.workCenterId) }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true } });
      if (new Set(wcs.map((w) => w.id)).size !== new Set(dto.operations.map((o) => o.workCenterId)).size) throw new BadRequestException('A work center was not found or is inactive');
    }
  }

  /** Earlier revisions of a recipe, newest first. */
  async revisions(actor: ModuleActor, id: string): Promise<MrpBomRevisionDto[]> {
    await this.get(actor, id);
    const rows = await this.prisma.mrpBomRevision.findMany({ where: { bomId: id }, orderBy: { revision: 'desc' }, take: 100 });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById).filter((v): v is string => Boolean(v)) } }, select: { id: true, fullName: true } });
    return rows.map((r) => {
      const snap = r.snapshot as unknown as BomSnapshot;
      return { id: r.id, revision: r.revision, createdAt: r.createdAt.toISOString(), createdByName: users.find((u) => u.id === r.createdById)?.fullName ?? null, componentCount: snap.lines.length, operationCount: snap.operations.length, quantity: String(snap.quantity), code: snap.code };
    });
  }

  /** Bring an earlier revision back as a new revision (the history keeps everything). */
  async restore(actor: ModuleActor, id: string, revisionId: string): Promise<MrpBomDetailDto> {
    const rev = await this.prisma.mrpBomRevision.findFirst({ where: { id: revisionId, bomId: id } });
    if (!rev) throw new NotFoundException('Revision not found');
    const snap = rev.snapshot as unknown as BomSnapshot;
    const current = await this.get(actor, id);
    return this.save(actor, id, { ...snap, version: current.version } as BomDto);
  }

  async save(actor: ModuleActor, id: string | null, dto: BomDto): Promise<MrpBomDetailDto> {
    await this.validate(actor, dto, id);
    const code = dto.code.trim().toUpperCase();
    try {
      const savedId = await this.prisma.$transaction(async (tx) => {
        const data = { code, productId: dto.productId, quantity: dto.quantity, uomId: dto.uomId, notes: dto.notes?.trim() || null, type: dto.type ?? 'NORMAL', makeToOrder: dto.makeToOrder ?? false, autoResupply: dto.autoResupply ?? false, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) };
        let bomId: string;
        if (id) {
          // Keep what the recipe looked like before this change
          const before = await tx.mrpBom.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: bomInclude });
          if (before && (dto.version === undefined || before.version === dto.version)) {
            await tx.mrpBomRevision.create({ data: { bomId: id, revision: before.revision, snapshot: snapshotOf(before) as unknown as Prisma.InputJsonValue, createdById: actor.userId } });
          }
          const res = await tx.mrpBom.updateMany({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId, ...(dto.version !== undefined ? { version: dto.version } : {}) }, data: { ...data, version: { increment: 1 }, revision: { increment: 1 } } });
          if (res.count === 0) {
            const exists = await tx.mrpBom.count({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
            throw exists ? new ConflictException(CONCURRENCY) : new NotFoundException('Bill of materials not found');
          }
          bomId = id;
          await tx.mrpBomLine.deleteMany({ where: { bomId } });
          await tx.mrpBomOperation.deleteMany({ where: { bomId } });
          await tx.mrpBomByProduct.deleteMany({ where: { bomId } });
          await tx.mrpBomSubcontractor.deleteMany({ where: { bomId } });
        } else {
          bomId = (await tx.mrpBom.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId } })).id;
        }
        await tx.mrpBomLine.createMany({ data: dto.lines.map((l, i) => ({ bomId, sequence: i + 1, componentId: l.componentId, quantity: l.quantity, uomId: l.uomId })) });
        if (dto.subcontractorIds?.length) await tx.mrpBomSubcontractor.createMany({ data: Array.from(new Set(dto.subcontractorIds)).map((partnerId) => ({ bomId, partnerId })) });
        if (dto.byProducts?.length) await tx.mrpBomByProduct.createMany({ data: dto.byProducts.map((x, i) => ({ bomId, sequence: i + 1, productId: x.productId, quantity: x.quantity, uomId: x.uomId, costShare: x.costShare })) });
        if (dto.operations?.length) await tx.mrpBomOperation.createMany({ data: dto.operations.map((o, i) => ({ bomId, sequence: i + 1, name: o.name.trim(), workCenterId: o.workCenterId, minutes: o.minutes })) });
        return bomId;
      });
      await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: id ? 'manufacturing.bom.updated' : 'manufacturing.bom.created', entity: 'MrpBom', entityId: savedId, payload: { code, components: dto.lines.length } });
      return this.get(actor, savedId);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`The reference ${code} is already used by another bill of materials`);
      throw err;
    }
  }
}
