import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainEventsService, OrderLifecycleEvent } from '../../core/events/domain-events.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { RestaurantService } from './restaurant.service';

/**
 * A restaurant bill paid by bank transfer or QRIS waits as a POS draft until the cashier confirms the money. POS never
 * imports Restaurant: it announces when such an order is completed or cancelled, and this closes the bill (the table is
 * released) or frees it for a new attempt, which until now needed someone to press "check payment" on the restaurant order.
 */
@Injectable()
export class RestaurantIntegrationListener implements OnModuleInit {
  private readonly logger = new Logger(RestaurantIntegrationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEventsService,
    private readonly restaurant: RestaurantService,
  ) {}

  onModuleInit(): void {
    this.events.on('pos.order.completed', (e) => this.settle(e));
    this.events.on('pos.order.cancelled', (e) => this.settle(e));
  }

  private async settle(e: OrderLifecycleEvent): Promise<void> {
    const order = await this.prisma.restaurantOrder.findFirst({
      where: { posOrderId: e.orderId, tenantId: e.tenantId, companyId: e.companyId, status: 'OPEN' },
      select: { id: true },
    });
    if (!order) return;
    const actor: ModuleActor = { tenantId: e.tenantId, companyId: e.companyId, userId: e.userId, can: () => true };
    await this.restaurant.settle(actor, order.id);
    this.logger.log(`Restaurant order ${order.id} settled after POS order ${e.orderId}`);
  }
}
