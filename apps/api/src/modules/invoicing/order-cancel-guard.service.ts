import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { OrderQuantitiesService } from './order-quantities.service';
import { ZERO } from './invoicing.constants';

/**
 * What cancelling an order means for its invoices (Odoo `purchase.order.button_cancel`, `sale.order._action_cancel`).
 * Sales and Purchase never import Invoicing: they run a hook inside their cancel transaction and this service answers it.
 */
@Injectable()
export class OrderCancelGuardService implements OnModuleInit {
  constructor(
    private readonly hooks: PostingHooksService,
    private readonly quantities: OrderQuantitiesService,
  ) {}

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

    // Editing the lines of a confirmed order: nothing goes below what was delivered, received or invoiced already, a line that
    // already moved or was billed stays, and the product, unit or price of an invoiced line is not rewritten
    this.hooks.register('order.before-lines-update', async (tx, ctx) => {
      const lines = await this.quantities.orderLines(tx, ctx.kind, ctx.documentId);
      const invoiced = await this.quantities.invoicedQuantities(tx, ctx.kind, ctx.changes.map((c) => c.lineId), ['DRAFT', 'POSTED']);
      const tenant = ctx.tenantId;
      const shipped = (await this.quantities.inventoryInstalled(tx, tenant)) ? await this.quantities.shippedQuantities(tx, ctx.kind, lines) : new Map();
      const verb = ctx.kind === 'sales' ? 'delivered' : 'received';
      for (const change of ctx.changes) {
        const billed = invoiced.get(change.lineId) ?? ZERO;
        const moved = shipped.get(change.lineId) ?? ZERO;
        if (billed.lte(0) && moved.lte(0)) continue;
        const floor = billed.gt(moved) ? billed : moved;
        const what = moved.gt(billed) ? verb : 'invoiced';
        const name = change.productName;
        if (change.removed) {
          throw new BadRequestException(`"${name}" cannot be removed: ${floor.toString()} of it is already ${what}`);
        }
        if (change.newQuantity !== null && floor.gt(change.newQuantity)) {
          throw new BadRequestException(`The quantity of "${name}" cannot go below ${floor.toString()}, which is already ${what}`);
        }
        if (change.productChanged) throw new BadRequestException(`The product or unit of "${name}" cannot change: it is already ${what}`);
        if (change.priceChanged && billed.gt(0)) throw new BadRequestException(`The price of "${name}" cannot change: it is already invoiced`);
      }
      // The lines of the order are deleted right after this hook and invoice lines point at them: the ones of cancelled invoices let go
      const removed = ctx.changes.filter((c) => c.removed).map((c) => c.lineId);
      if (removed.length > 0) {
        const col = ctx.kind === 'sales' ? 'salesOrderLineId' : 'purchaseOrderLineId';
        await tx.invoiceLine.updateMany({ where: { [col]: { in: removed } }, data: { [col]: null } });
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

    // Invoice lines reference units and products: prevent changing a unit factor or deleting a product already billed
    this.hooks.register('uom.before-factor-change', async (tx, ctx) => {
      const lines = await tx.invoiceLine.count({ where: { uomId: ctx.uomId, invoice: { tenantId: ctx.tenantId } } });
      if (lines > 0) {
        throw new BadRequestException('This unit is used on customer invoices or vendor bills. Its conversion factor cannot be changed.');
      }
    });

    this.hooks.register('product.before-delete', async (tx, ctx) => {
      const lines = await tx.invoiceLine.count({
        where: { productId: ctx.productId, invoice: { tenantId: ctx.tenantId, companyId: ctx.companyId } },
      });
      if (lines > 0) {
        throw new BadRequestException('This product is used on customer invoices or vendor bills and cannot be deleted. Archive it instead.');
      }
    });
  }
}
