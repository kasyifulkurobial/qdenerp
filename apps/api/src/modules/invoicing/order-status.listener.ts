import { Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainEventsService, OrderLifecycleEvent, OrderOperationEvent } from '../../core/events/domain-events.service';
import { OrderQuantitiesService } from './order-quantities.service';

/**
 * Keeps the billing and receipt status of orders in step with what happens outside Invoicing: a purchase order that is confirmed
 * or cancelled, and a delivery or receipt that Inventory validates (quantities received change the receipt status of a purchase
 * order, what was delivered can turn a fully invoiced sales order into an upsell). Invoice events refresh the status themselves,
 * in their own transaction.
 */
@Injectable()
export class OrderStatusListener implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(OrderStatusListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEventsService,
    private readonly quantities: OrderQuantitiesService,
  ) {}

  onModuleInit(): void {
    this.events.on('sales.order.confirmed', (e) => this.onSalesConfirmed(e));
    this.events.on('purchase.order.confirmed', (e) => this.onPurchaseChanged(e));
    this.events.on('purchase.order.cancelled', (e) => this.onPurchaseChanged(e));
    this.events.on('inventory.order-operation.validated', (e) => this.onOperationValidated(e));
    // The total or the quantities of the order changed: what is left to invoice and to receive changes with them
    this.events.on('order.lines-updated', (e) => this.onOperationValidated(e));
  }

  /** Confirmed purchase orders from before the statuses existed carry none: they are worked out once at start-up */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const legacy = await this.prisma.purchaseOrder.findMany({ where: { status: 'CONFIRMED', invoiceStatus: 'NOTHING', receiptStatus: 'NOTHING' }, select: { id: true }, take: 1000 });
      for (const order of legacy) await this.quantities.refreshPurchaseStatus(this.prisma, order.id);
      if (legacy.length > 0) this.logger.log(`Purchase order statuses worked out for ${legacy.length} confirmed order(s)`);
    } catch (err: any) {
      this.logger.warn(`Purchase order statuses were not worked out at start-up: ${err?.message}`);
    }
  }

  private async onSalesConfirmed(e: OrderLifecycleEvent): Promise<void> {
    await this.prisma.$transaction((tx) => this.quantities.refreshSalesInvoiceStatus(tx, e.orderId));
  }

  private async onPurchaseChanged(e: OrderLifecycleEvent): Promise<void> {
    await this.quantities.refreshPurchaseStatus(this.prisma, e.orderId);
  }

  private async onOperationValidated(e: OrderOperationEvent): Promise<void> {
    if (e.kind === 'purchase') {
      await this.quantities.refreshPurchaseStatus(this.prisma, e.orderId);
    } else {
      await this.prisma.$transaction((tx) => this.quantities.refreshSalesInvoiceStatus(tx, e.orderId));
    }
  }
}
