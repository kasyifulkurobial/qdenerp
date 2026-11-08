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
      const [moves, lines] = await Promise.all([
        tx.stockMovement.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
        tx.stockOperationLine.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
      ]);
      if (moves + lines > 0) {
        throw new BadRequestException('This unit is used in stock documents. Its conversion factor cannot be changed, to keep them consistent.');
      }
    });
  }
}
