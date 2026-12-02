import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PriceListDto as PriceListContract, ResolvedPriceDto, RetailCatalogItemDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { PriceQuery, PriceResolverService, ResolvedPrice } from '../../core/events/price-resolver.service';
import { isModuleInstalled, type ModuleActor } from '../../core/modules/module-active.guard';
import { money } from '../invoicing/invoicing.constants';
import { StockLedgerRepository } from '../inventory/stock-ledger.repository';
import { variantValues } from '../products/product-variants.service';
import { localDay } from '../../common/module-support';
import { PriceListDto, RetailCatalogQueryDto } from './dto/retail.dto';

type Db = Prisma.TransactionClient | PrismaService;
export const RETAIL_MODULE_ID = 'retail';

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Retail price lists and the retail catalog. Precedence (deterministic):
 *  1. lists active and in effect on the business day (WIB);
 *  2. a list scoped to the asking register before company-wide lists, then higher priority;
 *     equal scope + priority + overlapping dates is rejected when saving, so there is never a tie;
 *  3. inside a list, a product item before a template item;
 *  4. fixed price as is, discount off the master sale price (2 dp, half-up); no match = master price.
 */
@Injectable()
export class RetailService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly resolver: PriceResolverService,
    private readonly stock: StockLedgerRepository,
  ) {}

  onModuleInit(): void {
    this.resolver.register((db, q) => this.resolve(db, q));
  }

  async resolve(db: Db, q: PriceQuery): Promise<Map<string, ResolvedPrice>> {
    const result = new Map<string, ResolvedPrice>();
    if (q.productIds.length === 0 || !(await isModuleInstalled(db, q.tenantId, RETAIL_MODULE_ID))) return result;
    const today = day(localDay(q.at));
    const lists = await db.priceList.findMany({
      where: {
        tenantId: q.tenantId,
        companyId: q.companyId,
        isActive: true,
        OR: [{ registerId: null }, ...(q.registerId ? [{ registerId: q.registerId }] : [])],
        AND: [{ OR: [{ startDate: null }, { startDate: { lte: today } }] }, { OR: [{ endDate: null }, { endDate: { gte: today } }] }],
      },
      include: { items: true },
    });
    if (lists.length === 0) return result;
    lists.sort((a, b) => Number(Boolean(b.registerId)) - Number(Boolean(a.registerId)) || b.priority - a.priority || a.name.localeCompare(b.name));
    const products = await db.product.findMany({ where: { id: { in: q.productIds }, companyId: q.companyId }, select: { id: true, templateId: true, salePrice: true } });
    for (const p of products) {
      for (const list of lists) {
        const item = list.items.find((i) => i.productId === p.id) ?? (p.templateId ? list.items.find((i) => i.templateId === p.templateId) : undefined);
        if (!item) continue;
        // A minimum quantity is a condition of the price: below it the next list, or the master price, applies
        if (item.minQuantity.gt(q.quantities?.get(p.id) ?? 1)) continue;
        const level = item.productId ? 'PRODUCT' : 'TEMPLATE';
        const price = item.fixedPrice ?? money(p.salePrice.mul(new Prisma.Decimal(100).sub(item.discountPercent!)).div(100));
        result.set(p.id, { price, priceListId: list.id, priceListName: list.name, rule: `${level}_${item.fixedPrice ? 'FIXED' : 'DISCOUNT'}` as ResolvedPrice['rule'] });
        break;
      }
    }
    return result;
  }

  // -------------------------------------------------------------
  // PRICE LISTS
  // -------------------------------------------------------------

  async priceLists(actor: ModuleActor): Promise<PriceListContract[]> {
    const rows = await this.prisma.priceList.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { register: { select: { name: true } }, _count: { select: { items: true } } },
      orderBy: [{ isActive: 'desc' }, { priority: 'desc' }, { name: 'asc' }],
    });
    return rows.map((l) => this.toListDto(l, l._count.items));
  }

  async priceList(actor: ModuleActor, id: string): Promise<PriceListContract> {
    const l = await this.prisma.priceList.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { register: { select: { name: true } }, items: { include: { product: { select: { name: true } }, template: { select: { name: true } } } } },
    });
    if (!l) throw new NotFoundException('Price list not found');
    return {
      ...this.toListDto(l, l.items.length),
      items: l.items.map((i: any) => ({
        id: i.id,
        productId: i.productId,
        productName: i.product?.name ?? null,
        templateId: i.templateId,
        templateName: i.template?.name ?? null,
        minQuantity: Number(i.minQuantity ?? 1),
        fixedPrice: i.fixedPrice?.toFixed(2) ?? null,
        discountPercent: i.discountPercent?.toFixed(2) ?? null,
      })),
    };
  }

  private toListDto(l: Prisma.PriceListGetPayload<{ include: { register: { select: { name: true } } } }>, itemCount: number): PriceListContract {
    return {
      id: l.id,
      name: l.name,
      currencyCode: l.currencyCode,
      registerId: l.registerId,
      registerName: l.register?.name ?? null,
      priority: l.priority,
      startDate: isoDay(l.startDate),
      endDate: isoDay(l.endDate),
      isActive: l.isActive,
      version: l.version,
      itemCount,
    };
  }

  async savePriceList(actor: ModuleActor, id: string | null, dto: PriceListDto): Promise<PriceListContract> {
    const startDate = dto.startDate ? day(dto.startDate) : null;
    const endDate = dto.endDate ? day(dto.endDate) : null;
    if (startDate && endDate && endDate < startDate) throw new BadRequestException('The end date cannot be before the start date');
    if (dto.registerId) {
      const reg = await this.prisma.posRegister.findFirst({ where: { id: dto.registerId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
      if (!reg) throw new BadRequestException('The register was not found in this company');
    }
    const items = await this.validateItems(actor, dto);

    const saved = await this.prisma.$transaction(async (tx) => {
      if (id) {
        const current = await tx.priceList.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
        if (!current) throw new NotFoundException('Price list not found');
        if (dto.version !== undefined && dto.version !== current.version) throw new ConflictException('The price list was changed by another user. Reload and try again.');
      }
      // Lock the company's price lists so two saves cannot create an ambiguous pair at the same time
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pricelists:${actor.companyId}`}, 0))::text AS locked`;
      if (dto.isActive) await this.assertUnambiguous(tx, actor, id, dto.registerId ?? null, dto.priority, startDate, endDate);
      const data = { name: dto.name.trim(), registerId: dto.registerId ?? null, priority: dto.priority, startDate, endDate, isActive: dto.isActive };
      try {
        if (id) {
          await tx.priceListItem.deleteMany({ where: { priceListId: id } });
          return tx.priceList.update({ where: { id }, data: { ...data, version: { increment: 1 }, items: { create: items } } });
        }
        return tx.priceList.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId, createdById: actor.userId, items: { create: items } } });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Price list "${dto.name.trim()}" already exists`);
        throw err;
      }
    });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: id ? 'retail.pricelist.updated' : 'retail.pricelist.created', entity: 'PriceList', entityId: saved.id, payload: { name: saved.name, priority: saved.priority, items: items.length, isActive: saved.isActive } });
    return this.priceList(actor, saved.id);
  }

  private async validateItems(actor: ModuleActor, dto: PriceListDto) {
    const productIds = dto.items.map((i) => i.productId).filter((v): v is string => Boolean(v));
    const templateIds = dto.items.map((i) => i.templateId).filter((v): v is string => Boolean(v));
    if (new Set(productIds).size !== productIds.length || new Set(templateIds).size !== templateIds.length) {
      throw new BadRequestException('The same product or template is listed more than once');
    }
    const [products, templates] = await Promise.all([
      this.prisma.product.count({ where: { id: { in: productIds }, tenantId: actor.tenantId, companyId: actor.companyId } }),
      this.prisma.productTemplate.count({ where: { id: { in: templateIds }, tenantId: actor.tenantId, companyId: actor.companyId } }),
    ]);
    if (products !== productIds.length || templates !== templateIds.length) throw new BadRequestException('The product or template was not found in this company');
    return dto.items.map((i) => {
      if (Boolean(i.productId) === Boolean(i.templateId)) throw new BadRequestException('Every line must choose one product or one template');
      const fixed = i.fixedPrice !== undefined && i.fixedPrice !== null;
      const discount = i.discountPercent !== undefined && i.discountPercent !== null;
      if (fixed === discount) throw new BadRequestException('Every line must have a fixed price or a discount, not both');
      return {
        productId: i.productId ?? null,
        templateId: i.templateId ?? null,
        minQuantity: new Prisma.Decimal(Math.max(0.0001, Number(i.minQuantity) || 1)),
        fixedPrice: fixed ? new Prisma.Decimal(i.fixedPrice!) : null,
        discountPercent: discount ? new Prisma.Decimal(i.discountPercent!) : null,
      };
    });
  }

  /** Two active lists with the same scope and priority whose dates overlap would make the winner arbitrary. */
  private async assertUnambiguous(tx: Prisma.TransactionClient, actor: ModuleActor, id: string | null, registerId: string | null, priority: number, start: Date | null, end: Date | null) {
    const clash = await tx.priceList.findFirst({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        isActive: true,
        registerId,
        priority,
        ...(id ? { id: { not: id } } : {}),
        AND: [
          ...(end ? [{ OR: [{ startDate: null }, { startDate: { lte: end } }] }] : []),
          ...(start ? [{ OR: [{ endDate: null }, { endDate: { gte: start } }] }] : []),
        ],
      },
      select: { name: true },
    });
    if (clash) {
      throw new ConflictException(`Conflicts with price list "${clash.name}": same register scope and priority with an overlapping period. Change the priority or the period.`);
    }
  }

  // -------------------------------------------------------------
  // CATALOG
  // -------------------------------------------------------------

  async catalog(actor: ModuleActor, q: RetailCatalogQueryDto): Promise<RetailCatalogItemDto[]> {
    const term = q.search?.trim();
    const products = await this.prisma.product.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        isActive: true,
        canBeSold: true,
        ...(q.templateId ? { templateId: q.templateId } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { internalReference: { contains: term, mode: 'insensitive' } }, { barcode: term }] } : {}),
      },
      include: {
        category: { select: { name: true } },
        template: { select: { name: true } },
        variantValues: { include: { attributeValue: { include: { attribute: { select: { id: true, name: true, sequence: true } } } } } },
      },
      orderBy: [{ name: 'asc' }],
      take: 100,
    });
    return this.toCatalog(actor, products, q.registerId ?? null);
  }

  async lookup(actor: ModuleActor, code: string, registerId: string | null): Promise<RetailCatalogItemDto> {
    const value = code.trim();
    const matches = await this.prisma.product.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, OR: [{ barcode: value }, { internalReference: value }] },
      include: {
        category: { select: { name: true } },
        template: { select: { name: true } },
        variantValues: { include: { attributeValue: { include: { attribute: { select: { id: true, name: true, sequence: true } } } } } },
      },
      take: 2,
    });
    if (matches.length === 0) throw new NotFoundException(`No product with barcode/SKU "${value}"`);
    if (matches.length > 1) throw new ConflictException(`Code "${value}" matches more than one product`);
    return (await this.toCatalog(actor, matches, registerId))[0]!;
  }

  async pricePreview(actor: ModuleActor, productId: string, registerId: string | null): Promise<ResolvedPriceDto> {
    const p = await this.prisma.product.findFirst({ where: { id: productId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, salePrice: true } });
    if (!p) throw new NotFoundException('Product not found');
    const r = (await this.resolve(this.prisma, { tenantId: actor.tenantId, companyId: actor.companyId, registerId, productIds: [p.id], at: new Date() })).get(p.id);
    return { productId: p.id, basePrice: p.salePrice.toFixed(2), price: (r?.price ?? p.salePrice).toFixed(2), priceListId: r?.priceListId ?? null, priceListName: r?.priceListName ?? null, rule: r?.rule ?? 'MASTER' };
  }

  private async toCatalog(
    actor: ModuleActor,
    products: Array<Prisma.ProductGetPayload<{ include: { category: { select: { name: true } }; template: { select: { name: true } }; variantValues: { include: { attributeValue: { include: { attribute: { select: { id: true; name: true; sequence: true } } } } } } } }>>,
    registerId: string | null,
  ): Promise<RetailCatalogItemDto[]> {
    const ids = products.map((p) => p.id);
    const [prices, onHand] = await Promise.all([
      this.resolve(this.prisma, { tenantId: actor.tenantId, companyId: actor.companyId, registerId, productIds: ids, at: new Date() }),
      this.stock.onHandTotals(this.prisma, actor.companyId, products.filter((p) => p.productType === 'GOODS').map((p) => p.id)),
    ]);
    return products.map((p) => {
      const r = prices.get(p.id);
      const values = variantValues(p);
      return {
        productId: p.id,
        name: p.name,
        sku: p.internalReference,
        barcode: p.barcode,
        templateId: p.templateId,
        templateName: p.template?.name ?? null,
        variantLabel: values.length ? values.map((v) => v.valueName).join(' / ') : null,
        categoryName: p.category?.name ?? null,
        basePrice: p.salePrice.toFixed(2),
        price: (r?.price ?? p.salePrice).toFixed(2),
        priceListName: r?.priceListName ?? null,
        onHand: p.productType === 'GOODS' ? (onHand.get(p.id) ?? new Prisma.Decimal(0)).toFixed(4) : null,
      };
    });
  }
}
