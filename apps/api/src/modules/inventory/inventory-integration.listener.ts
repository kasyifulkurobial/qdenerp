import { HttpException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainEventsService, OrderLifecycleEvent, OrderOperationEvent } from '../../core/events/domain-events.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { INVENTORY_MODULE_ID } from './inventory.constants';
import { OrderKind, StockOperationsService } from './stock-operations.service';

/**
 * Reacts to Sales/Purchase lifecycle events. Sales and Purchase never import Inventory;
 * when Inventory is not installed for the tenant these handlers are no-ops.
 */
@Injectable()
export class InventoryIntegrationListener implements OnModuleInit {
  private readonly logger = new Logger(InventoryIntegrationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEventsService,
    private readonly operations: StockOperationsService,
    private readonly hooks: PostingHooksService,
  ) {}

  onModuleInit(): void {
    this.events.on('sales.order.confirmed', (e) => this.onConfirmed('sales', e));
    this.events.on('purchase.order.confirmed', (e) => this.onConfirmed('purchase', e));
    this.events.on('sales.order.cancelled', (e) => this.onCancelled('sales', e));
    this.events.on('purchase.order.cancelled', (e) => this.onCancelled('purchase', e));
    this.events.on('order.lines-updated', (e) => this.onLinesUpdated(e));

    // A line removed from a confirmed order leaves the open stock documents with it, and the cancelled ones forget it: the lines
    // of the order are deleted right after this hook and stock lines point at them (the foreign key restricts). A line that
    // already moved stock cannot be removed: Invoicing refuses it first.
    this.hooks.register('order.before-lines-update', async (tx, ctx) => {
      const removed = ctx.changes.filter((c) => c.removed).map((c) => c.lineId);
      if (removed.length === 0) return;
      const col = ctx.kind === 'sales' ? 'salesOrderLineId' : 'purchaseOrderLineId';
      const link = ctx.kind === 'sales' ? { salesOrderId: ctx.documentId } : { purchaseOrderId: ctx.documentId };
      const open = await tx.stockOperation.findMany({ where: { companyId: ctx.companyId, ...link, status: { in: ['DRAFT', 'READY'] } }, select: { id: true } });
      await tx.stockOperationLine.deleteMany({ where: { [col]: { in: removed }, operationId: { in: open.map((o) => o.id) } } });
      await tx.stockOperationLine.updateMany({ where: { [col]: { in: removed } }, data: { [col]: null } });
    });
  }

  private async onLinesUpdated(e: OrderOperationEvent): Promise<void> {
    if (!(await this.isInstalled(e.tenantId))) return;
    await this.operations.syncOpenOperationsWithOrder({ tenantId: e.tenantId, companyId: e.companyId, userId: e.userId }, e.kind, e.orderId, e.lineIds ?? []);
  }

  private async onConfirmed(kind: OrderKind, e: OrderLifecycleEvent): Promise<void> {
    if (!(await this.isInstalled(e.tenantId))) return;
    try {
      await this.operations.ensureOperationForOrder({ tenantId: e.tenantId, companyId: e.companyId, userId: e.userId }, kind, e.orderId);
    } catch (err) {
      // Typically "no active warehouse": the order stays confirmed and the user can generate the document later
      if (err instanceof HttpException) {
        this.logger.warn(`Stock document for ${kind} order ${e.orderId} was not created: ${err.message}`);
        return;
      }
      throw err;
    }
  }

  private async onCancelled(kind: OrderKind, e: OrderLifecycleEvent): Promise<void> {
    if (!(await this.isInstalled(e.tenantId))) return;
    await this.operations.cancelOpenOperationsForOrder({ tenantId: e.tenantId, companyId: e.companyId, userId: e.userId }, kind, e.orderId);
  }

  private async isInstalled(tenantId: string): Promise<boolean> {
    const inst = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId, moduleId: INVENTORY_MODULE_ID } },
      select: { status: true },
    });
    return inst?.status === 'INSTALLED';
  }
}
