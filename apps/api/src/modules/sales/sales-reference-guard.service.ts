import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

/** Sales documents are expressed in units: a unit used on a quotation or order line keeps its factor. */
@Injectable()
export class SalesReferenceGuardService implements OnModuleInit {
  constructor(private readonly hooks: PostingHooksService) {}

  onModuleInit(): void {
    this.hooks.register('uom.before-factor-change', async (tx, ctx) => {
      const lines = await tx.salesOrderLine.count({ where: { tenantId: ctx.tenantId, uomId: ctx.uomId } });
      if (lines > 0) {
        throw new BadRequestException('This unit is used on quotations or sales orders. Its conversion factor cannot be changed.');
      }
    });
  }
}
