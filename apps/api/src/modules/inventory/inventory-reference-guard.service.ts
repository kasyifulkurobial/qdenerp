import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

/**
 * Stock moves are expressed in a product's unit and tracking: once a product has any, those cannot change under them
 * (Odoo refuses to change the unit or tracking of a product that has stock moves). Products never imports Inventory:
 * it runs a hook and this service answers it.
 */
@Injectable()
export class InventoryReferenceGuardService implements OnModuleInit {
  constructor(private readonly hooks: PostingHooksService) {}

  onModuleInit(): void {
    this.hooks.register('product.before-structure-change', async (tx, ctx) => {
      const [moves, openLines] = await Promise.all([
        tx.stockMovement.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
        tx.stockOperationLine.count({ where: { companyId: ctx.companyId, productId: ctx.productId, operation: { status: { in: ['DRAFT', 'READY'] } } } }),
      ]);
      if (moves + openLines > 0) {
        throw new BadRequestException(
          `This product already has stock moves or open stock documents, so its ${ctx.changes.join(' and ')} cannot be changed. Archive it and create a new product instead.`,
        );
      }
    });

    this.hooks.register('uom.before-factor-change', async (tx, ctx) => {
      const [moves, lines, scraps] = await Promise.all([
        tx.stockMovement.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
        tx.stockOperationLine.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
        tx.scrapOrder.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
      ]);
      if (moves + lines + scraps > 0) {
        throw new BadRequestException('This unit is used in stock documents. Its conversion factor cannot be changed, to keep them consistent.');
      }
    });

    this.hooks.register('product.before-delete', async (tx, ctx) => {
      const [moves, opLines, scraps, lots, rules] = await Promise.all([
        tx.stockMovement.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
        tx.stockOperationLine.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
        tx.scrapOrder.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
        tx.lotSerial.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
        tx.reorderingRule.count({ where: { companyId: ctx.companyId, productId: ctx.productId } }),
      ]);
      if (moves + opLines + scraps + lots + rules > 0) {
        throw new BadRequestException(
          'This product is referenced by inventory records (stock moves, transfers, lots, scraps, or reordering rules) and cannot be deleted. Archive it instead.',
        );
      }
    });

    // Odoo 19 stock: archiving a product automatically deactivates its active reordering rules
    this.hooks.register('product.before-archive', async (tx, ctx) => {
      await tx.reorderingRule.updateMany({
        where: { tenantId: ctx.tenantId, companyId: ctx.companyId, productId: ctx.productId, isActive: true },
        data: { isActive: false },
      });
    });
  }
}
