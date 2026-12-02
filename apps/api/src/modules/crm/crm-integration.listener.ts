import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { DomainEventsService, OrderLifecycleEvent } from '../../core/events/domain-events.service';

/**
 * Odoo sale_crm: confirming a quotation that was made from an opportunity raises the expected revenue of the opportunity to
 * the untaxed amount of the order when the order is worth more. Sales never imports CRM (it only keeps the opportunity id);
 * this listens to the sales event and does nothing while CRM is not installed for the tenant.
 */
@Injectable()
export class CrmIntegrationListener implements OnModuleInit {
  private readonly logger = new Logger(CrmIntegrationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEventsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.events.on('sales.order.confirmed', (e) => this.onOrderConfirmed(e));
  }

  private async onOrderConfirmed(e: OrderLifecycleEvent): Promise<void> {
    const installed = await this.prisma.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId: e.tenantId, moduleId: 'crm' } }, select: { status: true } });
    if (installed?.status !== 'INSTALLED') return;

    const order = await this.prisma.salesOrder.findFirst({
      where: { id: e.orderId, tenantId: e.tenantId, companyId: e.companyId },
      select: { documentNumber: true, opportunityId: true, totalAmount: true, taxTotal: true },
    });
    if (!order?.opportunityId) return;

    // The order total carries the tax: the untaxed amount is what the opportunity is compared with
    const untaxed = order.totalAmount.sub(order.taxTotal);
    // One conditional update: two orders confirmed at once keep the larger amount
    const raised = await this.prisma.crmRecord.updateMany({
      where: { id: order.opportunityId, tenantId: e.tenantId, companyId: e.companyId, recordType: 'OPPORTUNITY', expectedRevenue: { lt: untaxed } },
      data: { expectedRevenue: untaxed },
    });
    if (raised.count === 0) return;
    await this.audit.log({
      tenantId: e.tenantId,
      companyId: e.companyId,
      userId: e.userId,
      action: 'CRM_OPPORTUNITY_REVENUE_UPDATED',
      entity: 'CrmRecord',
      entityId: order.opportunityId,
      payload: { salesOrder: order.documentNumber, expectedRevenue: new Prisma.Decimal(untaxed).toString() },
    });
    this.logger.log(`Opportunity ${order.opportunityId}: expected revenue raised to ${untaxed.toString()} by ${order.documentNumber}`);
  }
}
