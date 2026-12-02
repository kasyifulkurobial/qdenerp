import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaginatedResult, PutawayRuleDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import type { InventoryActor } from './stock-operations.service';
import { CreatePutawayRuleDto, QueryPutawayRulesDto, UpdatePutawayRuleDto } from './dto/putaway.dto';

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Putaway rules (Odoo stock.putaway.rule): goods that arrive at a location, or below it, are stored where the rule says. A rule
 * names one product, a product category, or neither (every product). The closest location with a matching rule wins, and within
 * it the product beats the category beats "any product", then the sequence.
 */
@Injectable()
export class PutawayRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerRepository,
  ) {}

  async list(actor: InventoryActor, q: QueryPutawayRulesDto): Promise<PaginatedResult<PutawayRuleDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const search = q.search?.trim();
    const [products, categories, locations] = await Promise.all([
      search ? this.prisma.product.findMany({ where: { companyId: actor.companyId, OR: [{ name: { contains: search, mode: 'insensitive' } }, { internalReference: { contains: search, mode: 'insensitive' } }] }, select: { id: true } }) : [],
      search ? this.prisma.productCategory.findMany({ where: { companyId: actor.companyId, name: { contains: search, mode: 'insensitive' } }, select: { id: true } }) : [],
      search ? this.prisma.stockLocation.findMany({ where: { companyId: actor.companyId, OR: [{ code: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }] }, select: { id: true } }) : [],
    ]);
    const where: Prisma.PutawayRuleWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.locationInId ? { locationInId: q.locationInId } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(search
        ? {
            OR: [
              { productId: { in: products.map((p) => p.id) } },
              { categoryId: { in: categories.map((c) => c.id) } },
              { locationInId: { in: locations.map((l) => l.id) } },
              { locationOutId: { in: locations.map((l) => l.id) } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.putawayRule.count({ where }),
      this.prisma.putawayRule.findMany({ where, orderBy: [{ locationInId: 'asc' }, { sequence: 'asc' }, { createdAt: 'asc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: await this.toDtos(actor.companyId, rows), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async get(actor: InventoryActor, id: string): Promise<PutawayRuleDto> {
    const row = await this.prisma.putawayRule.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!row) throw new NotFoundException('Putaway rule not found');
    return (await this.toDtos(actor.companyId, [row]))[0]!;
  }

  async create(actor: InventoryActor, dto: CreatePutawayRuleDto): Promise<PutawayRuleDto> {
    await this.validate(actor, dto.locationInId, dto.locationOutId, dto.productId ?? null, dto.categoryId ?? null);
    const created = await this.prisma.putawayRule.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        locationInId: dto.locationInId,
        locationOutId: dto.locationOutId,
        // A rule is for a product or for a category, not both (Odoo: the product wins and the category is cleared)
        productId: dto.productId ?? null,
        categoryId: dto.productId ? null : (dto.categoryId ?? null),
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'inventory.putaway_rule.created', entity: 'PutawayRule', entityId: created.id, payload: { locationInId: dto.locationInId, locationOutId: dto.locationOutId, productId: dto.productId ?? null, categoryId: dto.categoryId ?? null } });
    return this.get(actor, created.id);
  }

  async update(actor: InventoryActor, id: string, dto: UpdatePutawayRuleDto): Promise<PutawayRuleDto> {
    const existing = await this.prisma.putawayRule.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Putaway rule not found');
    const locationInId = dto.locationInId ?? existing.locationInId;
    const locationOutId = dto.locationOutId ?? existing.locationOutId;
    const productId = dto.productId !== undefined ? dto.productId : existing.productId;
    const categoryId = dto.categoryId !== undefined ? dto.categoryId : existing.categoryId;
    await this.validate(actor, locationInId, locationOutId, productId, categoryId);
    await this.prisma.putawayRule.update({
      where: { id },
      data: { locationInId, locationOutId, productId, categoryId: productId ? null : categoryId, sequence: dto.sequence, isActive: dto.isActive },
    });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'inventory.putaway_rule.updated', entity: 'PutawayRule', entityId: id, payload: { ...dto } });
    return this.get(actor, id);
  }

  async remove(actor: InventoryActor, id: string): Promise<{ deleted: true }> {
    const existing = await this.prisma.putawayRule.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Putaway rule not found');
    await this.prisma.putawayRule.delete({ where: { id } });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'inventory.putaway_rule.deleted', entity: 'PutawayRule', entityId: id, payload: {} });
    return { deleted: true };
  }

  /**
   * Where goods of a product arriving at `locationId` are stored: the rules of the location, then of the locations above it (Odoo:
   * `_get_putaway_strategy` walks up the parents), the first rule whose location can take the goods (its storage category: the
   * capacity of the product and whether another product may be put there). Null when no rule applies, the goods stay where the
   * operation sends them. `pending` is what the lines of the same document already sent to each location (location, product).
   */
  async resolve(
    db: Db,
    companyId: string,
    locationId: string,
    product: { id: string; categoryId: string | null },
    quantity: Prisma.Decimal = new Prisma.Decimal(0),
    pending: Map<string, Map<string, Prisma.Decimal>> = new Map(),
  ): Promise<string | null> {
    const rules = await db.putawayRule.findMany({ where: { companyId, isActive: true }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] });
    if (rules.length === 0) return null;
    const chain = await this.ancestry(db, companyId, locationId);
    // The category of the product and the ones above it: the closest category wins
    const categoryChain: string[] = [];
    if (product.categoryId) {
      const categories = await db.productCategory.findMany({ where: { companyId }, select: { id: true, parentId: true } });
      const byId = new Map(categories.map((c) => [c.id, c.parentId]));
      for (let id: string | null | undefined = product.categoryId; id && categoryChain.length < 12 && !categoryChain.includes(id); id = byId.get(id)) categoryChain.push(id);
    }
    // The rules that apply, best first: closest location, then product, category (closest), any product; each by sequence
    const candidates: string[] = [];
    for (const loc of chain) {
      const here = rules.filter((r) => r.locationInId === loc);
      candidates.push(...here.filter((r) => r.productId === product.id).map((r) => r.locationOutId));
      for (const cat of categoryChain) candidates.push(...here.filter((r) => r.categoryId === cat && !r.productId).map((r) => r.locationOutId));
      candidates.push(...here.filter((r) => !r.productId && !r.categoryId).map((r) => r.locationOutId));
    }
    for (const out of Array.from(new Set(candidates))) {
      if (await this.fits(db, companyId, out, product.id, quantity, pending)) {
        const at = pending.get(out) ?? new Map<string, Prisma.Decimal>();
        at.set(product.id, (at.get(product.id) ?? new Prisma.Decimal(0)).add(quantity));
        pending.set(out, at);
        return out;
      }
    }
    return null;
  }

  /** Whether the storage category of a location (Odoo stock.storage.category) lets `quantity` of the product in */
  private async fits(db: Db, companyId: string, locationId: string, productId: string, quantity: Prisma.Decimal, pending: Map<string, Map<string, Prisma.Decimal>>): Promise<boolean> {
    const location = await db.stockLocation.findFirst({ where: { id: locationId, companyId }, select: { storageCategoryId: true } });
    if (!location?.storageCategoryId) return true;
    const category = await db.storageCategory.findFirst({ where: { id: location.storageCategoryId, companyId, isActive: true } });
    if (!category) return true;
    const stock = await this.stockAt(db, companyId, locationId);
    for (const [pid, qty] of pending.get(locationId) ?? []) stock.set(pid, (stock.get(pid) ?? new Prisma.Decimal(0)).add(qty));
    const others = Array.from(stock).some(([pid, qty]) => pid !== productId && qty.gt(0));
    const anything = Array.from(stock.values()).some((qty) => qty.gt(0));
    if (category.allowNewProduct === 'EMPTY' && anything) return false;
    if (category.allowNewProduct === 'SAME' && others) return false;
    const capacity = await db.storageCapacity.findUnique({ where: { storageCategoryId_productId: { storageCategoryId: category.id, productId } } });
    if (capacity && (stock.get(productId) ?? new Prisma.Decimal(0)).add(quantity).gt(capacity.quantity)) return false;
    return true;
  }

  /** What a location holds now, with the locations below it, per product (base unit) */
  private async stockAt(db: Db, companyId: string, locationId: string): Promise<Map<string, Prisma.Decimal>> {
    const ids = await this.ledger.subtreeIds(db, companyId, locationId);
    const rows = await db.$queryRaw<Array<{ productId: string; qty: Prisma.Decimal | null }>>`
      SELECT "productId", SUM(q) AS qty FROM (
        SELECT "productId", "baseQuantity" AS q FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "destinationLocationId" IN (${Prisma.join(ids)})
        UNION ALL
        SELECT "productId", -"baseQuantity" AS q FROM mod_inventory_movements WHERE "companyId" = ${companyId} AND "sourceLocationId" IN (${Prisma.join(ids)})
      ) t GROUP BY "productId"`;
    return new Map(rows.map((r) => [r.productId, new Prisma.Decimal(r.qty ?? 0)]));
  }

  /** The location and every location above it, the location first */
  private async ancestry(db: Db, companyId: string, locationId: string): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      WITH RECURSIVE up AS (
        SELECT id, "parentId", 0 AS depth FROM mod_inventory_locations WHERE id = ${locationId} AND "companyId" = ${companyId}
        UNION ALL
        SELECT p.id, p."parentId", u.depth + 1 FROM mod_inventory_locations p JOIN up u ON p.id = u."parentId"
        WHERE p."companyId" = ${companyId} AND u.depth < 8
      )
      SELECT id FROM up ORDER BY depth`;
    return rows.length > 0 ? rows.map((r) => r.id) : [locationId];
  }

  private async validate(actor: InventoryActor, locationInId: string, locationOutId: string, productId: string | null, categoryId: string | null): Promise<void> {
    if (locationInId === locationOutId) throw new BadRequestException('A putaway rule has to send the goods to another location than the one they arrive at');
    const locations = await this.prisma.stockLocation.findMany({ where: { id: { in: [locationInId, locationOutId] }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: 'INTERNAL' }, select: { id: true } });
    if (locations.length !== 2) throw new BadRequestException('Both locations must be active internal locations of this company');
    // The goods have to stay inside the location they arrive at (Odoo: the destination is a child of the location in), so a rule
    // cannot send them to somewhere that would be a way out
    const ids = await this.ledger.subtreeIds(this.prisma, actor.companyId, locationInId);
    if (!ids.includes(locationOutId)) throw new BadRequestException('The location to store at has to be inside the location the goods arrive at (a sub-location of it)');
    if (productId && !(await this.prisma.product.findFirst({ where: { id: productId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } }))) throw new BadRequestException('Product not found');
    if (categoryId && !(await this.prisma.productCategory.findFirst({ where: { id: categoryId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } }))) throw new BadRequestException('Product category not found');
  }

  private async toDtos(companyId: string, rows: Prisma.PutawayRuleGetPayload<object>[]): Promise<PutawayRuleDto[]> {
    const [locations, products, categories] = await Promise.all([
      this.prisma.stockLocation.findMany({ where: { id: { in: rows.flatMap((r) => [r.locationInId, r.locationOutId]) }, companyId }, select: { id: true, code: true, name: true } }),
      this.prisma.product.findMany({ where: { id: { in: rows.map((r) => r.productId).filter((x): x is string => Boolean(x)) }, companyId }, select: { id: true, name: true, internalReference: true } }),
      this.prisma.productCategory.findMany({ where: { id: { in: rows.map((r) => r.categoryId).filter((x): x is string => Boolean(x)) }, companyId }, select: { id: true, name: true } }),
    ]);
    return rows.map((r) => ({
      id: r.id,
      locationInId: r.locationInId,
      locationInCode: locations.find((l) => l.id === r.locationInId)?.code ?? '',
      locationOutId: r.locationOutId,
      locationOutCode: locations.find((l) => l.id === r.locationOutId)?.code ?? '',
      productId: r.productId,
      productName: products.find((p) => p.id === r.productId)?.name ?? null,
      productSku: products.find((p) => p.id === r.productId)?.internalReference ?? null,
      categoryId: r.categoryId,
      categoryName: categories.find((c) => c.id === r.categoryId)?.name ?? null,
      sequence: r.sequence,
      isActive: r.isActive,
    }));
  }
}
