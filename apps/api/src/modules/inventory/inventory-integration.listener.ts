import { HttpException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainEventsService, OrderLifecycleEvent } from '../../core/events/domain-events.service';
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
  ) {}

  onModuleInit(): void {
    this.events.on('sales.order.confirmed', (e) => this.onConfirmed('sales', e));
    this.events.on('purchase.order.confirmed', (e) => this.onConfirmed('purchase', e));
    this.events.on('sales.order.cancelled', (e) => this.onCancelled('sales', e));
    this.events.on('purchase.order.cancelled', (e) => this.onCancelled('purchase', e));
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
