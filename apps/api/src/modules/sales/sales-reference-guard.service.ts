import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

/** Sales documents are expressed in units: a unit used on a quotation or order line keeps its factor. */
@Injectable()
export class SalesReferenceGuardService implements OnModuleInit {
  constructor(private readonly hooks: PostingHooksService) {}

  onModuleInit(): void {
    this.hooks.register('uom.before-factor-change', async (tx, ctx) => {
      const [lines, tmplLines] = await Promise.all([
        tx.salesOrderLine.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } }),
        tx.quotationTemplateLine.count({ where: { uomId: ctx.uomId, template: { tenantId: ctx.tenantId } } }),
      ]);
      if (lines + tmplLines > 0) {
        throw new BadRequestException('This unit is used on quotations or sales orders. Its conversion factor cannot be changed.');
      }
    });

    this.hooks.register('product.before-delete', async (tx, ctx) => {
      const [lines, tmplLines] = await Promise.all([
        tx.salesOrderLine.count({ where: { tenantId: ctx.tenantId, productId: ctx.productId } }),
        tx.quotationTemplateLine.count({ where: { productId: ctx.productId, template: { tenantId: ctx.tenantId, companyId: ctx.companyId } } }),
      ]);
      if (lines + tmplLines > 0) {
        throw new BadRequestException('This product is used on quotations or sales orders and cannot be deleted. Archive it instead.');
      }
    });
  }
}
