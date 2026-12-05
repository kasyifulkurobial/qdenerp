import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

/** Purchase documents are expressed in units: a unit used on an order line or a vendor price keeps its factor. */
@Injectable()
export class PurchaseReferenceGuardService implements OnModuleInit {
  constructor(private readonly hooks: PostingHooksService) {}

  onModuleInit(): void {
    this.hooks.register('uom.before-factor-change', async (tx, ctx) => {
      const [lines, prices] = await Promise.all([
        tx.purchaseOrderLine.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
        tx.vendorProductPrice.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
      ]);
      if (lines + prices > 0) {
        throw new BadRequestException('This unit is used on purchase orders or vendor prices. Its conversion factor cannot be changed.');
      }
    });

    this.hooks.register('product.before-delete', async (tx, ctx) => {
      const [lines, prices] = await Promise.all([
        tx.purchaseOrderLine.count({ where: { tenantId: ctx.tenantId, productId: ctx.productId } }),
        tx.vendorProductPrice.count({ where: { tenantId: ctx.tenantId, companyId: ctx.companyId, productId: ctx.productId } }),
      ]);
      if (lines + prices > 0) {
        throw new BadRequestException('This product is used on purchase orders or vendor pricelists and cannot be deleted. Archive it instead.');
      }
    });
  }
}
