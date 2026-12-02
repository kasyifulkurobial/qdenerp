import { BadRequestException, ForbiddenException, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaginatedResult, StockRevaluationDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { ZERO, money } from '../invoicing/invoicing.constants';
import { lockStockOfProducts } from '../../common/sql/stock-lock';
import { LedgerService } from '../invoicing/ledger.service';
import { QueryValuationLayersDto } from './dto/inventory.dto';
import type { InventoryActor } from './stock-operations.service';

type Method = 'AVCO' | 'FIFO' | 'STANDARD';
type ProductRow = { id: string; name: string; purchasePrice: Prisma.Decimal; averageCost: Prisma.Decimal; category: { costingMethod: Method; valuationMode: 'AUTOMATED' | 'MANUAL' } | null };

/**
 * Revaluation of the stock on hand (Odoo stock_account: a new standard price revalues the stock, and a product whose costing
 * method changes carries on from what its stock is worth). The books carry the sum of the valuation layers plus earlier
 * revaluations; a revaluation brings them to what the stock is worth at the new cost and posts the difference, Dr/Cr Inventory
 * against the revaluation account. Products never imports Inventory: it runs a hook inside its own transaction and this answers.
 */
@Injectable()
export class InventoryRevaluationService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
    private readonly hooks: PostingHooksService,
  ) {}

  onModuleInit(): void {
    this.hooks.register('product.cost-changed', async (tx, ctx) => {
      const actor: InventoryActor = { tenantId: ctx.tenantId, companyId: ctx.companyId, userId: ctx.userId ?? null };
      const product = await tx.product.findFirst({
        where: { id: ctx.productId, companyId: ctx.companyId },
        select: { id: true, name: true, productType: true, purchasePrice: true, averageCost: true, category: { select: { costingMethod: true, valuationMode: true } } },
      });
      if (!product || product.productType !== 'GOODS') return;
      const previous = ctx.previousCategoryId ? await tx.productCategory.findFirst({ where: { id: ctx.previousCategoryId, companyId: ctx.companyId }, select: { costingMethod: true, valuationMode: true } }) : null;
      // No category means the default (AUTOMATED), as everywhere the valuation reads it: leaving or entering a category is a change too
      const modeBefore = previous?.valuationMode ?? 'AUTOMATED';
      const modeAfter = product.category?.valuationMode ?? 'AUTOMATED';
      if (modeBefore !== modeAfter && ctx.userId) {
        await this.assertMayChangeValuation(tx, actor);
      }
      const before: Method = previous?.costingMethod ?? 'AVCO';
      const after: Method = product.category?.costingMethod ?? 'AVCO';
      if (before !== after) {
        await this.rebase(tx, actor, product, after, 'COSTING_METHOD', `Category changed: ${before} to ${after}`);
      } else if (after === 'STANDARD' && !product.purchasePrice.eq(ctx.previousPurchasePrice)) {
        await this.rebase(tx, actor, product, after, 'STANDARD_PRICE', `Standard price ${ctx.previousPurchasePrice} to ${product.purchasePrice.toString()}`);
      }
    });

    this.hooks.register('product-category.valuation-mode-changed', async (tx, ctx) => {
      if (ctx.userId) await this.assertMayChangeValuation(tx, { tenantId: ctx.tenantId, companyId: ctx.companyId, userId: ctx.userId });
    });

    this.hooks.register('product-category.cost-method-changed', async (tx, ctx) => {
      const actor: InventoryActor = { tenantId: ctx.tenantId, companyId: ctx.companyId, userId: ctx.userId ?? null };
      const category = await tx.productCategory.findFirst({ where: { id: ctx.categoryId, companyId: ctx.companyId }, select: { costingMethod: true } });
      if (!category || category.costingMethod === ctx.previousCostingMethod) return;
      const products = await tx.product.findMany({
        where: { companyId: ctx.companyId, categoryId: ctx.categoryId, productType: 'GOODS' },
        orderBy: { id: 'asc' },
        select: { id: true, name: true, purchasePrice: true, averageCost: true, category: { select: { costingMethod: true, valuationMode: true } } },
      });
      for (const product of products) {
        await this.rebase(tx, actor, product, category.costingMethod, 'COSTING_METHOD', `Costing method of the category changed: ${ctx.previousCostingMethod} to ${category.costingMethod}`);
      }
    });
  }

  /** What the books carry for the product: its valuation layers plus the revaluations posted on top of them */
  async bookValue(db: Prisma.TransactionClient, companyId: string, productId: string): Promise<Prisma.Decimal> {
    const [layers, revaluations] = await Promise.all([
      db.stockValuationLayer.aggregate({ where: { companyId, productId }, _sum: { totalValue: true } }),
      db.stockRevaluation.aggregate({ where: { companyId, productId }, _sum: { difference: true } }),
    ]);
    return new Prisma.Decimal(layers._sum.totalValue ?? 0).add(revaluations._sum.difference ?? 0);
  }

  private async ownedOnHand(tx: Prisma.TransactionClient, companyId: string, productId: string): Promise<Prisma.Decimal> {
    const [row] = await tx.$queryRaw<Array<{ qty: Prisma.Decimal | null }>>`
      SELECT SUM(CASE WHEN d.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END)
           - SUM(CASE WHEN s.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_locations s ON s.id = m."sourceLocationId"
      JOIN mod_inventory_locations d ON d.id = m."destinationLocationId"
      WHERE m."companyId" = ${companyId} AND m."productId" = ${productId}`;
    return new Prisma.Decimal(row?.qty ?? 0);
  }

  /**
   * Bring a product's stock on hand to the cost its (new) method says. Average cost carries on from what the stock is worth (no
   * entry); standard cost and FIFO value the stock at the standard price or the open layers, and the difference is posted.
   */
  private async rebase(tx: Prisma.TransactionClient, actor: InventoryActor, product: ProductRow, method: Method, trigger: 'STANDARD_PRICE' | 'COSTING_METHOD', reason: string): Promise<void> {
    const { companyId } = actor;
    // The lock of the stock movements (one key for all of them): a price change and a stock movement of the product do not interleave.
    // The product was read before the lock, so its cost is read again now that nothing else can change it.
    await lockStockOfProducts(tx, companyId, [product.id]);
    const fresh = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { purchasePrice: true, averageCost: true } });
    product = { ...product, purchasePrice: fresh.purchasePrice, averageCost: fresh.averageCost };
    const qty = await this.ownedOnHand(tx, companyId, product.id);
    if (!qty.gt(0)) return;
    const book = await this.bookValue(tx, companyId, product.id);

    if (method === 'AVCO') {
      if (trigger === 'COSTING_METHOD' && book.gt(0)) {
        await tx.product.update({ where: { id: product.id }, data: { averageCost: book.div(qty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
      }
      return;
    }

    let target: Prisma.Decimal;
    if (method === 'STANDARD') {
      target = money(qty.mul(product.purchasePrice));
      if (trigger === 'COSTING_METHOD' && book.gt(0)) await tx.product.update({ where: { id: product.id }, data: { averageCost: book.div(qty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
    } else {
      // FIFO: the open layers are what is on hand, the newest ones first (a standard-cost layer was never drawn down)
      const layers = await tx.stockValuationLayer.findMany({ where: { companyId, productId: product.id, quantity: { gt: 0 } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      let left = qty;
      let value = ZERO;
      for (const layer of layers) {
        const remaining = Prisma.Decimal.min(layer.quantity, left);
        left = left.sub(remaining);
        value = value.add(remaining.mul(layer.unitCost));
        if (!layer.remainingQty.eq(remaining)) await tx.stockValuationLayer.update({ where: { id: layer.id }, data: { remainingQty: remaining } });
      }
      // Stock the layers do not cover (it came in without a layer) is worth the average cost
      if (left.gt(0)) value = value.add(left.mul(product.averageCost.gt(0) ? product.averageCost : product.purchasePrice));
      target = money(value);
      if (trigger === 'COSTING_METHOD' && book.gt(0)) await tx.product.update({ where: { id: product.id }, data: { averageCost: book.div(qty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
    }

    await this.record(tx, actor, product, qty, book, target, trigger, reason);
  }

  /** Switching how the stock is valued (books entries or not) is a stock-manager decision, like a costing method change */
  private async assertMayChangeValuation(tx: Prisma.TransactionClient, actor: InventoryActor) {
    if (!(await this.userMayRevalue(tx, actor))) {
      throw new ForbiddenException('Changing the valuation mode of a category, or moving a product between categories of another valuation mode, changes how stock reaches the books and needs the permission inventory.manage');
    }
  }

  /** The user holds inventory.manage (or is a system administrator) in the company */
  private async userMayRevalue(tx: Prisma.TransactionClient, actor: InventoryActor): Promise<boolean> {
    const found = await tx.membership.findFirst({
      where: {
        userId: actor.userId!,
        companyId: actor.companyId,
        isActive: true,
        roles: { some: { role: { OR: [{ code: 'system-admin' }, { permissions: { some: { permission: { code: 'inventory.manage' } } } }] } } },
      },
      select: { id: true },
    });
    return Boolean(found);
  }

  /** Store the revaluation that brings the books from `book` to `target` and post it */
  private async record(tx: Prisma.TransactionClient, actor: InventoryActor, product: ProductRow, qty: Prisma.Decimal, book: Prisma.Decimal, target: Prisma.Decimal, trigger: 'STANDARD_PRICE' | 'COSTING_METHOD' | 'MANUAL', reason: string): Promise<void> {
    const { companyId } = actor;
    const difference = money(target.sub(book));
    if (difference.abs().lt(0.01)) return;
    // Editing a product or a category posts a revaluation: it needs the authority of a manual one (inventory.manage)
    if (trigger !== 'MANUAL' && actor.userId && !(await this.userMayRevalue(tx, actor))) {
      throw new ForbiddenException('Changing the standard price or the costing method of a product with stock on hand revalues that stock in the books and needs the permission inventory.manage');
    }
    const row = await tx.stockRevaluation.create({
      data: { tenantId: actor.tenantId, companyId, productId: product.id, trigger, quantity: qty, bookValue: book, newValue: target, difference, reason: reason.slice(0, 255), createdById: actor.userId },
    });
    const journalEntryId = await this.post(tx, actor, product, row.id, difference, reason);
    if (journalEntryId) await tx.stockRevaluation.update({ where: { id: row.id }, data: { journalEntryId } });
  }

  private async post(tx: Prisma.TransactionClient, actor: InventoryActor, product: ProductRow, revaluationId: string, difference: Prisma.Decimal, reason: string): Promise<string | null> {
    if ((product.category?.valuationMode ?? 'AUTOMATED') !== 'AUTOMATED') return null;
    const installed = await tx.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId: actor.tenantId, moduleId: 'invoicing' } }, select: { status: true } });
    if (installed?.status !== 'INSTALLED') return null;
    await this.ledgerService.ensureDefaults(actor.tenantId, actor.companyId, tx);
    const [journal, inventory, revaluation] = await Promise.all([
      this.ledgerService.journalByCode(tx, actor.companyId, 'STK'),
      this.ledgerService.accountByRole(tx, actor.companyId, 'INVENTORY_ASSET'),
      this.ledgerService.accountByRole(tx, actor.companyId, 'INVENTORY_REVALUATION'),
    ]);
    const label = `Revaluasi ${product.name}: ${reason}`.slice(0, 250);
    const amount = difference.abs();
    return this.ledgerService.post(tx, {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      journalId: journal.id,
      sourceKey: `stock-revaluation:${revaluationId}`,
      date: new Date(),
      reference: `Revaluasi ${product.name}`.slice(0, 120),
      createdById: actor.userId,
      lines: difference.gt(0)
        ? [{ accountId: inventory.id, label, debit: amount }, { accountId: revaluation.id, label, credit: amount }]
        : [{ accountId: revaluation.id, label, debit: amount }, { accountId: inventory.id, label, credit: amount }],
    });
  }

  /**
   * Revalue the stock on hand of a product by hand (Odoo: the value of the stock is set to what it is worth): the books are brought to
   * `newValue`, the average cost follows. A product at standard cost changes its standard price instead, and FIFO values at its layers.
   */
  async revalueManually(actor: InventoryActor, dto: { productId: string; newValue: number; reason: string }): Promise<StockRevaluationDto> {
    const id = await this.prisma.$transaction(async (tx) => {
      // the lock first: the stock, the book value and the cost read below cannot change between these reads and the writes
      await lockStockOfProducts(tx, actor.companyId, [dto.productId]);
      const product = await tx.product.findFirst({
        where: { id: dto.productId, tenantId: actor.tenantId, companyId: actor.companyId },
        select: { id: true, name: true, productType: true, purchasePrice: true, averageCost: true, category: { select: { costingMethod: true, valuationMode: true } } },
      });
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Product not found, or it has no stock');
      if ((product.category?.costingMethod ?? 'AVCO') !== 'AVCO') throw new BadRequestException('Only a product at average cost is revalued by hand: change the standard price of a standard-cost product, a FIFO product is valued at its layers');
      const qty = await this.ownedOnHand(tx, actor.companyId, product.id);
      if (!qty.gt(0)) throw new BadRequestException('There is no stock on hand to revalue');
      const target = money(new Prisma.Decimal(dto.newValue));
      const book = await this.bookValue(tx, actor.companyId, product.id);
      if (money(target.sub(book)).abs().lt(0.01)) throw new BadRequestException('The stock is already worth that value');
      await tx.product.update({ where: { id: product.id }, data: { averageCost: target.div(qty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
      await this.record(tx, actor, product, qty, book, target, 'MANUAL', dto.reason.trim());
      const row = await tx.stockRevaluation.findFirstOrThrow({ where: { productId: product.id, companyId: actor.companyId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
      return row.id;
    }, { timeout: 30000, maxWait: 10000 });
    const page = await this.list(actor, { productId: dto.productId, page: 1, limit: 50 } as QueryValuationLayersDto);
    return page.items.find((r) => r.id === id)!;
  }

  async list(actor: InventoryActor, q: QueryValuationLayersDto): Promise<PaginatedResult<StockRevaluationDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const search = q.search?.trim();
    const products = search
      ? await this.prisma.product.findMany({ where: { companyId: actor.companyId, OR: [{ name: { contains: search, mode: 'insensitive' } }, { internalReference: { contains: search, mode: 'insensitive' } }] }, select: { id: true } })
      : null;
    const where: Prisma.StockRevaluationWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.productId ? { productId: q.productId } : {}),
      ...(products ? { productId: { in: products.map((p) => p.id) } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockRevaluation.count({ where }),
      this.prisma.stockRevaluation.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    const [productRows, entries] = await Promise.all([
      this.prisma.product.findMany({ where: { id: { in: rows.map((r) => r.productId) } }, select: { id: true, name: true, internalReference: true } }),
      this.prisma.journalEntry.findMany({ where: { id: { in: rows.map((r) => r.journalEntryId).filter((x): x is string => Boolean(x)) } }, select: { id: true, entryNumber: true } }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        productId: r.productId,
        productName: productRows.find((p) => p.id === r.productId)?.name ?? '',
        productSku: productRows.find((p) => p.id === r.productId)?.internalReference ?? null,
        trigger: r.trigger as StockRevaluationDto['trigger'],
        quantity: r.quantity.toString(),
        bookValue: r.bookValue.toFixed(2),
        newValue: r.newValue.toFixed(2),
        difference: r.difference.toFixed(2),
        reason: r.reason,
        journalEntryId: r.journalEntryId,
        journalEntryNumber: entries.find((e) => e.id === r.journalEntryId)?.entryNumber ?? null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }
}
