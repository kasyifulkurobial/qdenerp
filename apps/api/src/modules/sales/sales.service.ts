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
import { addressLine, pickAddress } from '../../common/contact-address';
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
import { OrderLineChange, PostingHooksService } from '../../core/events/posting-hooks.service';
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
        addresses: { orderBy: { isPrimary: 'desc' } },
      },
    });
    if (!customer) {
      throw new BadRequestException(
        'The customer is invalid, inactive or not registered in this company',
      );
    }

    // The customer address is the main one; invoices and deliveries go to the addresses typed for them when the customer has some
    const customerAddressSnapshot = addressLine(pickAddress(customer.addresses, 'CONTACT'));
    const invoiceAddressDefault = addressLine(pickAddress(customer.addresses, 'INVOICE'));
    const deliveryAddressDefault = addressLine(pickAddress(customer.addresses, 'DELIVERY'));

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
      quotationTemplate: [(dto as { templateId?: string | null }).templateId],
      subscriptionPlan: [(dto as { subscriptionPlanId?: string | null }).subscriptionPlanId],
      warehouse: [dto.warehouseId],
      salesTeam: [dto.teamId],
      user: [dto.salespersonId],
      tag: dto.tagIds,
      utmCampaign: [dto.utmCampaignId],
      utmMedium: [dto.utmMediumId],
      utmSource: [dto.utmSourceId],
    });

    // 3. Compute and Validate Order Lines
    const effectiveOrderDate = dto.quotationDate ? new Date(dto.quotationDate) : new Date();
    const { computedLines, docSubtotal, docDiscountTotal, docTaxTotal, docTotalAmount, docMargin, docMarginPercent } =
      await this.computeOrderLines(tenantId, companyId, lines, dto.priceListId, effectiveOrderDate);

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
          invoiceAddressSnapshot: dto.invoiceAddressSnapshot || invoiceAddressDefault,
          deliveryAddressSnapshot: dto.deliveryAddressSnapshot || deliveryAddressDefault,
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

    // A confirmed order can still be edited (quantities, new lines, notes), within what was delivered and invoiced already
    if (existing.status === 'CONFIRMED') {
      return this.updateConfirmedOrder(tenantId, companyId, userId, existing, dto);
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
    // A new customer brings its own invoice and delivery addresses (the old ones belong to the previous customer)
    let customerInvoiceDefault: string | null | undefined;
    let customerDeliveryDefault: string | null | undefined;

    if (dto.customerId && dto.customerId !== existing.customerId) {
      const customer = await this.prisma.contact.findFirst({
        where: { id: dto.customerId, tenantId, companyId, isActive: true },
        include: { addresses: { orderBy: { isPrimary: 'desc' } } },
      });
      if (!customer) {
        throw new BadRequestException('The customer is invalid or inactive');
      }
      customerNameSnapshot = customer.name;
      customerAddressSnapshot = addressLine(pickAddress(customer.addresses, 'CONTACT'));
      customerInvoiceDefault = addressLine(pickAddress(customer.addresses, 'INVOICE'));
      customerDeliveryDefault = addressLine(pickAddress(customer.addresses, 'DELIVERY'));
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
      quotationTemplate: [(dto as { templateId?: string | null }).templateId],
      subscriptionPlan: [(dto as { subscriptionPlanId?: string | null }).subscriptionPlanId],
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

        const effectiveDate = dto.quotationDate ? new Date(dto.quotationDate) : existing.quotationDate;
        const comp = await this.computeOrderLines(tenantId, companyId, dto.lines, priceListIdToUse, effectiveDate);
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
          invoiceAddressSnapshot: dto.invoiceAddressSnapshot !== undefined ? dto.invoiceAddressSnapshot : (customerInvoiceDefault !== undefined ? customerInvoiceDefault : existing.invoiceAddressSnapshot),
          deliveryAddressSnapshot: dto.deliveryAddressSnapshot !== undefined ? dto.deliveryAddressSnapshot : (customerDeliveryDefault !== undefined ? customerDeliveryDefault : existing.deliveryAddressSnapshot),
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

  /**
   * Editing a CONFIRMED order (Odoo lets a sales order be changed after confirmation). The lines are edited in place by id, so the
   * stock documents and invoices that point at them keep their link: a line with an id is updated, one without is new, one that is
   * left out is removed. Invoicing refuses what would go below what is delivered or invoiced (hook order.before-lines-update);
   * Inventory then adjusts the open delivery to what is still outstanding and Invoicing refreshes the invoicing status (event
   * order.lines-updated). The customer, currency, price list, warehouse and payment term are fixed once the order is confirmed.
   */
  private async updateConfirmedOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    existing: Prisma.SalesOrderGetPayload<object>,
    dto: UpdateSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    const id = existing.id;
    if (existing.isSubscription) {
      throw new BadRequestException('The lines of a subscription cannot be edited once it is confirmed');
    }
    const fixed: Array<[string, unknown, unknown]> = [
      ['customer', dto.customerId, existing.customerId],
      ['currency', dto.currencyCode, existing.currencyCode],
      ['price list', dto.priceListId, existing.priceListId],
      ['warehouse', dto.warehouseId, existing.warehouseId],
      ['payment term', dto.paymentTermId, existing.paymentTermId],
    ];
    for (const [label, given, current] of fixed) {
      if (given !== undefined && given !== null && given !== current) {
        throw new BadRequestException(`The ${label} cannot be changed once the order is confirmed`);
      }
    }

    const current = await this.prisma.salesOrderLine.findMany({ where: { salesOrderId: id }, orderBy: { sequence: 'asc' } });
    let changes: OrderLineChange[] = [];
    let comp: Awaited<ReturnType<SalesService['computeOrderLines']>> | null = null;
    const byId = new Map(current.map((l) => [l.id, l]));
    if (dto.lines) {
      if (dto.lines.length === 0) throw new BadRequestException('A sales document needs at least one line');
      for (const l of dto.lines) {
        if (l.id && !byId.has(l.id)) throw new BadRequestException('A line to edit does not belong to this order');
      }
      const ids = dto.lines.map((l) => l.id).filter(Boolean);
      if (new Set(ids).size !== ids.length) throw new BadRequestException('A line is listed twice');
      comp = await this.computeOrderLines(tenantId, companyId, dto.lines, existing.priceListId, existing.quotationDate);

      const kept = new Set(ids);
      for (const old of current) {
        if (kept.has(old.id)) continue;
        changes.push({ lineId: old.id, oldQuantity: old.quantity.toString(), newQuantity: null, removed: true, productChanged: false, priceChanged: false, productName: old.productNameSnapshot || old.description || 'line' });
      }
      comp.computedLines.forEach((line, idx) => {
        const old = dto.lines![idx]!.id ? byId.get(dto.lines![idx]!.id!) : undefined;
        // An optional line is an offer of the quotation (not delivered, not invoiced, not in the total). Making a line of a confirmed order
        // optional would drop a delivered or invoiced line out of the total and every quantity guard (and the floor hook never sees it)
        if (old && old.lineType === 'PRODUCT' && old.isOptional !== Boolean(line.isOptional)) {
          throw new BadRequestException('A line of a confirmed order cannot be made optional or required again: optional lines belong to the quotation');
        }
        if (!old || old.lineType !== 'PRODUCT') return;
        const quantity = new Prisma.Decimal(line.quantity ?? 0);
        const productChanged = old.productId !== (line.productId ?? null) || old.uomId !== (line.uomId ?? null);
        const priceChanged =
          !new Prisma.Decimal(old.unitPrice).equals(line.unitPrice ?? 0) ||
          !new Prisma.Decimal(old.discountPercent).equals(line.discountPercent ?? 0) ||
          (old.taxCodeId ?? null) !== (taxFieldsOf(line).taxCodeId ?? null);
        if (!quantity.equals(old.quantity) || productChanged || priceChanged) {
          changes.push({ lineId: old.id, oldQuantity: old.quantity.toString(), newQuantity: quantity.toString(), removed: false, productChanged, priceChanged, productName: old.productNameSnapshot || 'line' });
        }
      });
    }

    const createdLineIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesOrder.updateMany({
        where: { id, tenantId, companyId, status: 'CONFIRMED', isLocked: false, version: existing.version },
        data: { updatedById: userId },
      });
      if (claimed.count === 0) throw new ConflictException('This document was changed by another user. Reload and try again');

      if (changes.length > 0) {
        await this.hooks.run('order.before-lines-update', tx, { tenantId, companyId, kind: 'sales', documentId: id, userId, changes });
      }
      if (comp) {
        const removedIds = changes.filter((c) => c.removed).map((c) => c.lineId);
        if (removedIds.length > 0) await tx.salesOrderLine.deleteMany({ where: { id: { in: removedIds } } });
        for (const [idx, line] of comp.computedLines.entries()) {
          const lineId = dto.lines![idx]!.id;
          const data = {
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
          };
          if (lineId) await tx.salesOrderLine.update({ where: { id: lineId }, data });
          else createdLineIds.push((await tx.salesOrderLine.create({ data: { ...data, tenantId, companyId, salesOrderId: id } })).id);
        }
      }
      await tx.salesOrder.update({
        where: { id },
        data: {
          ...(comp
            ? {
                subtotal: comp.docSubtotal,
                discountTotal: comp.docDiscountTotal,
                taxTotal: comp.docTaxTotal,
                totalAmount: comp.docTotalAmount,
                margin: comp.docMargin,
                marginPercent: comp.docMarginPercent,
              }
            : {}),
          customerReference: dto.customerReference !== undefined ? dto.customerReference : existing.customerReference,
          deliveryDate: dto.deliveryDate !== undefined ? (dto.deliveryDate ? new Date(dto.deliveryDate) : null) : existing.deliveryDate,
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
      action: 'sales.order.lines-edited',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber, changedLines: changes.length },
    });
    if (comp) {
      // Only a changed quantity or product reaches the stock documents; a price edit never does
      const lineIds = [...changes.filter((c) => !c.removed && (c.productChanged || !new Prisma.Decimal(c.oldQuantity).equals(c.newQuantity ?? c.oldQuantity))).map((c) => c.lineId), ...createdLineIds];
      await this.domainEvents.emit('order.lines-updated', { tenantId, companyId, userId, orderId: id, kind: 'sales', lineIds });
    }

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
      include: {
        lines: {
          include: {
            product: { select: { productType: true, salesInvoicePolicy: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException(`Sales document not found`);
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
      throw new BadRequestException(
        `Only DRAFT or SENT quotations can be confirmed as sales orders. Current status: ${existing.status}`,
      );
    }

    const billableLines = existing.lines.filter(
      (l) => l.lineType === 'PRODUCT' && !l.isOptional,
    );
    if (billableLines.length === 0) {
      throw new BadRequestException('An order cannot be confirmed without at least one billable product line');
    }

    const isSubOrder = Boolean(existing.isSubscription || existing.subscriptionPlanId);
    let initialInvoiceStatus: 'TO_INVOICE' | 'NOTHING' = 'TO_INVOICE';
    if (!isSubOrder) {
      const invInst = await this.prisma.moduleInstallation.findUnique({
        where: { tenantId_moduleId: { tenantId, moduleId: 'inventory' } },
        select: { status: true },
      });
      const invInstalled = invInst?.status === 'INSTALLED';
      if (
        invInstalled &&
        billableLines.every(
          (l) => l.product?.productType === 'GOODS' && l.product?.salesInvoicePolicy === 'DELIVERED',
        )
      ) {
        initialInvoiceStatus = 'NOTHING';
      }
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
        invoiceStatus: initialInvoiceStatus,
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
          // A cancelled subscription order is a closed subscription: it no longer counts in the recurring revenue
          ...(existing.isSubscription ? { subscriptionState: 'CLOSED' as const, subscriptionEndDate: new Date() } : {}),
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
    orderDate?: Date | null,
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
      const priceList = await this.prisma.priceList.findFirst({
        where: { id: priceListId, tenantId, companyId, isActive: true },
        include: { items: true },
      });
      if (priceList) {
        const refDay = (orderDate ?? new Date()).toISOString().slice(0, 10);
        const startDay = priceList.startDate ? priceList.startDate.toISOString().slice(0, 10) : null;
        const endDay = priceList.endDate ? priceList.endDate.toISOString().slice(0, 10) : null;
        const withinRange =
          (!startDay || refDay >= startDay) &&
          (!endDay || refDay <= endDay);
        if (withinRange) {
          priceListItems = priceList.items;
        }
      }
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
      // A price the catalog gives (sale price, price list) is per unit of the product: it is converted to the unit of the line.
      // A price typed on the line is what the user wants and is left alone.
      const priceFromCatalog = resolvedPrice === null;
      let uomRatio = new Prisma.Decimal(1);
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

        resolvedUomId = line.uomId || product.baseUomId;

        // Validate UoM Category compatibility before pricelist tier check (tiers are in product base UoM)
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
        // One line unit is worth this many units of the product (a dozen of a product priced per piece = 12)
        uomRatio = new Prisma.Decimal(selectedUom.conversionFactor).div(product.baseUom.conversionFactor);
        const baseQuantity = new Prisma.Decimal(line.quantity ?? 1).mul(uomRatio);

        // Check pricelist item matching converted base quantity >= minQuantity
        const matchingItems = priceListItems.filter(
          (i) =>
            (i.productId === line.productId ||
              (product.templateId && i.templateId === product.templateId)) &&
            baseQuantity.gte(new Prisma.Decimal(i.minQuantity ?? 1)),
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

      if (priceFromCatalog && fetchedProduct) resolvedPrice = resolvedPrice.mul(uomRatio).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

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
        // The cost of the product is per product unit: per line unit it is multiplied by the same ratio as the price
        if (fetchedProduct.averageCost && Number(fetchedProduct.averageCost) > 0) {
          lineCostPrice = new Prisma.Decimal(fetchedProduct.averageCost).mul(uomRatio);
        } else if (fetchedProduct.purchasePrice) {
          lineCostPrice = new Prisma.Decimal(fetchedProduct.purchasePrice).mul(uomRatio);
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
      // The totals leave optional lines out: so does the tax summary
      taxRows: taxRowsFor(order.lines.filter((l) => !l.isOptional), order.untaxedTotal),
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
    canCancel = true,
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
    // The lock protects a confirmed order from being changed or cancelled by anyone but a sales manager (who unlocks it first)
    if (existing.isLocked) {
      throw new BadRequestException('You cannot set a locked order back to quotation. Please unlock it first.');
    }
    // Taking a confirmed order back to quotation cancels its delivery documents: that is a cancellation and needs sales.cancel
    if (existing.status === 'CONFIRMED' && !canCancel) {
      throw new ForbiddenException('Setting a confirmed order back to quotation needs the permission to cancel orders (sales.cancel)');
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
        where: { id, tenantId, companyId, status: existing.status, version: existing.version, isLocked: false },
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
    if (order.status === 'CANCELLED') {
      throw new BadRequestException('A cancelled document cannot be sent to the customer');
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
    userId: string,
    data: any,
  ) {
    await this.assertModuleActive(tenantId);
    // The same rows are the promotions and vouchers the Point of Sale applies to every sale: hold them to the same rules as its own admin
    if (data.rewardType === 'PERCENT' && Number(data.rewardValue) > 100) throw new BadRequestException('A percentage reward cannot be more than 100');
    const start = data.startDate ? new Date(data.startDate) : null;
    const end = data.endDate ? new Date(data.endDate) : null;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) throw new BadRequestException('The start and end dates must be valid dates');
    if (start && end && end < start) throw new BadRequestException('The end date cannot be before the start date');
    const created = await this.salesRepository.createLoyaltyProgram(tenantId, companyId, data);
    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.loyalty_program.created',
      entity: 'LoyaltyProgram',
      entityId: created?.id ?? null,
      payload: { name: data.name, programType: data.programType, rewardType: data.rewardType, rewardValue: String(data.rewardValue), promoCode: data.promoCode ?? null },
    });
    return created;
  }

  async deleteLoyaltyProgram(tenantId: string, companyId: string, userId: string, id: string) {
    await this.assertModuleActive(tenantId);
    const program = await this.prisma.loyaltyProgram.findFirst({ where: { id, tenantId, companyId } });
    if (!program) throw new NotFoundException('Loyalty program not found');
    // A program that discounted sales is part of their history (which promotion, how often a voucher was used): it is deactivated, not erased
    const used = await this.prisma.posOrder.count({ where: { tenantId, companyId, loyaltyProgramId: id } });
    if (used > 0) {
      throw new BadRequestException(`This program was used on ${used} POS order${used === 1 ? '' : 's'}. Deactivate it instead of deleting it, to keep their history`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.loyaltyProgram.deleteMany({ where: { id, tenantId, companyId } });
      await this.auditService.logIn(tx, {
        tenantId,
        companyId,
        userId,
        action: 'sales.loyalty_program.deleted',
        entity: 'LoyaltyProgram',
        entityId: id,
        payload: { name: program.name, programType: program.programType, promoCode: program.promoCode ?? null },
      });
    });
    return { deleted: true };
  }

}
