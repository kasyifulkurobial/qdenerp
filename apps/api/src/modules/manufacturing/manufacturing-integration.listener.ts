import { HttpException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { DomainEventsService, OrderLifecycleEvent } from '../../core/events/domain-events.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { ProductionsService } from './productions.service';

const MODULE_ID = 'manufacturing';

/**
 * Make to order: a confirmed sales order for a product whose bill of materials is flagged "make to order" opens a draft
 * manufacturing order for the quantity sold. Sales never imports Manufacturing: this listens to the sales events, and
 * does nothing while the module is not installed for the tenant. One order per sales line (the origin key), so a repeated
 * event never doubles it; cancelling the sales order cancels the orders that have not started.
 */
@Injectable()
export class ManufacturingIntegrationListener implements OnModuleInit {
  private readonly logger = new Logger(ManufacturingIntegrationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEventsService,
    private readonly productions: ProductionsService,
  ) {}

  onModuleInit(): void {
    this.events.on('sales.order.confirmed', (e) => this.onConfirmed(e));
    this.events.on('sales.order.cancelled', (e) => this.onCancelled(e));
  }

  private actor(e: OrderLifecycleEvent): ModuleActor {
    return { tenantId: e.tenantId, companyId: e.companyId, userId: e.userId, can: () => true };
  }

  private async installed(tenantId: string): Promise<boolean> {
    const row = await this.prisma.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId, moduleId: MODULE_ID } }, select: { status: true } });
    return row?.status === 'INSTALLED';
  }

  private async onConfirmed(e: OrderLifecycleEvent): Promise<void> {
    if (!(await this.installed(e.tenantId))) return;
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: e.orderId, tenantId: e.tenantId, companyId: e.companyId },
      select: { documentNumber: true, warehouseId: true, lines: { where: { lineType: 'PRODUCT', isOptional: false, productId: { not: null } }, orderBy: { sequence: 'asc' }, select: { id: true, productId: true, quantity: true, uomId: true } } },
    });
    if (!order || order.lines.length === 0) return;

    const warehouse = order.warehouseId
      ? await this.prisma.warehouse.findFirst({ where: { id: order.warehouseId, tenantId: e.tenantId, companyId: e.companyId, isActive: true }, select: { stockLocationId: true } })
      : await this.prisma.warehouse.findFirst({ where: { tenantId: e.tenantId, companyId: e.companyId, isActive: true, stockLocationId: { not: null } }, orderBy: { createdAt: 'asc' }, select: { stockLocationId: true } });
    const location = warehouse?.stockLocationId;
    if (!location) {
      this.logger.warn(`Sales order ${order.documentNumber}: no active warehouse, so no manufacturing order was opened`);
      return;
    }

    for (const line of order.lines) {
      const bom = await this.prisma.mrpBom.findFirst({
        where: { tenantId: e.tenantId, companyId: e.companyId, isActive: true, type: 'NORMAL', makeToOrder: true, productId: line.productId! },
        orderBy: { createdAt: 'desc' },
        include: { uom: { select: { categoryId: true, conversionFactor: true } } },
      });
      if (!bom) continue;
      const key = `so:${e.orderId}:${line.id}`;
      if (await this.prisma.mrpProduction.count({ where: { companyId: e.companyId, originKey: key } })) continue;

      // The line may be sold in another unit than the recipe makes
      const lineUom = line.uomId ? await this.prisma.uom.findFirst({ where: { id: line.uomId }, select: { categoryId: true, conversionFactor: true } }) : null;
      if (lineUom && lineUom.categoryId !== bom.uom.categoryId) {
        this.logger.warn(`Sales order ${order.documentNumber}: the unit of a line does not match the recipe; skipped`);
        continue;
      }
      const quantity = lineUom ? line.quantity.mul(lineUom.conversionFactor).div(bom.uom.conversionFactor).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : line.quantity;
      try {
        await this.productions.create(this.actor(e), { productId: line.productId!, bomId: bom.id, quantity: Number(quantity), componentLocationId: location, finishedLocationId: location, notes: `For sales order ${order.documentNumber}` }, { label: order.documentNumber, key });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue; // created by a concurrent event
        if (err instanceof HttpException) {
          this.logger.warn(`Sales order ${order.documentNumber}: manufacturing order not created: ${err.message}`);
          continue;
        }
        throw err;
      }
    }
  }

  private async onCancelled(e: OrderLifecycleEvent): Promise<void> {
    if (!(await this.installed(e.tenantId))) return;
    const open = await this.prisma.mrpProduction.findMany({
      where: { tenantId: e.tenantId, companyId: e.companyId, originKey: { startsWith: `so:${e.orderId}:` }, status: { in: ['DRAFT', 'CONFIRMED'] } },
      select: { id: true, version: true },
    });
    for (const p of open) {
      try {
        await this.productions.cancel(this.actor(e), p.id, { version: p.version, reason: 'The sales order was cancelled' });
      } catch (err) {
        if (!(err instanceof HttpException)) throw err;
        this.logger.warn(`Manufacturing order ${p.id} was not cancelled with its sales order: ${err.message}`);
      }
    }
  }
}
