import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

/**
 * What cancelling an order means for its invoices (Odoo `purchase.order.button_cancel`, `sale.order._action_cancel`).
 * Sales and Purchase never import Invoicing: they run a hook inside their cancel transaction and this service answers it.
 */
@Injectable()
export class OrderCancelGuardService implements OnModuleInit {
  constructor(private readonly hooks: PostingHooksService) {}

  onModuleInit(): void {
    // A purchase order with a posted vendor bill (or credit note) cannot be cancelled: cancel the bill first
    this.hooks.register('purchase-order.before-cancel', async (tx, ctx) => {
      const posted = await tx.invoice.findFirst({
        where: { tenantId: ctx.tenantId, companyId: ctx.companyId, purchaseOrderId: ctx.documentId, status: { notIn: ['DRAFT', 'CANCELLED'] } },
        select: { documentNumber: true },
      });
      if (posted) {
        throw new BadRequestException(
          `Unable to cancel the purchase order: cancel its related vendor bill${posted.documentNumber ? ` ${posted.documentNumber}` : ''} first.`,
        );
      }
    });

    // Cancelling a sales order cancels its draft invoices; posted ones stay (they are accounting documents)
    this.hooks.register('sales-order.before-cancel', async (tx, ctx) => {
      await tx.invoice.updateMany({
        where: { tenantId: ctx.tenantId, companyId: ctx.companyId, salesOrderId: ctx.documentId, status: 'DRAFT' },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: 'The sales order was cancelled',
          updatedById: ctx.userId ?? undefined,
          version: { increment: 1 },
        },
      });
    });
  }
}
