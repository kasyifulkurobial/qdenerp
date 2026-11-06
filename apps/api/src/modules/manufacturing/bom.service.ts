import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MrpBomDetailDto, MrpBomListItemDto, MrpWorkCenterDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { toBaseQuantity } from '../inventory/inventory.constants';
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
} satisfies Prisma.MrpBomInclude;

type BomRow = Prisma.MrpBomGetPayload<{ include: typeof bomInclude }>;

const toWorkCenter = (w: Prisma.MrpWorkCenterGetPayload<object>): MrpWorkCenterDto => ({ id: w.id, code: w.code, name: w.name, costPerHour: w.costPerHour.toFixed(2), isActive: w.isActive, version: w.version });

/** Cost of one run at current costs: every component at its average cost (else purchase price) plus work-center minutes. */
export function costBom(b: BomRow) {
  const lines = b.lines.map((l) => {
    const perBase = new Prisma.Decimal(l.component.averageCost ?? 0).gt(0) ? new Prisma.Decimal(l.component.averageCost) : new Prisma.Decimal(l.component.purchasePrice ?? 0);
    const base = toBaseQuantity(l.quantity, l.uom.conversionFactor, l.component.baseUom.conversionFactor);
    const lineCost = money(base.mul(perBase));
    const unitCost = l.quantity.gt(0) ? lineCost.div(l.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
    return { l, unitCost, lineCost };
  });
  const operations = b.operations.map((o) => ({ o, cost: money(o.minutes.div(60).mul(o.workCenter.costPerHour)) }));
  const materialCost = lines.reduce((a, x) => a.add(x.lineCost), ZERO);
  const laborCost = operations.reduce((a, x) => a.add(x.cost), ZERO);
  const totalCost = materialCost.add(laborCost);
  // By-products carry their share of the run; the finished product keeps the rest
  const share = b.byProducts.reduce((a, x) => a.add(x.costShare), ZERO);
  const mainCost = totalCost.mul(new Prisma.Decimal(100).sub(share)).div(100);
  return { lines, operations, materialCost, laborCost, totalCost, unitCost: b.quantity.gt(0) ? mainCost.div(b.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO };
}

function toListItem(b: BomRow): MrpBomListItemDto {
  const c = costBom(b);
  return {
    id: b.id,
    code: b.code,
    productId: b.productId,
    productName: b.product.name,
    productSku: b.product.internalReference,
    quantity: b.quantity.toFixed(4),
    uomSymbol: b.uom.symbol,
    isActive: b.isActive,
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
    return rows.map(toListItem);
  }

  async get(actor: ModuleActor, id: string): Promise<MrpBomDetailDto> {
    const b = await this.prisma.mrpBom.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: bomInclude });
    if (!b) throw new NotFoundException('Bill of materials not found');
    return this.toDetail(b);
  }

  private toDetail(b: BomRow): MrpBomDetailDto {
    const c = costBom(b);
    return {
      ...toListItem(b),
      uomId: b.uomId,
      notes: b.notes,
      version: b.version,
      materialCost: c.materialCost.toFixed(2),
      laborCost: c.laborCost.toFixed(2),
      lines: c.lines.map(({ l, unitCost, lineCost }) => ({ id: l.id, componentId: l.componentId, componentName: l.component.name, componentSku: l.component.internalReference, quantity: l.quantity.toFixed(4), uomId: l.uomId, uomSymbol: l.uom.symbol, unitCost: unitCost.toFixed(4), lineCost: lineCost.toFixed(2) })),
      byProducts: b.byProducts.map((x) => ({ id: x.id, productId: x.productId, productName: x.product.name, quantity: x.quantity.toFixed(4), uomId: x.uomId, uomSymbol: x.uom.symbol, costShare: x.costShare.toFixed(2) })),
      operations: c.operations.map(({ o, cost }) => ({ id: o.id, name: o.name, workCenterId: o.workCenterId, workCenterName: o.workCenter.name, minutes: o.minutes.toFixed(2), costPerHour: o.workCenter.costPerHour.toFixed(2), cost: cost.toFixed(2) })),
    };
  }

  /** Components must be goods of the company, in a unit of their own category, and never the finished product itself. */
  private async validate(actor: ModuleActor, dto: BomDto): Promise<void> {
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

  async save(actor: ModuleActor, id: string | null, dto: BomDto): Promise<MrpBomDetailDto> {
    await this.validate(actor, dto);
    const code = dto.code.trim().toUpperCase();
    try {
      const savedId = await this.prisma.$transaction(async (tx) => {
        const data = { code, productId: dto.productId, quantity: dto.quantity, uomId: dto.uomId, notes: dto.notes?.trim() || null, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) };
        let bomId: string;
        if (id) {
          const res = await tx.mrpBom.updateMany({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId, ...(dto.version !== undefined ? { version: dto.version } : {}) }, data: { ...data, version: { increment: 1 } } });
          if (res.count === 0) {
            const exists = await tx.mrpBom.count({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
            throw exists ? new ConflictException(CONCURRENCY) : new NotFoundException('Bill of materials not found');
          }
          bomId = id;
          await tx.mrpBomLine.deleteMany({ where: { bomId } });
          await tx.mrpBomOperation.deleteMany({ where: { bomId } });
          await tx.mrpBomByProduct.deleteMany({ where: { bomId } });
        } else {
          bomId = (await tx.mrpBom.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId } })).id;
        }
        await tx.mrpBomLine.createMany({ data: dto.lines.map((l, i) => ({ bomId, sequence: i + 1, componentId: l.componentId, quantity: l.quantity, uomId: l.uomId })) });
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
