import { validateDistribution, distributionJson } from '../../core/analytics/analytic-distribution';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SalesRepository } from './sales.repository';
import {
  CreateSalesOrderDto,
  UpdateSalesOrderDto,
  CancelSalesOrderDto,
  QuerySalesOrderDto,
  CreateSalesOrderLineDto,
  SendOrderEmailDto,
} from './dto/sales.dto';
import {
  calculateMrr,
  computeNextInvoiceDate,
  SalesOrderDetailDto,
  PaginatedSalesOrdersResponse,
  SalesDashboardMetricsDto,
  SalesOrderStatus,
} from '@nusa-erp/core-manifest';

import { PdfService } from '../../common/pdf/pdf.service.js';
import { MailService } from '../../common/mail/mail.service.js';
import { CompanyProfileService } from '../../core/companies/company-profile.service.js';
import { DomainEventsService } from '../../core/events/domain-events.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { assertOwned } from '../../core/commercial/ownership';
import { TaxesService } from '../../core/taxes/taxes.service';
import { documentTotals, taxFieldsOf, taxedLine } from '../../core/taxes/tax-amounts';
import { taxRowsFor } from '../../common/pdf/pdf.service.js';

/** margin percent columns are Decimal(5,2): a sale far below cost (e.g. 10 against a cost of 500) must not overflow them */
const MARGIN_PERCENT_LIMIT = new Prisma.Decimal('999.99');
function clampMarginPercent(value: Prisma.Decimal): Prisma.Decimal {
  return Prisma.Decimal.max(MARGIN_PERCENT_LIMIT.neg(), Prisma.Decimal.min(MARGIN_PERCENT_LIMIT, value)).toDecimalPlaces(2);
}

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly salesRepository: SalesRepository,
    private readonly pdfService: PdfService,
    private readonly mailService: MailService,
    private readonly domainEvents: DomainEventsService,
    private readonly companyProfile: CompanyProfileService,
    private readonly taxes: TaxesService,
    private readonly hooks: PostingHooksService,
  ) {}

  // -------------------------------------------------------------
  // MODULE ACTIVATION GUARD CHECK
  // -------------------------------------------------------------
  private async assertModuleActive(tenantId: string): Promise<void> {
    const install = await this.prisma.moduleInstallation.findFirst({
      where: { tenantId, moduleId: 'sales', status: 'INSTALLED' },
    });
    if (!install) {
      throw new ForbiddenException(
        'The Sales module is not installed or is disabled for this company',
      );
    }
  }

  // -------------------------------------------------------------
  // QUERY METHODS
  // -------------------------------------------------------------

  async findQuotations(
    tenantId: string,
    companyId: string,
    query: QuerySalesOrderDto,
  ): Promise<PaginatedSalesOrdersResponse> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findMany(tenantId, companyId, query, [
      'DRAFT',
      'SENT',
    ]);
  }

  async findOrders(
    tenantId: string,
    companyId: string,
    query: QuerySalesOrderDto,
  ): Promise<PaginatedSalesOrdersResponse> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findMany(tenantId, companyId, query, [
      'CONFIRMED',
      'CANCELLED',
    ]);
  }

  async findById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);
    const order = await this.salesRepository.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException(
        `Sales document "${id}" not found in the active company`,
      );
    }
    return order;
  }

  async getDashboardMetrics(
    tenantId: string,
    companyId: string,
  ): Promise<SalesDashboardMetricsDto> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.getDashboardMetrics(tenantId, companyId);
  }

  // -------------------------------------------------------------
  // CREATE QUOTATION / SALES ORDER
  // -------------------------------------------------------------

  async createSalesOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    let lines = [...dto.lines];
    let expirationDate = dto.expirationDate ? new Date(dto.expirationDate) : null;
    let termsAndConditions = dto.termsAndConditions || null;
    let notes = dto.notes || null;

    if (dto.templateId) {
      const template = await this.prisma.quotationTemplate.findFirst({
        where: { id: dto.templateId, tenantId, companyId },
        include: { lines: { orderBy: { sequence: 'asc' } } },
      });
      if (template) {
        if (lines.length === 0 && template.lines.length > 0) {
          lines = template.lines.map((tl) => ({
            sequence: tl.sequence,
            lineType: tl.lineType as any,
            isOptional: tl.isOptional,
            productId: tl.productId,
            name: tl.name,
            productNameSnapshot: tl.name,
            quantity: Number(tl.quantity) || 1,
            uomId: tl.uomId,
            unitPrice: tl.unitPrice ? Number(tl.unitPrice) : undefined,
            discountPercent: Number(tl.discountPercent) || 0,
          }));
        }
        if (!expirationDate && template.validityDays > 0) {
          const baseDate = dto.quotationDate ? new Date(dto.quotationDate) : new Date();
          expirationDate = new Date(baseDate.getTime() + template.validityDays * 86400000);
        }
        if (!termsAndConditions && template.termsAndConditions) {
          termsAndConditions = template.termsAndConditions;
        }
        if (!notes && template.notes) {
          notes = template.notes;
        }
      }
    }

    if (!lines || lines.length === 0) {
      throw new BadRequestException('A sales document needs at least one product line');
    }

    // 1. Validate Customer
    const customer = await this.prisma.contact.findFirst({
      where: { id: dto.customerId, tenantId, companyId, isActive: true },
      include: {
        addresses: {
          where: { isPrimary: true },
          take: 1,
        },
      },
    });
    if (!customer) {
      throw new BadRequestException(
        'The customer is invalid, inactive or not registered in this company',
      );
    }

    const primaryAddress = customer.addresses[0];
    const customerAddressSnapshot = primaryAddress
      ? `${primaryAddress.street}, ${primaryAddress.city}, ${primaryAddress.province} ${primaryAddress.postalCode}`
      : null;

    // 2. Validate Optional CRM Opportunity
    if (dto.opportunityId) {
      const opp = await this.prisma.crmRecord.findFirst({
        where: {
          id: dto.opportunityId,
          tenantId,
          companyId,
          recordType: 'OPPORTUNITY',
        },
      });
      if (!opp) {
        throw new BadRequestException(
          'The linked CRM opportunity was not found in the active company',
        );
      }
    }

    // Every id the client sent must belong to this company (a foreign price list would price the order, a foreign contact would leak)
    await assertOwned(this.prisma, { tenantId, companyId }, {
      priceList: [dto.priceListId],
      paymentTerm: [dto.paymentTermId],
      warehouse: [dto.warehouseId],
      salesTeam: [dto.teamId],
      user: [dto.salespersonId],
      tag: dto.tagIds,
      utmCampaign: [dto.utmCampaignId],
      utmMedium: [dto.utmMediumId],
      utmSource: [dto.utmSourceId],
    });

    // 3. Compute and Validate Order Lines
    const { computedLines, docSubtotal, docDiscountTotal, docTaxTotal, docTotalAmount, docMargin, docMarginPercent } =
      await this.computeOrderLines(tenantId, companyId, lines, dto.priceListId);

    let recurringMonthly: number | null = null;
    const isSubscription = dto.isSubscription ?? Boolean(dto.subscriptionPlanId);
    if (dto.subscriptionPlanId) {
      const plan = await this.prisma.subscriptionPlan.findFirst({
        where: { id: dto.subscriptionPlanId, tenantId, companyId, isActive: true },
      });
      if (plan) {
        recurringMonthly = calculateMrr(Number(docSubtotal), plan.billingPeriodValue, plan.billingPeriodUnit);
      }
    }

    // 4. Atomic Execution inside Transaction
    const currentYear = dto.quotationDate
      ? new Date(dto.quotationDate).getFullYear()
      : new Date().getFullYear();

    const createdOrder = await this.prisma.$transaction(async (tx) => {
      const documentNumber = await this.salesRepository.generateDocumentNumber(
        tenantId,
        companyId,
        currentYear,
        tx,
      );

      const order = await tx.salesOrder.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          customerId: customer.id,
          opportunityId: dto.opportunityId || null,
          templateId: dto.templateId || null,
          salespersonId: dto.salespersonId || null,
          teamId: dto.teamId || null,
          customerReference: dto.customerReference || null,
          invoiceAddressSnapshot: dto.invoiceAddressSnapshot || customerAddressSnapshot,
          deliveryAddressSnapshot: dto.deliveryAddressSnapshot || customerAddressSnapshot,
          paymentTermId: dto.paymentTermId || null,
          priceListId: dto.priceListId || null,
          warehouseId: dto.warehouseId || null,
          deliveryDate: dto.deliveryDate ? new Date(dto.deliveryDate) : null,
          sourceDocument: dto.sourceDocument || null,
          utmCampaignId: dto.utmCampaignId || null,
          utmMediumId: dto.utmMediumId || null,
          utmSourceId: dto.utmSourceId || null,
          status: 'DRAFT',
          invoiceStatus: 'NOTHING',
          isLocked: false,
          quotationDate: dto.quotationDate ? new Date(dto.quotationDate) : new Date(),
          expirationDate,
          currencyCode: dto.currencyCode || 'IDR',
          customerNameSnapshot: customer.name,
          customerAddressSnapshot,
          customerPhoneSnapshot: customer.phone || customer.mobile || null,
          customerEmailSnapshot: customer.email || null,
          subtotal: docSubtotal,
          discountTotal: docDiscountTotal,
          taxTotal: docTaxTotal,
          totalAmount: docTotalAmount,
          margin: docMargin,
          marginPercent: docMarginPercent,
          notes,
          termsAndConditions,
          isSubscription,
          subscriptionPlanId: dto.subscriptionPlanId || null,
          subscriptionState: isSubscription ? ('DRAFT' as any) : null,
          recurringMonthly: recurringMonthly ? new Prisma.Decimal(recurringMonthly) : undefined,
          createdById: userId,
          lines: {
            create: computedLines.map((line, idx) => ({
              tenantId,
              companyId,
              sequence: line.sequence ?? (idx + 1) * 10,
              lineType: line.lineType || 'PRODUCT',
              isOptional: line.isOptional ?? false,
              productId: line.productId,
              productNameSnapshot: line.productNameSnapshot,
              productSkuSnapshot: line.productSkuSnapshot,
              description: line.description,
              quantity: line.quantity,
              uomId: line.uomId,
              uomNameSnapshot: line.uomNameSnapshot,
              unitPrice: line.unitPrice,
              discountPercent: line.discountPercent,
              costPrice: line.costPrice,
              margin: line.margin,
              marginPercent: line.marginPercent,
              subtotal: line.subtotal,
              discountAmount: line.discountAmount,
              totalAmount: line.totalAmount,
              analyticDistribution: distributionJson(line.analyticDistribution),
              ...taxFieldsOf(line),
            })),
          },
          ...(dto.tagIds && dto.tagIds.length > 0
            ? {
                tags: {
                  create: dto.tagIds.map((tagId) => ({
                    tagId,
                  })),
                },
              }
            : {}),
        },
      });

      return order;
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.created',
      entity: 'SalesOrder',
      entityId: createdOrder.id,
      payload: {
        documentNumber: createdOrder.documentNumber,
        customerName: customer.name,
        totalAmount: docTotalAmount.toString(),
      },
    });

    const result = await this.findById(tenantId, companyId, createdOrder.id);
    return result;
  }

  // -------------------------------------------------------------
  // UPDATE QUOTATION
  // -------------------------------------------------------------

  async updateSalesOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(
        `Sales document "${id}" not found`,
      );
    }

    if (existing.isLocked) {
      throw new BadRequestException(
        'Sales order is locked and cannot be edited. Please unlock it first.',
      );
    }

    // The editor sends the version it loaded: someone who saved in the meantime is not overwritten
    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new ConflictException('This document was changed by another user. Reload and try again');
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
      throw new BadRequestException(
        'Only DRAFT or SENT quotations can be edited',
      );
    }

    // Customer validation if changed
    let customerNameSnapshot = existing.customerNameSnapshot;
    let customerAddressSnapshot = existing.customerAddressSnapshot;
    let customerPhoneSnapshot = existing.customerPhoneSnapshot;
    let customerEmailSnapshot = existing.customerEmailSnapshot;

    if (dto.customerId && dto.customerId !== existing.customerId) {
      const customer = await this.prisma.contact.findFirst({
        where: { id: dto.customerId, tenantId, companyId, isActive: true },
        include: { addresses: { where: { isPrimary: true }, take: 1 } },
      });
      if (!customer) {
        throw new BadRequestException('The customer is invalid or inactive');
      }
      customerNameSnapshot = customer.name;
      const addr = customer.addresses[0];
      customerAddressSnapshot = addr
        ? `${addr.street}, ${addr.city}, ${addr.province} ${addr.postalCode}`
        : null;
      customerPhoneSnapshot = customer.phone || customer.mobile || null;
      customerEmailSnapshot = customer.email || null;
    }

    // Optional CRM Opportunity check
    if (dto.opportunityId) {
      const opp = await this.prisma.crmRecord.findFirst({
        where: { id: dto.opportunityId, tenantId, companyId, recordType: 'OPPORTUNITY' },
      });
      if (!opp) {
        throw new BadRequestException('Invalid CRM opportunity');
      }
    }

    await assertOwned(this.prisma, { tenantId, companyId }, {
      priceList: [dto.priceListId],
      paymentTerm: [dto.paymentTermId],
      warehouse: [dto.warehouseId],
      salesTeam: [dto.teamId],
      user: [dto.salespersonId],
      tag: dto.tagIds,
      utmCampaign: [dto.utmCampaignId],
      utmMedium: [dto.utmMediumId],
      utmSource: [dto.utmSourceId],
    });

    // Execute atomic update
    await this.prisma.$transaction(async (tx) => {
      // The status and lock were checked on a copy read before this transaction: claim the row on exactly that state, so a
      // confirm, a lock or another edit in between cannot be overwritten (the lines below would change a confirmed order)
      const claimed = await tx.salesOrder.updateMany({
        where: { id, tenantId, companyId, status: existing.status, isLocked: false, version: existing.version },
        data: { updatedById: userId },
      });
      if (claimed.count === 0) {
        throw new ConflictException('This document was changed by another user. Reload and try again');
      }

      let docSubtotal = existing.subtotal;
      let docDiscountTotal = existing.discountTotal;
      let docTotalAmount = existing.totalAmount;
      let docTaxTotal = existing.taxTotal;
      let docMargin = existing.margin;
      let docMarginPercent = existing.marginPercent;

      const priceListIdToUse = dto.priceListId !== undefined ? dto.priceListId : existing.priceListId;

      if (dto.lines) {
        if (dto.lines.length === 0) {
          throw new BadRequestException('A sales document needs at least one line');
        }

        const comp = await this.computeOrderLines(tenantId, companyId, dto.lines, priceListIdToUse);
        docSubtotal = comp.docSubtotal;
        docDiscountTotal = comp.docDiscountTotal;
        docTaxTotal = comp.docTaxTotal;
        docTotalAmount = comp.docTotalAmount;
        docMargin = comp.docMargin;
        docMarginPercent = comp.docMarginPercent;

        // Delete previous lines and recreate
        await tx.salesOrderLine.deleteMany({
          where: { salesOrderId: id },
        });

        await tx.salesOrderLine.createMany({
          data: comp.computedLines.map((line, idx) => ({
            tenantId,
            companyId,
            salesOrderId: id,
            sequence: line.sequence ?? (idx + 1) * 10,
            lineType: line.lineType || 'PRODUCT',
            isOptional: line.isOptional ?? false,
            productId: line.productId,
            productNameSnapshot: line.productNameSnapshot,
            productSkuSnapshot: line.productSkuSnapshot,
            description: line.description,
            quantity: line.quantity,
            uomId: line.uomId,
            uomNameSnapshot: line.uomNameSnapshot,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            costPrice: line.costPrice,
            margin: line.margin,
            marginPercent: line.marginPercent,
            subtotal: line.subtotal,
            discountAmount: line.discountAmount,
            totalAmount: line.totalAmount,
            analyticDistribution: distributionJson(line.analyticDistribution),
            ...taxFieldsOf(line),
          })),
        });
      }

      if (dto.tagIds !== undefined) {
        await tx.salesOrderTag.deleteMany({ where: { salesOrderId: id } });
        if (dto.tagIds.length > 0) {
          await tx.salesOrderTag.createMany({
            data: dto.tagIds.map((tagId) => ({ salesOrderId: id, tagId })),
          });
        }
      }

      await tx.salesOrder.update({
        where: { id },
        data: {
          customerId: dto.customerId ?? existing.customerId,
          opportunityId: dto.opportunityId !== undefined ? dto.opportunityId : existing.opportunityId,
          salespersonId: dto.salespersonId !== undefined ? dto.salespersonId : existing.salespersonId,
          teamId: dto.teamId !== undefined ? dto.teamId : existing.teamId,
          customerReference: dto.customerReference !== undefined ? dto.customerReference : existing.customerReference,
          invoiceAddressSnapshot: dto.invoiceAddressSnapshot !== undefined ? dto.invoiceAddressSnapshot : existing.invoiceAddressSnapshot,
          deliveryAddressSnapshot: dto.deliveryAddressSnapshot !== undefined ? dto.deliveryAddressSnapshot : existing.deliveryAddressSnapshot,
          paymentTermId: dto.paymentTermId !== undefined ? dto.paymentTermId : existing.paymentTermId,
          priceListId: dto.priceListId !== undefined ? dto.priceListId : existing.priceListId,
          warehouseId: dto.warehouseId !== undefined ? dto.warehouseId : existing.warehouseId,
          deliveryDate: dto.deliveryDate !== undefined ? (dto.deliveryDate ? new Date(dto.deliveryDate) : null) : existing.deliveryDate,
          sourceDocument: dto.sourceDocument !== undefined ? dto.sourceDocument : existing.sourceDocument,
          utmCampaignId: dto.utmCampaignId !== undefined ? dto.utmCampaignId : existing.utmCampaignId,
          utmMediumId: dto.utmMediumId !== undefined ? dto.utmMediumId : existing.utmMediumId,
          utmSourceId: dto.utmSourceId !== undefined ? dto.utmSourceId : existing.utmSourceId,
          quotationDate: dto.quotationDate ? new Date(dto.quotationDate) : existing.quotationDate,
          expirationDate: dto.expirationDate !== undefined ? (dto.expirationDate ? new Date(dto.expirationDate) : null) : existing.expirationDate,
          currencyCode: dto.currencyCode ?? existing.currencyCode,
          customerNameSnapshot,
          customerAddressSnapshot,
          customerPhoneSnapshot,
          customerEmailSnapshot,
          subtotal: docSubtotal,
          discountTotal: docDiscountTotal,
          taxTotal: docTaxTotal,
          totalAmount: docTotalAmount,
          margin: docMargin,
          marginPercent: docMarginPercent,
          templateId: dto.templateId !== undefined ? (dto.templateId || null) : existing.templateId,
          isSubscription: dto.isSubscription !== undefined ? dto.isSubscription : existing.isSubscription,
          subscriptionPlanId: dto.subscriptionPlanId !== undefined ? (dto.subscriptionPlanId || null) : existing.subscriptionPlanId,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          termsAndConditions: dto.termsAndConditions !== undefined ? dto.termsAndConditions : existing.termsAndConditions,
          updatedById: userId,
          version: { increment: 1 },
        },
      });
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.updated',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
      },
    });

    return this.findById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // WORKFLOW TRANSITIONS
  // -------------------------------------------------------------

  async markAsSent(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }

    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        `Only DRAFT documents can be marked as sent. Current status: ${existing.status}`,
      );
    }

    await this.prisma.salesOrder.update({
      where: { id },
      data: {
        status: 'SENT',
        updatedById: userId,
        version: { increment: 1 },
      },
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.sent',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber },
    });

    return this.findById(tenantId, companyId, id);
  }

  async confirmOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
      include: { lines: true },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
      throw new BadRequestException(
        `Only DRAFT or SENT quotations can be confirmed as sales orders. Current status: ${existing.status}`,
      );
    }

    if (existing.lines.length === 0) {
      throw new BadRequestException('An order cannot be confirmed without product lines');
    }

    let subscriptionStateUpdate: any = undefined;
    let subscriptionStartDateUpdate: any = undefined;
    let nextInvoiceDateUpdate: any = undefined;
    let recurringMonthlyUpdate: any = undefined;

    if (existing.isSubscription || existing.subscriptionPlanId) {
      subscriptionStateUpdate = 'IN_PROGRESS';
      const startDate = existing.subscriptionStartDate || new Date();
      subscriptionStartDateUpdate = startDate;
      if (existing.subscriptionPlanId) {
        const plan = await this.prisma.subscriptionPlan.findFirst({
          where: { id: existing.subscriptionPlanId, tenantId, companyId },
        });
        if (plan) {
          nextInvoiceDateUpdate = computeNextInvoiceDate(
            startDate,
            plan.billingPeriodValue,
            plan.billingPeriodUnit,
          );
          const mrr = calculateMrr(
            Number(existing.subtotal),
            plan.billingPeriodValue,
            plan.billingPeriodUnit,
          );
          recurringMonthlyUpdate = new Prisma.Decimal(mrr);
        }
      }
    }

    // Atomic update with optimistic concurrency control
    const updated = await this.prisma.salesOrder.updateMany({
      where: {
        id,
        tenantId,
        companyId,
        version: existing.version,
      },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        invoiceStatus: 'TO_INVOICE',
        subscriptionState: subscriptionStateUpdate,
        subscriptionStartDate: subscriptionStartDateUpdate,
        nextInvoiceDate: nextInvoiceDateUpdate,
        recurringMonthly: recurringMonthlyUpdate,
        updatedById: userId,
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new ConflictException(
        'This document was changed by another user. Reload and try again',
      );
    }

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.confirmed',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
        totalAmount: existing.totalAmount.toString(),
      },
    });

    await this.domainEvents.emit('sales.order.confirmed', { tenantId, companyId, userId, orderId: id });

    return this.findById(tenantId, companyId, id);
  }

  async cancelOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: CancelSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('This sales document is already cancelled');
    }
    // Odoo sale.order.action_cancel: a locked order must be unlocked first (cancelling used to unlock it silently)
    if (existing.isLocked) {
      throw new BadRequestException('You cannot cancel a locked order. Please unlock it first.');
    }

    // One transaction, conditional on the status that was checked: a concurrent cancel/confirm/lock cannot slip in between,
    // and the draft invoices of the order are cancelled with it (Odoo _action_cancel)
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.salesOrder.updateMany({
        where: { id, tenantId, companyId, status: existing.status, isLocked: false },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: dto.reason,
          invoiceStatus: 'NOTHING',
          updatedById: userId,
          version: { increment: 1 },
        },
      });
      if (changed.count === 0) {
        throw new ConflictException('This document was changed by another user. Reload and try again');
      }
      await this.hooks.run('sales-order.before-cancel', tx, { tenantId, companyId, documentId: id, userId });
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.cancelled',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
        reason: dto.reason,
      },
    });

    await this.domainEvents.emit('sales.order.cancelled', { tenantId, companyId, userId, orderId: id });

    return this.findById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // PRIVATE HELPER: VALIDATE & COMPUTE ORDER LINES
  // -------------------------------------------------------------

  private async computeOrderLines(
    tenantId: string,
    companyId: string,
    lines: CreateSalesOrderLineDto[],
    priceListId?: string | null,
  ) {
    const taxCodes = await this.taxes.resolveForLines(
      this.prisma,
      tenantId,
      companyId,
      lines.map((l) => l.taxCodeId).filter((v): v is string => Boolean(v)),
      'SALE',
    );

    const distributions = await Promise.all(lines.map((l) => validateDistribution(this.prisma, tenantId, companyId, l.analyticDistribution)));

    let priceListItems: any[] = [];
    if (priceListId) {
      priceListItems = await this.prisma.priceListItem.findMany({
        where: { priceListId },
      });
    }

    const computedLines = [];

    for (const [lineIndex, line] of lines.entries()) {
      const lineType = line.lineType || 'PRODUCT';
      const isOptional = Boolean(line.isOptional);

      if (lineType === 'SECTION' || lineType === 'NOTE') {
        const title = line.productNameSnapshot || line.description || (lineType === 'SECTION' ? 'Section' : 'Note');
        computedLines.push({
          sequence: line.sequence,
          lineType,
          isOptional: false,
          productId: null,
          productNameSnapshot: title,
          productSkuSnapshot: null,
          description: line.description || null,
          quantity: new Prisma.Decimal(0),
          uomId: null,
          uomNameSnapshot: null,
          unitPrice: new Prisma.Decimal(0),
          discountPercent: new Prisma.Decimal(0),
          costPrice: new Prisma.Decimal(0),
          margin: new Prisma.Decimal(0),
          marginPercent: new Prisma.Decimal(0),
          subtotal: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          totalAmount: new Prisma.Decimal(0),
          taxCodeId: null,
          taxNameSnapshot: null,
          taxRate: new Prisma.Decimal(0),
          taxDppNumerator: 1,
          taxDppDenominator: 1,
          taxPriceIncluded: false,
          taxBase: new Prisma.Decimal(0),
          taxAmount: new Prisma.Decimal(0),
          analyticDistribution: null as Record<string, number> | null,
        });
        continue;
      }

      let productName = line.productNameSnapshot || 'Item Layanan Kustom';
      let productSku: string | null = null;
      let uomName = 'Unit';
      let resolvedUomId = line.uomId || null;

      let resolvedPrice: Prisma.Decimal | null =
        line.unitPrice !== undefined && line.unitPrice !== null ? new Prisma.Decimal(line.unitPrice) : null;
      let resolvedDiscount: Prisma.Decimal =
        line.discountPercent !== undefined && line.discountPercent !== null
          ? new Prisma.Decimal(line.discountPercent)
          : new Prisma.Decimal(0);

      // 1. Validate Product if specified
      let fetchedProduct: any = null;
      if (line.productId) {
        const product = await this.prisma.product.findFirst({
          where: {
            id: line.productId,
            tenantId,
            companyId,
            isActive: true,
          },
          include: {
            baseUom: true,
          },
        });
        fetchedProduct = product;
        if (!product) {
          throw new BadRequestException(
            `Product "${line.productId}" not found or inactive`,
          );
        }

        if (!product.canBeSold) {
          throw new BadRequestException(
            `Product "${product.name}" cannot be sold (canBeSold = false)`,
          );
        }

        // Check pricelist item matching quantity >= minQuantity
        const matchingItems = priceListItems.filter(
          (i) =>
            (i.productId === line.productId ||
              (product.templateId && i.templateId === product.templateId)) &&
            Number(line.quantity || 1) >= Number(i.minQuantity || 1),
        );
        matchingItems.sort((a, b) => {
          const aProd = a.productId ? 1 : 0;
          const bProd = b.productId ? 1 : 0;
          if (aProd !== bProd) return bProd - aProd;
          return Number(b.minQuantity || 1) - Number(a.minQuantity || 1);
        });
        const pli = matchingItems[0];
        if (pli) {
          if (pli.fixedPrice !== null && (line.unitPrice === undefined || line.unitPrice === null)) {
            resolvedPrice = new Prisma.Decimal(pli.fixedPrice);
          } else if (pli.discountPercent !== null) {
            if (line.unitPrice === undefined || line.unitPrice === null) {
              resolvedPrice = new Prisma.Decimal(product.salePrice);
            }
            if (line.discountPercent === undefined || line.discountPercent === null) {
              resolvedDiscount = new Prisma.Decimal(pli.discountPercent);
            }
          }
        }

        if (resolvedPrice === null) {
          resolvedPrice = new Prisma.Decimal(product.salePrice);
        }

        resolvedUomId = line.uomId || product.baseUomId;

        // Validate UoM Category compatibility
        const selectedUom = await this.prisma.uom.findFirst({
          where: { id: resolvedUomId, tenantId, isActive: true },
        });
        if (!selectedUom) {
          throw new BadRequestException('The unit of measure is invalid or inactive');
        }

        if (selectedUom.categoryId !== product.baseUom.categoryId) {
          throw new BadRequestException(
            `Unit "${selectedUom.name}" is not compatible with the unit category of product "${product.name}"`,
          );
        }

        productName = product.name;
        productSku = product.internalReference;
        uomName = selectedUom.name;
      } else {
        // Free-text service line
        if (!resolvedUomId) {
          throw new BadRequestException('The unit of measure is required for product lines');
        }
        const selectedUom = await this.prisma.uom.findFirst({
          where: { id: resolvedUomId, tenantId, isActive: true },
        });
        if (!selectedUom) {
          throw new BadRequestException('Invalid unit of measure');
        }
        productName = line.productNameSnapshot || line.description || 'Layanan Non-Master';
        uomName = selectedUom.name;
        if (resolvedPrice === null) {
          resolvedPrice = new Prisma.Decimal(0);
        }
      }

      // Calculations with explicit Decimal precision
      const qty = new Prisma.Decimal(line.quantity ?? 1);
      const unitPrice = resolvedPrice;
      const discountPercent = resolvedDiscount;

      if (qty.lte(0)) {
        throw new BadRequestException('Quantity must be greater than 0');
      }
      if (unitPrice.lt(0)) {
        throw new BadRequestException('Unit price cannot be negative');
      }
      if (discountPercent.lt(0) || discountPercent.gt(100)) {
        throw new BadRequestException('Discount must be between 0% and 100%');
      }

      // Amounts and PPN from the shared calculator (2-decimal lines, whole-Rupiah tax)
      const amounts = taxedLine(qty, unitPrice, discountPercent, line.taxCodeId ? taxCodes.get(line.taxCodeId)! : null);

      // Margin calculation (Odoo 19 sale_margin parity)
      let lineCostPrice = new Prisma.Decimal(0);
      if (line.costPrice !== undefined && line.costPrice !== null) {
        lineCostPrice = new Prisma.Decimal(line.costPrice);
      } else if (fetchedProduct) {
        if (fetchedProduct.averageCost && Number(fetchedProduct.averageCost) > 0) {
          lineCostPrice = new Prisma.Decimal(fetchedProduct.averageCost);
        } else if (fetchedProduct.purchasePrice) {
          lineCostPrice = new Prisma.Decimal(fetchedProduct.purchasePrice);
        }
      }

      const lineTotalCost = lineCostPrice.mul(qty);
      const lineMargin = amounts.subtotal.sub(lineTotalCost);
      const lineMarginPercent = clampMarginPercent(
        amounts.subtotal.gt(0) ? lineMargin.div(amounts.subtotal).mul(100) : new Prisma.Decimal(0),
      );

      computedLines.push({
        sequence: line.sequence,
        lineType,
        isOptional,
        productId: line.productId || null,
        productNameSnapshot: productName,
        productSkuSnapshot: productSku,
        description: line.description || null,
        quantity: qty,
        uomId: resolvedUomId,
        uomNameSnapshot: uomName,
        unitPrice,
        discountPercent,
        costPrice: lineCostPrice,
        margin: lineMargin,
        marginPercent: lineMarginPercent,
        analyticDistribution: distributions[lineIndex] ?? null,
        ...amounts,
      });
    }

    const billableLines = computedLines.filter(
      (l) => !l.isOptional && l.lineType !== 'SECTION' && l.lineType !== 'NOTE',
    );
    const totals = documentTotals(billableLines);
    const totalMargin = billableLines.reduce((acc, l) => acc.add(l.margin), new Prisma.Decimal(0));
    const totalUntaxed = totals.subtotal;
    const totalMarginPercent = clampMarginPercent(
      totalUntaxed.gt(0) ? totalMargin.div(totalUntaxed).mul(100) : new Prisma.Decimal(0),
    );

    return {
      computedLines,
      docSubtotal: totals.subtotal,
      docDiscountTotal: totals.discountTotal,
      docTaxTotal: totals.taxTotal,
      docTotalAmount: totals.totalAmount,
      docMargin: totalMargin,
      docMarginPercent: totalMarginPercent,
    };
  }

  async generateOrderPdf(
    tenantId: string,
    companyId: string,
    id: string,
    type: 'quotation' | 'order',
  ): Promise<Buffer> {
    await this.assertModuleActive(tenantId);
    const order = await this.salesRepository.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException('Sales document not found');
    }

    const company = await this.companyProfile.documentHeader(tenantId, companyId);

    const isQuotation = type === 'quotation' || order.status === 'DRAFT' || order.status === 'SENT';

    return this.pdfService.generateCommercialDocumentPdf({
      documentType: isQuotation ? 'QUOTATION' : 'SALES_ORDER',
      documentTitle: isQuotation
        ? 'PENAWARAN HARGA (QUOTATION)'
        : 'SURAT PESANAN PENJUALAN (SALES ORDER)',
      documentNumber: order.documentNumber,
      date: new Date(order.quotationDate).toLocaleDateString('id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
      validOrArrivalDateLabel: 'Berlaku Hingga',
      validOrArrivalDate: order.expirationDate
        ? new Date(order.expirationDate).toLocaleDateString('id-ID', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })
        : null,
      company: {
        name: company.name,
        code: company.code,
        address: company.address,
        phone: company.phone,
        email: company.email,
        npwp: company.npwp,
        logo: company.logo,
      },
      partner: {
        label: 'Pelanggan',
        name: order.customerName,
        address: order.customerAddressSnapshot,
        phone: order.customerPhoneSnapshot,
        email: order.customerEmailSnapshot,
      },
      creatorName: order.creatorName,
      currencyCode: order.currencyCode,
      lines: order.lines.map((l) => ({
        sequence: l.sequence,
        productName: l.lineType === 'SECTION' ? `[ ${l.productNameSnapshot} ]` : l.productNameSnapshot,
        sku: l.lineType === 'SECTION' || l.lineType === 'NOTE' ? '' : (l.productSkuSnapshot || ''),
        description: l.description,
        quantity: Number(l.quantity),
        uom: l.uomNameSnapshot || '',
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        totalAmount: Number(l.totalAmount),
      })),
      taxRows: taxRowsFor(order.lines, order.untaxedTotal),
      subtotal: Number(order.subtotal),
      discountTotal: Number(order.discountTotal),
      totalAmount: Number(order.totalAmount),
      notes: order.notes,
      termsAndConditions: order.termsAndConditions,
    });
  }

  // -------------------------------------------------------------
  // LOCK / UNLOCK / SET TO QUOTATION (Phase 18.2)
  // -------------------------------------------------------------

  async lockOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);
    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }
    if (existing.status !== 'CONFIRMED') {
      throw new BadRequestException('Only confirmed orders can be locked');
    }
    if (existing.isLocked) {
      return this.findById(tenantId, companyId, id);
    }
    await this.prisma.salesOrder.update({
      where: { id },
      data: {
        isLocked: true,
        lockedAt: new Date(),
        lockedById: userId,
        updatedById: userId,
        version: { increment: 1 },
      },
    });
    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.locked',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber },
    });
    return this.findById(tenantId, companyId, id);
  }

  async unlockOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);
    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }
    if (!existing.isLocked) {
      return this.findById(tenantId, companyId, id);
    }
    await this.prisma.salesOrder.update({
      where: { id },
      data: {
        isLocked: false,
        lockedAt: null,
        lockedById: null,
        updatedById: userId,
        version: { increment: 1 },
      },
    });
    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.unlocked',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber },
    });
    return this.findById(tenantId, companyId, id);
  }

  async setToQuotation(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);
    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
      include: {
        invoices: {
          where: { status: { not: 'CANCELLED' } },
        },
        stockOperations: {
          where: { status: 'DONE' },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }
    if (existing.status !== 'CONFIRMED' && existing.status !== 'CANCELLED') {
      throw new BadRequestException('Only confirmed or cancelled orders can be set back to quotation');
    }
    if (existing.invoices.length > 0) {
      throw new BadRequestException(
        `Cannot set order ${existing.documentNumber} to quotation because ${existing.invoices.length} active invoice(s) exist. Please cancel the invoices first.`,
      );
    }
    if (existing.stockOperations.length > 0) {
      throw new BadRequestException(
        `Cannot set order ${existing.documentNumber} to quotation because completed delivery operations exist.`,
      );
    }

    // One transaction, conditional on the status and version that were checked: the delivery documents are cancelled only
    // if the order really goes back (a concurrent change leaves both untouched)
    await this.prisma.$transaction(async (tx) => {
      const reset = await tx.salesOrder.updateMany({
        where: { id, tenantId, companyId, status: existing.status, version: existing.version },
        data: {
          status: 'DRAFT',
          confirmedAt: null,
          cancelledAt: null,
          cancelReason: null,
          invoiceStatus: 'NOTHING',
          isLocked: false,
          lockedAt: null,
          lockedById: null,
          // A quotation is not a running subscription: it must not be picked up by the recurring invoicing again
          ...(existing.isSubscription ? { subscriptionState: 'DRAFT' as const, nextInvoiceDate: null, subscriptionStartDate: null } : {}),
          updatedById: userId,
          version: { increment: 1 },
        },
      });
      if (reset.count === 0) throw new ConflictException('This document was changed by another user. Reload and try again');

      // Cancel any waiting or draft delivery operations
      await tx.stockOperation.updateMany({
        where: {
          salesOrderId: id,
          status: { in: ['DRAFT', 'READY'] },
        },
        data: {
          status: 'CANCELLED',
        },
      });
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.reset_to_quotation',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber },
    });

    return this.findById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // EMAIL DISPATCH & WHATSAPP SHARE (Phase 18.2)
  // -------------------------------------------------------------

  async sendOrderEmail(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: SendOrderEmailDto,
  ) {
    await this.assertModuleActive(tenantId);
    const order = await this.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException('Sales document not found');
    }

    let attachment: { buffer: Buffer; filename: string } | null = null;
    if (dto.attachPdf !== false) {
      const docType = order.status === 'CONFIRMED' ? 'order' : 'quotation';
      const pdfBuffer = await this.generateOrderPdf(tenantId, companyId, id, docType);
      attachment = {
        buffer: pdfBuffer,
        filename: `${order.documentNumber.replace(/\//g, '-')}.pdf`,
      };
    }

    const result = await this.mailService.sendDocumentEmail(
      { tenantId, companyId, userId },
      {
        recipientEmail: dto.recipientEmail,
        recipientName: dto.recipientName || order.customerName,
        subject: dto.subject,
        bodyText: dto.bodyText,
        documentType: 'SALES_ORDER',
        documentId: id,
        documentNumber: order.documentNumber,
        attachment,
      },
    );

    // Advance DRAFT quotation to SENT
    if (order.status === 'DRAFT') {
      await this.prisma.salesOrder.update({
        where: { id },
        data: {
          status: 'SENT',
          updatedById: userId,
          version: { increment: 1 },
        },
      });
    }

    return {
      success: true,
      mailLogId: result.id,
      message: `Email successfully dispatched to ${dto.recipientEmail}`,
      sentAt: result.sentAt,
    };
  }

  async getWhatsAppShare(
    tenantId: string,
    companyId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);
    const order = await this.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException('Sales document not found');
    }

    const phone = order.customerPhoneSnapshot || order.customer?.phone || '';
    let cleanPhone = phone.replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '62' + cleanPhone.slice(1);
    }

    const header = await this.companyProfile.documentHeader(tenantId, companyId);
    const companyName = header?.name || 'Perusahaan Kami';

    const formattedTotal = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(parseFloat(order.totalAmount) || 0);

    const docType = order.status === 'CONFIRMED' ? 'Pesanan Penjualan (Sales Order)' : 'Surat Penawaran Harga (Quotation)';

    const messageText = `Yth. Bapak/Ibu ${order.customerName},\n\nTerima kasih atas kepercayaannya. Berikut kami sampaikan rincian ${docType}:\n• No. Dokumen: ${order.documentNumber}\n• Tanggal: ${new Date(order.quotationDate).toLocaleDateString('id-ID')}\n• Total Nilai: ${formattedTotal}\n\nSilakan konfirmasi pesanan atau hubungi kami apabila memerlukan penyesuaian.\n\nSalam hormat,\n${companyName}`;

    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`;

    return {
      customerPhone: phone || null,
      customerName: order.customerName,
      documentNumber: order.documentNumber,
      totalAmount: order.totalAmount,
      messageText,
      whatsappUrl,
    };
  }

  async findSalesCustomers(
    tenantId: string,
    companyId: string,
    query: {
      search?: string;
      hasOrdersOnly?: boolean;
      page?: number;
      limit?: number;
    },
  ) {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findSalesCustomers(tenantId, companyId, query);
  }

  async getReportingBreakdown(
    tenantId: string,
    companyId: string,
    query: {
      groupBy?: 'sales' | 'salesperson' | 'product' | 'customer';
      startDate?: string;
      endDate?: string;
    },
  ) {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.getReportingBreakdown(tenantId, companyId, query);
  }

  async findLoyaltyPrograms(
    tenantId: string,
    companyId: string,
    query?: { search?: string; programType?: any; isActive?: boolean },
  ) {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findLoyaltyPrograms(tenantId, companyId, query);
  }

  async createLoyaltyProgram(
    tenantId: string,
    companyId: string,
    data: any,
  ) {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.createLoyaltyProgram(tenantId, companyId, data);
  }

  async deleteLoyaltyProgram(tenantId: string, companyId: string, id: string) {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.deleteLoyaltyProgram(tenantId, companyId, id);
  }

}
