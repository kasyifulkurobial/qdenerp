import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { OrderInvoicingService } from '../invoicing/order-invoicing.service';
import {
  calculateMrr,
  computeNextInvoiceDate,
  type BillingPeriodUnit,
  type SubscriptionState,
  type SubscriptionListItemDto,
  type SubscriptionSummaryKpiDto,
  type ProcessRecurringInvoicesResultDto,
} from '@nusa-erp/core-manifest';
import {
  CreateSubscriptionPlanDto,
  UpdateSubscriptionPlanDto,
  CreateSubscriptionCloseReasonDto,
  UpdateSubscriptionCloseReasonDto,
  QuerySubscriptionsDto,
  CloseSubscriptionDto,
  UpdateSubscriptionSettingsDto,
} from './dto/subscriptions.dto';

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orderInvoicingService: OrderInvoicingService,
  ) {}

  // ---------------------------------------------------------------------------
  // 1. SUBSCRIPTION PLANS
  // ---------------------------------------------------------------------------

  async getPlans(tenantId: string, companyId: string) {
    let plans = await this.prisma.subscriptionPlan.findMany({
      where: { tenantId, companyId },
      orderBy: { sequence: 'asc' },
      include: {
        _count: {
          select: { salesOrders: true },
        },
      },
    });

    if (plans.length === 0) {
      await this.seedDefaultPlans(tenantId, companyId);
      plans = await this.prisma.subscriptionPlan.findMany({
        where: { tenantId, companyId },
        orderBy: { sequence: 'asc' },
        include: {
          _count: {
            select: { salesOrders: true },
          },
        },
      });
    }

    return plans.map((p) => ({
      id: p.id,
      companyId: p.companyId,
      name: p.name,
      billingPeriodValue: p.billingPeriodValue,
      billingPeriodUnit: p.billingPeriodUnit as BillingPeriodUnit,
      autoCloseLimit: p.autoCloseLimit,
      sequence: p.sequence,
      isActive: p.isActive,
      subscriptionsCount: p._count.salesOrders,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  async createPlan(tenantId: string, companyId: string, dto: CreateSubscriptionPlanDto) {
    const existing = await this.prisma.subscriptionPlan.findFirst({
      where: { companyId, name: dto.name },
    });
    if (existing) {
      throw new ConflictException(`Subscription plan "${dto.name}" already exists`);
    }

    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        tenantId,
        companyId,
        name: dto.name,
        billingPeriodValue: dto.billingPeriodValue || 1,
        billingPeriodUnit: (dto.billingPeriodUnit || 'MONTH') as any,
        autoCloseLimit: dto.autoCloseLimit ?? 15,
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive !== undefined ? dto.isActive : true,
      },
    });

    return plan;
  }

  async updatePlan(tenantId: string, companyId: string, id: string, dto: UpdateSubscriptionPlanDto) {
    const existing = await this.prisma.subscriptionPlan.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Subscription plan not found`);
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        name: dto.name !== undefined ? dto.name : undefined,
        billingPeriodValue: dto.billingPeriodValue !== undefined ? dto.billingPeriodValue : undefined,
        billingPeriodUnit: dto.billingPeriodUnit !== undefined ? (dto.billingPeriodUnit as any) : undefined,
        autoCloseLimit: dto.autoCloseLimit !== undefined ? dto.autoCloseLimit : undefined,
        sequence: dto.sequence !== undefined ? dto.sequence : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
      },
    });

    return updated;
  }

  async deletePlan(tenantId: string, companyId: string, id: string) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id, tenantId, companyId },
      include: { _count: { select: { salesOrders: true } } },
    });
    if (!plan) throw new NotFoundException(`Subscription plan not found`);

    if (plan._count.salesOrders > 0) {
      throw new BadRequestException(
        `Cannot delete plan "${plan.name}" because it is used by ${plan._count.salesOrders} subscription(s). Archive it instead.`,
      );
    }

    await this.prisma.subscriptionPlan.delete({ where: { id } });
    return { success: true };
  }

  private async seedDefaultPlans(tenantId: string, companyId: string) {
    const defaults = [
      { name: 'Bulanan (1 Bulan)', billingPeriodValue: 1, billingPeriodUnit: 'MONTH' as const, autoCloseLimit: 15, sequence: 10 },
      { name: 'Triwulanan (3 Bulan)', billingPeriodValue: 3, billingPeriodUnit: 'MONTH' as const, autoCloseLimit: 15, sequence: 20 },
      { name: 'Tahunan (12 Bulan)', billingPeriodValue: 1, billingPeriodUnit: 'YEAR' as const, autoCloseLimit: 30, sequence: 30 },
    ];

    for (const item of defaults) {
      await this.prisma.subscriptionPlan.create({
        data: {
          tenantId,
          companyId,
          name: item.name,
          billingPeriodValue: item.billingPeriodValue,
          billingPeriodUnit: item.billingPeriodUnit,
          autoCloseLimit: item.autoCloseLimit,
          sequence: item.sequence,
          isActive: true,
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. SUBSCRIPTION CLOSE REASONS
  // ---------------------------------------------------------------------------

  async getCloseReasons(tenantId: string, companyId: string) {
    let reasons = await this.prisma.subscriptionCloseReason.findMany({
      where: { tenantId, companyId },
      orderBy: { sequence: 'asc' },
    });

    if (reasons.length === 0) {
      await this.seedDefaultCloseReasons(tenantId, companyId);
      reasons = await this.prisma.subscriptionCloseReason.findMany({
        where: { tenantId, companyId },
        orderBy: { sequence: 'asc' },
      });
    }

    return reasons.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      name: r.name,
      sequence: r.sequence,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async createCloseReason(tenantId: string, companyId: string, dto: CreateSubscriptionCloseReasonDto) {
    const existing = await this.prisma.subscriptionCloseReason.findFirst({
      where: { companyId, name: dto.name },
    });
    if (existing) {
      throw new ConflictException(`Close reason "${dto.name}" already exists`);
    }

    return this.prisma.subscriptionCloseReason.create({
      data: {
        tenantId,
        companyId,
        name: dto.name,
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive !== undefined ? dto.isActive : true,
      },
    });
  }

  async updateCloseReason(tenantId: string, companyId: string, id: string, dto: UpdateSubscriptionCloseReasonDto) {
    const existing = await this.prisma.subscriptionCloseReason.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) throw new NotFoundException(`Close reason not found`);

    return this.prisma.subscriptionCloseReason.update({
      where: { id },
      data: {
        name: dto.name !== undefined ? dto.name : undefined,
        sequence: dto.sequence !== undefined ? dto.sequence : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
      },
    });
  }

  async deleteCloseReason(tenantId: string, companyId: string, id: string) {
    const reason = await this.prisma.subscriptionCloseReason.findFirst({
      where: { id, tenantId, companyId },
      include: { _count: { select: { salesOrders: true } } },
    });
    if (!reason) throw new NotFoundException(`Close reason not found`);

    if (reason._count.salesOrders > 0) {
      throw new BadRequestException(
        `Cannot delete reason "${reason.name}" because it is linked to ${reason._count.salesOrders} closed subscription(s).`,
      );
    }

    await this.prisma.subscriptionCloseReason.delete({ where: { id } });
    return { success: true };
  }

  private async seedDefaultCloseReasons(tenantId: string, companyId: string) {
    const defaults = [
      { name: 'Terlalu mahal / Penghematan anggaran', sequence: 10 },
      { name: 'Fitur kurang lengkap', sequence: 20 },
      { name: 'Pindah ke kompetitor', sequence: 30 },
      { name: 'Bisnis tutup / Berhenti beroperasi', sequence: 40 },
      { name: 'Tidak lagi dibutuhkan', sequence: 50 },
    ];

    for (const item of defaults) {
      await this.prisma.subscriptionCloseReason.create({
        data: {
          tenantId,
          companyId,
          name: item.name,
          sequence: item.sequence,
          isActive: true,
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. SUBSCRIPTIONS MANAGEMENT & KPIS
  // ---------------------------------------------------------------------------

  async findSubscriptions(tenantId: string, companyId: string, query: QuerySubscriptionsDto) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: Prisma.SalesOrderWhereInput = {
      tenantId,
      companyId,
      isSubscription: true,
    };

    const statusVal = query.status || query.subscriptionState;
    if (statusVal) {
      where.subscriptionState = statusVal as any;
    }

    if (query.planId) {
      where.subscriptionPlanId = query.planId;
    }

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.search) {
      where.OR = [
        { documentNumber: { contains: query.search, mode: 'insensitive' } },
        { customerNameSnapshot: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [total, orders] = await Promise.all([
      this.prisma.salesOrder.count({ where }),
      this.prisma.salesOrder.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          subscriptionPlan: {
            select: { name: true, billingPeriodValue: true, billingPeriodUnit: true },
          },
          salesperson: { select: { fullName: true } },
          _count: { select: { invoices: true } },
        },
      }),
    ]);

    const data: SubscriptionListItemDto[] = orders.map((o) => ({
      id: o.id,
      documentNumber: o.documentNumber,
      customerId: o.customerId,
      customerName: o.customerNameSnapshot,
      planId: o.subscriptionPlanId,
      planName: o.subscriptionPlan?.name || null,
      billingPeriodValue: o.subscriptionPlan?.billingPeriodValue || 1,
      billingPeriodUnit: (o.subscriptionPlan?.billingPeriodUnit || 'MONTH') as BillingPeriodUnit,
      subscriptionState: (o.subscriptionState || 'DRAFT') as SubscriptionState,
      subscriptionStartDate: o.subscriptionStartDate ? o.subscriptionStartDate.toISOString() : null,
      nextInvoiceDate: o.nextInvoiceDate ? o.nextInvoiceDate.toISOString() : null,
      subscriptionEndDate: o.subscriptionEndDate ? o.subscriptionEndDate.toISOString() : null,
      recurringMonthly: Number(o.recurringMonthly || 0).toFixed(2),
      totalAmount: Number(o.totalAmount || 0).toFixed(2),
      currencyCode: o.currencyCode,
      salespersonName: o.salesperson?.fullName || null,
      invoicesCount: o._count.invoices,
      createdAt: o.createdAt.toISOString(),
    }));

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getSubscriptionKpis(tenantId: string, companyId: string): Promise<SubscriptionSummaryKpiDto> {
    const whereBase: Prisma.SalesOrderWhereInput = {
      tenantId,
      companyId,
      isSubscription: true,
    };

    const [activeOrders, churnedCount, pausedCount] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where: { ...whereBase, subscriptionState: 'IN_PROGRESS' },
        select: { recurringMonthly: true },
      }),
      this.prisma.salesOrder.count({
        where: { ...whereBase, subscriptionState: 'CLOSED' },
      }),
      this.prisma.salesOrder.count({
        where: { ...whereBase, subscriptionState: 'PAUSED' },
      }),
    ]);

    const activeCount = activeOrders.length;
    const totalMrrNum = activeOrders.reduce((sum, o) => sum + Number(o.recurringMonthly || 0), 0);
    const totalArrNum = totalMrrNum * 12;

    return {
      activeSubscriptionsCount: activeCount,
      totalMrr: totalMrrNum.toFixed(2),
      totalArr: totalArrNum.toFixed(2),
      churnedSubscriptionsCount: churnedCount,
      pausedSubscriptionsCount: pausedCount,
    };
  }

  async pauseSubscription(tenantId: string, companyId: string, orderId: string, actorId?: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');

    if (order.status !== 'CONFIRMED') {
      throw new BadRequestException('Only the subscription of a confirmed order can be paused');
    }
    if (order.subscriptionState !== 'IN_PROGRESS') {
      throw new BadRequestException('Only active in-progress subscriptions can be paused');
    }

    const updated = await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: {
        subscriptionState: 'PAUSED',
        updatedById: actorId || null,
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId: actorId,
      action: 'SUBSCRIPTION_PAUSED',
      entity: 'SalesOrder',
      entityId: orderId,
      payload: { documentNumber: order.documentNumber },
    });

    return {
      success: true,
      subscriptionState: updated.subscriptionState,
      closeReasonId: updated.closeReasonId,
      closeReasonDetail: updated.closeReasonDetail,
      subscriptionEndDate: updated.subscriptionEndDate ? updated.subscriptionEndDate.toISOString() : null,
    };
  }

  async resumeSubscription(tenantId: string, companyId: string, orderId: string, actorId?: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');

    if (order.status !== 'CONFIRMED') {
      throw new BadRequestException('Only the subscription of a confirmed order can be resumed');
    }
    if (order.subscriptionState !== 'PAUSED') {
      throw new BadRequestException('Only paused subscriptions can be resumed');
    }

    const updated = await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: {
        subscriptionState: 'IN_PROGRESS',
        updatedById: actorId || null,
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId: actorId,
      action: 'SUBSCRIPTION_RESUMED',
      entity: 'SalesOrder',
      entityId: orderId,
      payload: { documentNumber: order.documentNumber },
    });

    return {
      success: true,
      subscriptionState: updated.subscriptionState,
      closeReasonId: updated.closeReasonId,
      closeReasonDetail: updated.closeReasonDetail,
      subscriptionEndDate: updated.subscriptionEndDate ? updated.subscriptionEndDate.toISOString() : null,
    };
  }

  async closeSubscription(tenantId: string, companyId: string, orderId: string, dto: CloseSubscriptionDto, actorId?: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');
    // A draft or cancelled order has no running subscription, and a closed one keeps its end date
    if (order.status !== 'CONFIRMED') {
      throw new BadRequestException('Only the subscription of a confirmed order can be closed');
    }
    if (order.subscriptionState === 'CLOSED') {
      throw new BadRequestException('This subscription is already closed');
    }

    const closeReason = await this.prisma.subscriptionCloseReason.findFirst({
      where: { id: dto.closeReasonId, tenantId, companyId },
    });
    if (!closeReason) throw new NotFoundException('Close reason not found');

    const updated = await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: {
        subscriptionState: 'CLOSED',
        closeReasonId: dto.closeReasonId,
        closeReasonDetail: dto.closeReasonDetail || null,
        subscriptionEndDate: new Date(),
        updatedById: actorId || null,
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId: actorId,
      action: 'SUBSCRIPTION_CLOSED',
      entity: 'SalesOrder',
      entityId: orderId,
      payload: {
        documentNumber: order.documentNumber,
        closeReason: closeReason.name,
        closeReasonDetail: dto.closeReasonDetail,
      },
    });

    return {
      success: true,
      subscriptionState: updated.subscriptionState,
      closeReasonId: updated.closeReasonId,
      closeReasonDetail: updated.closeReasonDetail,
      subscriptionEndDate: updated.subscriptionEndDate ? updated.subscriptionEndDate.toISOString() : null,
    };
  }

  async renewSubscription(tenantId: string, companyId: string, orderId: string, actorId?: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
      include: { lines: true, subscriptionPlan: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');
    if (order.status !== 'CONFIRMED' || !order.subscriptionState || order.subscriptionState === 'DRAFT') {
      throw new BadRequestException('Only a running, paused or closed subscription can be renewed');
    }

    // Number, guard and copy are one transaction: repeated clicks cannot burn document numbers or create several renewals
    const renewal = await this.prisma.$transaction(async (tx) => {
      const open = await tx.salesOrder.findFirst({
        where: { tenantId, companyId, subscriptionParentId: order.id, status: { in: ['DRAFT', 'SENT'] } },
        select: { documentNumber: true },
      });
      if (open) throw new ConflictException(`A renewal quote already exists for this subscription (${open.documentNumber})`);

      // Generate new document number atomically via companyDocumentSequence
      const currentYear = new Date().getFullYear();
      const seq = await tx.companyDocumentSequence.upsert({
        where: { companyId_type_year: { companyId, type: 'SALES_ORDER', year: currentYear } },
        create: { tenantId, companyId, type: 'SALES_ORDER', year: currentYear, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } },
      });
      const renewalDocNumber = `SO/${currentYear}/${String(seq.lastNumber).padStart(6, '0')}`;

      return tx.salesOrder.create({
        data: {
          tenantId,
          companyId,
          documentNumber: renewalDocNumber,
          customerId: order.customerId,
          customerNameSnapshot: order.customerNameSnapshot,
          customerAddressSnapshot: order.customerAddressSnapshot,
          customerPhoneSnapshot: order.customerPhoneSnapshot,
          customerEmailSnapshot: order.customerEmailSnapshot,
          salespersonId: order.salespersonId,
          teamId: order.teamId,
          paymentTermId: order.paymentTermId,
          priceListId: order.priceListId,
          warehouseId: order.warehouseId,
          currencyCode: order.currencyCode,
          isSubscription: true,
          subscriptionPlanId: order.subscriptionPlanId,
          subscriptionState: 'DRAFT',
          subscriptionParentId: order.id,
          subtotal: order.subtotal,
          discountTotal: order.discountTotal,
          taxTotal: order.taxTotal,
          totalAmount: order.totalAmount,
          margin: order.margin,
          marginPercent: order.marginPercent,
          recurringMonthly: order.recurringMonthly,
          status: 'DRAFT',
          invoiceStatus: 'NOTHING',
          createdById: actorId || null,
          // Every stored field of a line (cost, margin, the whole tax snapshot) comes along, not a hand-picked few
          lines: {
            create: order.lines.map(({ id: _id, salesOrderId: _orderId, createdAt: _createdAt, updatedAt: _updatedAt, analyticDistribution, ...line }) => ({
              ...line,
              analyticDistribution: analyticDistribution === null ? Prisma.DbNull : (analyticDistribution as Prisma.InputJsonValue),
            })),
          },
        },
      });
    });
    await this.audit.log({
      tenantId,
      companyId,
      userId: actorId,
      action: 'SUBSCRIPTION_RENEWAL_CREATED',
      entity: 'SalesOrder',
      entityId: renewal.id,
      payload: {
        originalDocumentNumber: order.documentNumber,
        renewalDocumentNumber: renewal.documentNumber,
      },
    });

    return {
      ...renewal,
      linesCount: order.lines.length,
    };
  }

  async updateSubscriptionSettings(
    tenantId: string,
    companyId: string,
    orderId: string,
    dto: UpdateSubscriptionSettingsDto,
    actorId?: string,
  ) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
      include: { subscriptionPlan: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');

    let plan = order.subscriptionPlan;
    if (dto.planId && dto.planId !== order.subscriptionPlanId) {
      plan = await this.prisma.subscriptionPlan.findFirst({
        where: { id: dto.planId, tenantId, companyId },
      });
      if (!plan) throw new NotFoundException('New subscription plan not found');
    }

    let recurringMonthly = order.recurringMonthly;
    if (plan) {
      const subtotalNum = Number(order.subtotal || 0);
      const mrr = calculateMrr(subtotalNum, plan.billingPeriodValue, plan.billingPeriodUnit as BillingPeriodUnit);
      recurringMonthly = new Prisma.Decimal(mrr);
    }

    const updated = await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: {
        subscriptionPlanId: dto.planId || undefined,
        nextInvoiceDate: dto.nextInvoiceDate ? new Date(dto.nextInvoiceDate) : undefined,
        subscriptionEndDate: dto.subscriptionEndDate ? new Date(dto.subscriptionEndDate) : undefined,
        recurringMonthly,
        updatedById: actorId || null,
      },
    });

    return updated;
  }

  async generateInvoice(tenantId: string, companyId: string, orderId: string, actor: any) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenantId, companyId, isSubscription: true },
      include: { subscriptionPlan: true },
    });
    if (!order) throw new NotFoundException('Subscription order not found');

    if (order.subscriptionState !== 'IN_PROGRESS') {
      throw new BadRequestException('Cannot generate recurring invoice for non-active subscriptions');
    }

    const { result, nextInvoiceDate } = await this.invoicePeriod(order, actor);
    return {
      invoice: result.invoice,
      created: result.created,
      nextInvoiceDate: nextInvoiceDate.toISOString(),
    };
  }

  /**
   * Invoices the period that `nextInvoiceDate` opens, then moves `nextInvoiceDate` to the next one. The invoice is keyed by
   * order + period, so a repeated or concurrent call for the same period returns the same invoice, and the date moves once
   * (a conditional update on the date that was read): a period is never billed twice and never skipped. If the process stops
   * between the two steps, the next run finds the invoice of that period, does not create another, and moves the date.
   */
  private async invoicePeriod(
    order: { id: string; tenantId: string; companyId: string; nextInvoiceDate: Date | null; subscriptionPlan: { billingPeriodValue: number; billingPeriodUnit: string } | null },
    actor: any,
  ) {
    const periodStart = order.nextInvoiceDate ?? new Date();
    const result = await this.orderInvoicingService.recurringFromSalesOrder(actor, order.id, periodStart.toISOString().slice(0, 10));

    const plan = order.subscriptionPlan;
    const advanced = plan
      ? computeNextInvoiceDate(periodStart, plan.billingPeriodValue, plan.billingPeriodUnit as BillingPeriodUnit)
      : computeNextInvoiceDate(periodStart, 1, 'MONTH');
    await this.prisma.salesOrder.updateMany({
      where: { id: order.id, tenantId: order.tenantId, companyId: order.companyId, nextInvoiceDate: order.nextInvoiceDate },
      data: { nextInvoiceDate: advanced },
    });
    const current = await this.prisma.salesOrder.findUnique({ where: { id: order.id }, select: { nextInvoiceDate: true } });
    return { result, nextInvoiceDate: current?.nextInvoiceDate ?? advanced };
  }

  async processDueSubscriptions(tenantId: string, companyId: string, actor: any): Promise<ProcessRecurringInvoicesResultDto> {
    const now = new Date();
    const dueSubscriptions = await this.prisma.salesOrder.findMany({
      where: {
        tenantId,
        companyId,
        isSubscription: true,
        subscriptionState: 'IN_PROGRESS',
        nextInvoiceDate: { lte: now },
      },
      include: { subscriptionPlan: true },
    });

    const generatedInvoiceIds: string[] = [];
    let skippedCount = 0;

    for (const sub of dueSubscriptions) {
      try {
        const { result } = await this.invoicePeriod(sub, actor);
        if (result.created && result.invoice?.id) {
          generatedInvoiceIds.push(result.invoice.id);
        }
      } catch (err) {
        skippedCount++;
        this.logger.warn(`Subscription ${sub.id} was not invoiced: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return {
      processedCount: generatedInvoiceIds.length,
      generatedInvoiceIds,
      skippedCount,
    };
  }
}
