import { validateDistribution, distributionJson, readDistribution } from '../../core/analytics/analytic-distribution';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { PurchaseRepository } from './purchase.repository.js';
import { PdfService } from '../../common/pdf/pdf.service.js';
import { CompanyProfileService } from '../../core/companies/company-profile.service.js';
import { TaxesService } from '../../core/taxes/taxes.service';
import { documentTotals, taxFieldsOf, taxRuleOfLine, taxedLine, taxedLineAmounts, withholdingRuleOfLine } from '../../core/taxes/tax-amounts';
import { taxRowsFor } from '../../common/pdf/pdf.service.js';
import { DomainEventsService } from '../../core/events/domain-events.service.js';
import { assertOwned } from '../../core/commercial/ownership';
import { Prisma, PurchaseOrderStatus } from '@prisma/client';
import type {
  CreatePurchaseOrderPayload,
  UpdatePurchaseOrderPayload,
  CreateVendorProductPricePayload,
  UpdateVendorProductPricePayload,
  PurchaseOrderDetailDto,
  PurchaseOrderListItemDto,
  VendorProductPriceDto,
  PurchaseOverviewKpiDto,
  PriceComparisonGroupDto,
  PurchaseSettingsDto,
  PurchaseAnalysisDto,
  PurchaseAnalysisGroupBy,
  PurchaseBulkAction,
  PurchaseBulkActionResultDto,
} from '@nusa-erp/core-manifest';
import { randomUUID } from 'node:crypto';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchaseRepository: PurchaseRepository,
    private readonly pdfService: PdfService,
    private readonly domainEvents: DomainEventsService,
    private readonly companyProfile: CompanyProfileService,
    private readonly taxes: TaxesService,
    private readonly hooks: PostingHooksService,
  ) {}

  // -------------------------------------------------------------
  // PURCHASE ORDER / RFQ LIFECYCLE
  // -------------------------------------------------------------

  async createOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    payload: CreatePurchaseOrderPayload,
  ): Promise<PurchaseOrderDetailDto> {
    if (!payload.lines || payload.lines.length === 0) {
      throw new BadRequestException('A purchase order needs at least one line');
    }

    // 1. Validate Vendor
    const vendor = await this.prisma.contact.findFirst({
      where: {
        id: payload.vendorId,
        tenantId,
        companyId,
        isActive: true,
      },
      include: {
        addresses: {
          where: { isPrimary: true },
          take: 1,
        },
      },
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found or inactive');
    }

    const primaryAddress = vendor.addresses[0];
    const vendorAddressSnapshot = primaryAddress
      ? [primaryAddress.street, primaryAddress.city, primaryAddress.postalCode]
          .filter(Boolean)
          .join(', ')
      : null;

    // 2. Validate Lines & Calculate Monetary Values
    const validatedLines = await this.validateAndCalculateLines(
      tenantId,
      companyId,
      payload.lines,
    );

    const { subtotal, discountTotal, taxTotal, withholdingTaxTotal, totalAmount } = documentTotals(validatedLines);

    await assertOwned(this.prisma, { tenantId, companyId }, { warehouse: [payload.warehouseId] });

    // 3. Execute Transaction
    const createdId = await this.prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const documentNumber = await this.purchaseRepository.generateDocumentNumber(
        tenantId,
        companyId,
        year,
        tx,
      );

      const created = await this.purchaseRepository.create(
        tenantId,
        companyId,
        {
          documentNumber,
          vendorId: vendor.id,
          vendorReference: payload.vendorReference?.trim() || null,
          status: 'DRAFT',
          orderDate: payload.orderDate ? new Date(payload.orderDate) : new Date(),
          expectedArrivalDate: payload.expectedArrivalDate
            ? new Date(payload.expectedArrivalDate)
            : null,
          warehouseId: payload.warehouseId || null,
          currencyCode: payload.currencyCode || 'IDR',
          vendorNameSnapshot: vendor.name,
          vendorAddressSnapshot,
          vendorPhoneSnapshot: vendor.phone || vendor.mobile || null,
          vendorEmailSnapshot: vendor.email || null,
          subtotal,
          discountTotal,
          taxTotal,
          withholdingTaxTotal,
          totalAmount,
          notes: payload.notes?.trim() || null,
          termsAndConditions: payload.termsAndConditions?.trim() || null,
          alternativeGroupId: payload.alternativeGroupId || null,
          createdById: userId,
        },
        validatedLines.map((l, idx) => ({
          tenantId,
          companyId,
          sequence: idx + 1,
          productId: l.productId || null,
          productNameSnapshot: l.productNameSnapshot,
          productSkuSnapshot: l.productSkuSnapshot,
          description: l.description,
          quantity: l.quantity,
          uomId: l.uomId,
          uomNameSnapshot: l.uomNameSnapshot,
          unitPrice: l.unitPrice,
          discountPercent: l.discountPercent,
          subtotal: l.subtotal,
          discountAmount: l.discountAmount,
          totalAmount: l.totalAmount,
          leadTimeDays: l.leadTimeDays,
          analyticDistribution: distributionJson(l.analyticDistribution ?? null),
          ...taxFieldsOf(l),
        })),
        tx,
      );

      return created.id;
    });

    const result = await this.purchaseRepository.findById(tenantId, companyId, createdId);
    if (!result) throw new NotFoundException('The order could not be loaded after it was created');
    return result;
  }

  async updateOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    payload: UpdatePurchaseOrderPayload,
  ): Promise<PurchaseOrderDetailDto> {
    const existing = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!existing) {
      throw new NotFoundException('Purchase order not found');
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'RFQ_SENT') {
      throw new BadRequestException(
        `An order with status "${existing.status}" can no longer be edited`,
      );
    }

    await assertOwned(this.prisma, { tenantId, companyId }, { warehouse: [payload.warehouseId] });

    let vendorSnapshots: {
      vendorId?: string;
      vendorNameSnapshot?: string;
      vendorAddressSnapshot?: string | null;
      vendorPhoneSnapshot?: string | null;
      vendorEmailSnapshot?: string | null;
    } = {};

    if (payload.vendorId && payload.vendorId !== existing.vendorId) {
      const vendor = await this.prisma.contact.findFirst({
        where: { id: payload.vendorId, tenantId, companyId, isActive: true },
        include: { addresses: { where: { isPrimary: true }, take: 1 } },
      });
      if (!vendor) throw new NotFoundException('The new vendor was not found');

      const primaryAddress = vendor.addresses[0];
      vendorSnapshots = {
        vendorId: vendor.id,
        vendorNameSnapshot: vendor.name,
        vendorAddressSnapshot: primaryAddress
          ? [primaryAddress.street, primaryAddress.city, primaryAddress.postalCode]
              .filter(Boolean)
              .join(', ')
          : null,
        vendorPhoneSnapshot: vendor.phone || vendor.mobile || null,
        vendorEmailSnapshot: vendor.email || null,
      };
    }

    let lineCreates: Prisma.PurchaseOrderLineUncheckedCreateWithoutPurchaseOrderInput[] | undefined;
    let subtotal = new Prisma.Decimal(Number(existing.subtotal));
    let discountTotal = new Prisma.Decimal(Number(existing.discountTotal));
    let totalAmount = new Prisma.Decimal(Number(existing.totalAmount));
    let taxTotal = new Prisma.Decimal(Number(existing.taxTotal));
    let withholdingTaxTotal = new Prisma.Decimal(Number(existing.withholdingTaxTotal ?? 0));

    if (payload.lines && payload.lines.length > 0) {
      const validatedLines = await this.validateAndCalculateLines(
        tenantId,
        companyId,
        payload.lines,
      );

      ({ subtotal, discountTotal, taxTotal, withholdingTaxTotal, totalAmount } = documentTotals(validatedLines));

      lineCreates = validatedLines.map((l, idx) => ({
        tenantId,
        companyId,
        sequence: idx + 1,
        productId: l.productId || null,
        productNameSnapshot: l.productNameSnapshot,
        productSkuSnapshot: l.productSkuSnapshot,
        description: l.description,
        quantity: l.quantity,
        uomId: l.uomId,
        uomNameSnapshot: l.uomNameSnapshot,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent,
        subtotal: l.subtotal,
        discountAmount: l.discountAmount,
        totalAmount: l.totalAmount,
        leadTimeDays: l.leadTimeDays,
        analyticDistribution: distributionJson(l.analyticDistribution ?? null),
        ...taxFieldsOf(l),
      }));
    }

    // Replacing the lines and updating the header is one transaction: a failure in between must not leave an order without lines
    await this.prisma.$transaction((tx) => this.purchaseRepository.update(
      tenantId,
      companyId,
      id,
      {
        ...vendorSnapshots,
        vendorReference:
          payload.vendorReference !== undefined
            ? payload.vendorReference?.trim() || null
            : undefined,
        orderDate: payload.orderDate ? new Date(payload.orderDate) : undefined,
        expectedArrivalDate:
          payload.expectedArrivalDate !== undefined
            ? payload.expectedArrivalDate
              ? new Date(payload.expectedArrivalDate)
              : null
            : undefined,
        warehouseId: payload.warehouseId !== undefined ? payload.warehouseId || null : undefined,
        notes: payload.notes !== undefined ? payload.notes?.trim() || null : undefined,
        termsAndConditions:
          payload.termsAndConditions !== undefined
            ? payload.termsAndConditions?.trim() || null
            : undefined,
        subtotal,
        discountTotal,
        taxTotal,
        withholdingTaxTotal,
        totalAmount,
        updatedById: userId,
      },
      lineCreates,
      tx,
    ));

    const updated = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!updated) throw new NotFoundException('The order could not be loaded after it was updated');
    return updated;
  }

  async markAsSent(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<PurchaseOrderDetailDto> {
    const existing = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!existing) throw new NotFoundException('RFQ not found');

    if (existing.status !== 'DRAFT') {
      throw new BadRequestException('Only a draft RFQ can be marked as sent');
    }

    this.assertMoved(await this.purchaseRepository.transition(tenantId, companyId, id, ['DRAFT'], 'RFQ_SENT', { updatedById: userId }));

    const updated = await this.purchaseRepository.findById(tenantId, companyId, id);
    return updated!;
  }

  /**
   * Confirm an RFQ. With two-step approval enabled (Odoo "Purchase Order Approval"), an order at or
   * above the company threshold goes to TO_APPROVE unless the user may approve (`purchase.approve`).
   */
  async confirmOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    canApprove = true,
  ): Promise<PurchaseOrderDetailDto> {
    const existing = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!existing) throw new NotFoundException('Purchase order not found');

    if (existing.status !== 'DRAFT' && existing.status !== 'RFQ_SENT') {
      throw new BadRequestException(
        `An order with status "${existing.status}" cannot be confirmed`,
      );
    }

    if (!existing.lines || existing.lines.length === 0) {
      throw new BadRequestException('An order needs at least one line to be confirmed');
    }

    const settings = await this.purchaseRepository.getSettings(tenantId, companyId);
    const needsApproval =
      settings.doubleValidation &&
      !canApprove &&
      Number(existing.totalAmount) >= Number(settings.doubleValidationAmount);

    if (needsApproval) {
      this.assertMoved(
        await this.purchaseRepository.transition(tenantId, companyId, id, ['DRAFT', 'RFQ_SENT'], 'TO_APPROVE', { approvalRequestedAt: new Date(), updatedById: userId }),
      );
      await this.domainEvents.emit('purchase.order.approval-requested', { tenantId, companyId, userId, orderId: id });
      return (await this.purchaseRepository.findById(tenantId, companyId, id))!;
    }

    return this.finalizeConfirmation(tenantId, companyId, userId, id, canApprove && settings.doubleValidation, ['DRAFT', 'RFQ_SENT']);
  }

  /** The status was checked on a copy that may be stale: a lost race is a 409, never a silent overwrite (CANCELLED -> CONFIRMED). */
  private assertMoved(moved: boolean): void {
    if (!moved) throw new ConflictException('This document was changed by another user. Reload and try again');
  }

  /** Approve an order waiting in TO_APPROVE and confirm it. */
  async approveOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<PurchaseOrderDetailDto> {
    const existing = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!existing) throw new NotFoundException('Purchase order not found');
    if (existing.status !== 'TO_APPROVE') {
      throw new BadRequestException('Only an order waiting for approval can be approved');
    }
    return this.finalizeConfirmation(tenantId, companyId, userId, id, true, ['TO_APPROVE']);
  }

  private async finalizeConfirmation(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    recordApproval: boolean,
    from: Array<'DRAFT' | 'RFQ_SENT' | 'TO_APPROVE'>,
  ): Promise<PurchaseOrderDetailDto> {
    const now = new Date();
    this.assertMoved(
      await this.purchaseRepository.transition(tenantId, companyId, id, from, 'CONFIRMED', {
        confirmedAt: now,
        ...(recordApproval ? { approvedAt: now, approvedById: userId } : {}),
        updatedById: userId,
      }),
    );

    await this.domainEvents.emit('purchase.order.confirmed', { tenantId, companyId, userId, orderId: id });
    return (await this.purchaseRepository.findById(tenantId, companyId, id))!;
  }

  async getSettings(tenantId: string, companyId: string): Promise<PurchaseSettingsDto> {
    return this.purchaseRepository.getSettings(tenantId, companyId);
  }

  async saveSettings(
    tenantId: string,
    companyId: string,
    userId: string,
    data: { doubleValidation: boolean; doubleValidationAmount: number },
  ): Promise<PurchaseSettingsDto> {
    return this.purchaseRepository.saveSettings(tenantId, companyId, userId, data);
  }

  async getAnalysis(
    tenantId: string,
    companyId: string,
    query: { groupBy?: PurchaseAnalysisGroupBy; startDate?: string; endDate?: string },
  ): Promise<PurchaseAnalysisDto> {
    return this.purchaseRepository.getAnalysis(tenantId, companyId, query);
  }

  /**
   * Mass action on several orders (Odoo list "Actions"). Each order runs on its own so one failure
   * does not block the others; the caller gets a per-order result.
   */
  async bulkAction(
    tenantId: string,
    companyId: string,
    userId: string,
    action: PurchaseBulkAction,
    ids: string[],
    options: { reason?: string; canApprove: boolean },
  ): Promise<PurchaseBulkActionResultDto> {
    const result: PurchaseBulkActionResultDto = { action, succeeded: [], failed: [] };
    for (const id of [...new Set(ids)]) {
      const current = await this.purchaseRepository.findById(tenantId, companyId, id);
      try {
        if (!current) throw new NotFoundException('Purchase order not found');
        let updated: PurchaseOrderDetailDto;
        if (action === 'send') updated = await this.markAsSent(tenantId, companyId, userId, id);
        else if (action === 'confirm') updated = await this.confirmOrder(tenantId, companyId, userId, id, options.canApprove);
        else if (action === 'approve') updated = await this.approveOrder(tenantId, companyId, userId, id);
        else updated = await this.cancelOrder(tenantId, companyId, userId, id, options.reason ?? '');
        result.succeeded.push({ id, documentNumber: updated.documentNumber, status: updated.status });
      } catch (e: any) {
        result.failed.push({
          id,
          documentNumber: current?.documentNumber ?? null,
          message: e?.response?.message ?? e?.message ?? 'The action failed',
        });
      }
    }
    return result;
  }

  async cancelOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    reason: string,
  ): Promise<PurchaseOrderDetailDto> {
    const existing = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!existing) throw new NotFoundException('Purchase order not found');

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('The document is already cancelled');
    }

    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('The cancellation reason must be at least 3 characters');
    }

    // One transaction: the status change and the veto of a posted vendor bill (Odoo button_cancel) stand or fall together,
    // and a concurrent cancel/confirm cannot flip the status the check was made on
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.purchaseOrder.updateMany({
        where: { id, tenantId, companyId, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.trim(), updatedById: userId, version: { increment: 1 } },
      });
      if (changed.count === 0) throw new ConflictException('This document was changed by another user. Reload and try again');
      await this.hooks.run('purchase-order.before-cancel', tx, { tenantId, companyId, documentId: id, userId });
    });

    await this.domainEvents.emit('purchase.order.cancelled', { tenantId, companyId, userId, orderId: id });

    const updated = await this.purchaseRepository.findById(tenantId, companyId, id);
    return updated!;
  }

  async getOrderById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<PurchaseOrderDetailDto> {
    const order = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!order) throw new NotFoundException('Purchase order not found');
    return order;
  }

  async getOrders(
    tenantId: string,
    companyId: string,
    query: {
      page?: number;
      limit?: number;
      status?: PurchaseOrderStatus;
      vendorId?: string;
      search?: string;
      isRfq?: boolean;
      sortBy?: string;
      sortOrder?: string;
    },
  ): Promise<{ items: PurchaseOrderListItemDto[]; total: number }> {
    return this.purchaseRepository.findMany(tenantId, companyId, query);
  }

  async getKpis(tenantId: string, companyId: string): Promise<PurchaseOverviewKpiDto> {
    return this.purchaseRepository.getKpis(tenantId, companyId);
  }

  // -------------------------------------------------------------
  // VENDOR PRODUCT PRICES
  // -------------------------------------------------------------

  async getVendorPrices(
    tenantId: string,
    companyId: string,
    query: { vendorId?: string; productId?: string },
  ): Promise<VendorProductPriceDto[]> {
    return this.purchaseRepository.findVendorPrices(tenantId, companyId, query);
  }

  async createVendorPrice(
    tenantId: string,
    companyId: string,
    payload: CreateVendorProductPricePayload,
  ): Promise<any> {
    // Validate vendor & product
    const [vendor, product, uom] = await Promise.all([
      this.prisma.contact.findFirst({
        where: { id: payload.vendorId, tenantId, companyId, isActive: true },
      }),
      this.prisma.product.findFirst({
        where: { id: payload.productId, tenantId, companyId, isActive: true },
      }),
      this.prisma.uom.findFirst({
        where: { id: payload.uomId, tenantId, isActive: true },
      }),
    ]);

    if (!vendor) throw new NotFoundException('Vendor not found');
    if (!product) throw new NotFoundException('Product not found');
    if (!uom) throw new NotFoundException('Invalid unit of measure');

    return this.purchaseRepository.createVendorPrice(tenantId, companyId, {
      vendorId: payload.vendorId,
      productId: payload.productId,
      minQuantity: new Prisma.Decimal(payload.minQuantity || 1.0),
      uomId: payload.uomId,
      currencyCode: payload.currencyCode || 'IDR',
      unitPrice: new Prisma.Decimal(payload.unitPrice),
      leadTimeDays: payload.leadTimeDays || 1,
      validFrom: payload.validFrom ? new Date(payload.validFrom) : null,
      validTo: payload.validTo ? new Date(payload.validTo) : null,
      isActive: payload.isActive !== undefined ? payload.isActive : true,
    });
  }

  async updateVendorPrice(
    tenantId: string,
    companyId: string,
    id: string,
    payload: UpdateVendorProductPricePayload,
  ): Promise<any> {
    const existing = await this.prisma.vendorProductPrice.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) throw new NotFoundException('Vendor price not found');

    return this.purchaseRepository.updateVendorPrice(tenantId, companyId, id, {
      minQuantity: payload.minQuantity !== undefined ? new Prisma.Decimal(payload.minQuantity) : undefined,
      uomId: payload.uomId,
      currencyCode: payload.currencyCode,
      unitPrice: payload.unitPrice !== undefined ? new Prisma.Decimal(payload.unitPrice) : undefined,
      leadTimeDays: payload.leadTimeDays,
      validFrom: payload.validFrom !== undefined ? (payload.validFrom ? new Date(payload.validFrom) : null) : undefined,
      validTo: payload.validTo !== undefined ? (payload.validTo ? new Date(payload.validTo) : null) : undefined,
      isActive: payload.isActive,
    });
  }

  async deleteVendorPrice(tenantId: string, companyId: string, id: string): Promise<any> {
    const existing = await this.prisma.vendorProductPrice.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) throw new NotFoundException('Vendor price not found');
    return this.purchaseRepository.deleteVendorPrice(tenantId, companyId, id);
  }

  async getSuggestedVendorPrice(
    tenantId: string,
    companyId: string,
    vendorId: string,
    productId: string,
    quantity: number,
    opts: { uomId?: string | null; date?: Date; currencyCode?: string } = {},
  ): Promise<VendorProductPriceDto | null> {
    return this.purchaseRepository.findApplicableVendorPrice(
      tenantId,
      companyId,
      vendorId,
      productId,
      quantity,
      opts,
    );
  }

  // -------------------------------------------------------------
  // RFQ ALTERNATIVES & PRICE COMPARISON
  // -------------------------------------------------------------

  async createAlternativeRfq(
    tenantId: string,
    companyId: string,
    userId: string,
    payload: { sourceRfqId: string; targetVendorId: string; notes?: string },
  ): Promise<PurchaseOrderDetailDto> {
    const source = await this.purchaseRepository.findById(tenantId, companyId, payload.sourceRfqId);
    if (!source) throw new NotFoundException('The source RFQ was not found');

    if (source.vendorId === payload.targetVendorId) {
      throw new BadRequestException('The alternative vendor must differ from the original vendor');
    }

    // Determine or generate shared alternativeGroupId
    let groupId = source.alternativeGroupId;
    if (!groupId) {
      groupId = randomUUID();
      // Backfill group ID to source document
      await this.prisma.purchaseOrder.update({
        where: { id: source.id },
        data: { alternativeGroupId: groupId },
      });
    }

    // Validate target vendor
    const vendor = await this.prisma.contact.findFirst({
      where: { id: payload.targetVendorId, tenantId, companyId, isActive: true },
      include: { addresses: { where: { isPrimary: true }, take: 1 } },
    });
    if (!vendor) throw new NotFoundException('The alternative vendor was not found');

    const primaryAddress = vendor.addresses[0];
    const vendorAddressSnapshot = primaryAddress
      ? [primaryAddress.street, primaryAddress.city, primaryAddress.postalCode]
          .filter(Boolean)
          .join(', ')
      : null;

    // Check if target vendor has price lists for these products
    const linesToClone = await Promise.all(
      source.lines.map(async (l) => {
        let unitPrice = Number(l.unitPrice);
        let leadTimeDays = l.leadTimeDays || 1;

        if (l.productId) {
          const suggested = await this.purchaseRepository.findApplicableVendorPrice(
            tenantId,
            companyId,
            vendor.id,
            l.productId,
            Number(l.quantity),
            { uomId: l.uomId, date: new Date(), currencyCode: source.currencyCode },
          );
          if (suggested) {
            unitPrice = Number(suggested.unitPrice);
            leadTimeDays = suggested.leadTimeDays;
          }
        }

        const qtyDecimal = new Prisma.Decimal(Number(l.quantity));
        const priceDecimal = new Prisma.Decimal(unitPrice);
        const discPercentDecimal = new Prisma.Decimal(Number(l.discountPercent) || 0);
        const tax = {
          taxCodeId: l.taxCodeId,
          taxNameSnapshot: l.taxName,
          taxRate: new Prisma.Decimal(l.taxRate),
          taxDppNumerator: l.taxDppNumerator,
          taxDppDenominator: l.taxDppDenominator,
          taxPriceIncluded: l.taxPriceIncluded,
          withholdingTaxCodeId: l.withholdingTaxCodeId,
          analyticDistribution: readDistribution(l.analyticDistribution),
          withholdingTaxNameSnapshot: l.withholdingTaxName,
          withholdingTaxType: l.withholdingTaxType,
          withholdingTaxObjectCode: l.withholdingTaxObjectCode,
          withholdingTaxRate: new Prisma.Decimal(l.withholdingTaxRate ?? 0),
        };
        const { subtotal, discountAmount, totalAmount, taxBase, taxAmount, withholdingTaxAmount } = taxedLineAmounts(
          qtyDecimal,
          priceDecimal,
          discPercentDecimal,
          taxRuleOfLine(tax),
          withholdingRuleOfLine(tax),
        );

        return {
          ...tax,
          taxBase,
          taxAmount,
          withholdingTaxAmount,
          productId: l.productId,
          productNameSnapshot: l.productNameSnapshot,
          productSkuSnapshot: l.productSkuSnapshot,
          description: l.description,
          quantity: qtyDecimal,
          uomId: l.uomId,
          uomNameSnapshot: l.uomNameSnapshot,
          unitPrice: priceDecimal,
          discountPercent: discPercentDecimal,
          subtotal,
          discountAmount,
          totalAmount,
          leadTimeDays,
        };
      }),
    );

    const { subtotal, discountTotal, taxTotal, withholdingTaxTotal, totalAmount } = documentTotals(linesToClone);

    // Create alternative draft RFQ
    const createdId = await this.prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const documentNumber = await this.purchaseRepository.generateDocumentNumber(
        tenantId,
        companyId,
        year,
        tx,
      );

      const created = await this.purchaseRepository.create(
        tenantId,
        companyId,
        {
          documentNumber,
          vendorId: vendor.id,
          vendorReference: null,
          status: 'DRAFT',
          orderDate: new Date(),
          expectedArrivalDate: source.expectedArrivalDate
            ? new Date(source.expectedArrivalDate)
            : null,
          warehouseId: source.warehouseId,
          currencyCode: source.currencyCode,
          vendorNameSnapshot: vendor.name,
          vendorAddressSnapshot,
          vendorPhoneSnapshot: vendor.phone || vendor.mobile || null,
          vendorEmailSnapshot: vendor.email || null,
          subtotal,
          discountTotal,
          taxTotal,
          withholdingTaxTotal,
          totalAmount,
          notes: payload.notes?.trim() || `Alternatif penawaran untuk ${source.documentNumber}`,
          termsAndConditions: source.termsAndConditions,
          alternativeGroupId: groupId,
          createdById: userId,
        },
        linesToClone.map((l, idx) => ({
          tenantId,
          companyId,
          sequence: idx + 1,
          productId: l.productId || null,
          productNameSnapshot: l.productNameSnapshot,
          productSkuSnapshot: l.productSkuSnapshot,
          description: l.description,
          quantity: l.quantity,
          uomId: l.uomId,
          uomNameSnapshot: l.uomNameSnapshot,
          unitPrice: l.unitPrice,
          discountPercent: l.discountPercent,
          subtotal: l.subtotal,
          discountAmount: l.discountAmount,
          totalAmount: l.totalAmount,
          leadTimeDays: l.leadTimeDays,
          analyticDistribution: distributionJson(l.analyticDistribution ?? null),
          ...taxFieldsOf(l),
        })),
        tx,
      );

      return created.id;
    });

    const result = await this.purchaseRepository.findById(tenantId, companyId, createdId);
    if (!result) throw new NotFoundException('The order could not be loaded after it was created');
    return result;
  }

  async getPriceComparison(
    tenantId: string,
    companyId: string,
    alternativeGroupId: string,
  ): Promise<PriceComparisonGroupDto> {
    return this.purchaseRepository.getPriceComparison(tenantId, companyId, alternativeGroupId);
  }

  // -------------------------------------------------------------
  // PDF EXPORT
  // -------------------------------------------------------------

  async generateOrderPdf(
    tenantId: string,
    companyId: string,
    id: string,
    type: 'rfq' | 'po',
  ): Promise<Buffer> {
    const order = await this.purchaseRepository.findById(tenantId, companyId, id);
    if (!order) throw new NotFoundException('Purchase order not found');

    const company = await this.companyProfile.documentHeader(tenantId, companyId);

    const isRfq = type === 'rfq' || order.status === 'DRAFT' || order.status === 'RFQ_SENT' || order.status === 'TO_APPROVE';

    return this.pdfService.generateCommercialDocumentPdf({
      documentType: isRfq ? 'RFQ' : 'PURCHASE_ORDER',
      documentTitle: isRfq
        ? 'PERMINTAAN PENAWARAN HARGA (RFQ)'
        : 'SURAT PESANAN PEMBELIAN (PURCHASE ORDER)',
      documentNumber: order.documentNumber,
      date: new Date(order.orderDate).toLocaleDateString('id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
      validOrArrivalDateLabel: 'Perkiraan Tanggal Tiba',
      validOrArrivalDate: order.expectedArrivalDate
        ? new Date(order.expectedArrivalDate).toLocaleDateString('id-ID', {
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
        label: 'Vendor / Pemasok',
        name: order.vendorNameSnapshot,
        address: order.vendorAddressSnapshot,
        phone: order.vendorPhoneSnapshot,
        email: order.vendorEmailSnapshot,
        reference: order.vendorReference,
      },
      creatorName: order.creatorName,
      currencyCode: order.currencyCode,
      lines: order.lines.map((l) => ({
        sequence: l.sequence,
        productName: l.productNameSnapshot,
        sku: l.productSkuSnapshot,
        description: l.description,
        quantity: Number(l.quantity),
        uom: l.uomNameSnapshot,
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
  // PRIVATE HELPER: VALIDATE & CALCULATE LINES
  // -------------------------------------------------------------

  private async validateAndCalculateLines(
    tenantId: string,
    companyId: string,
    lines: Array<{
      productId?: string | null;
      description?: string | null;
      quantity: number;
      uomId: string;
      unitPrice: number;
      discountPercent?: number;
      leadTimeDays?: number;
      taxCodeId?: string | null;
      withholdingTaxCodeId?: string | null;
      analyticDistribution?: Record<string, number> | null;
    }>,
  ) {
    const [taxCodes, withholdingCodes] = await Promise.all([
      this.taxes.resolveForLines(
        this.prisma,
        tenantId,
        companyId,
        lines.map((l) => l.taxCodeId).filter((v): v is string => Boolean(v)),
        'PURCHASE',
      ),
      this.taxes.resolveWithholdingForLines(
        this.prisma,
        tenantId,
        companyId,
        lines.map((l) => l.withholdingTaxCodeId).filter((v): v is string => Boolean(v)),
        'PURCHASE',
      ),
    ]);
    const productIds = lines.map((l) => l.productId).filter(Boolean) as string[];
    const uomIds = lines.map((l) => l.uomId);

    const [products, uoms] = await Promise.all([
      productIds.length > 0
        ? this.prisma.product.findMany({
            where: { id: { in: productIds }, tenantId, companyId, isActive: true },
            include: { baseUom: true },
          })
        : [],
      this.prisma.uom.findMany({
        where: { id: { in: uomIds }, tenantId, isActive: true },
      }),
    ]);

    const productMap = new Map(products.map((p) => [p.id, p]));
    const uomMap = new Map(uoms.map((u) => [u.id, u]));
    const distributions = await Promise.all(lines.map((l) => validateDistribution(this.prisma, tenantId, companyId, l.analyticDistribution)));

    return lines.map((l, lineIndex) => {
      let productName = 'Barang / Jasa Non-Katalog';
      let productSku: string | null = null;

      if (l.productId) {
        const prod = productMap.get(l.productId);
        if (!prod) {
          throw new NotFoundException(`Product with ID "${l.productId}" not found or inactive`);
        }
        if (!prod.canBePurchased) {
          throw new BadRequestException(`Product "${prod.name}" cannot be purchased (canBePurchased = false)`);
        }

        productName = prod.name;
        productSku = prod.internalReference;
      }

      const uom = uomMap.get(l.uomId);
      if (!uom) {
        throw new NotFoundException(`Unit of measure with ID "${l.uomId}" is invalid`);
      }

      // If product has a baseUom, ensure line UoM belongs to the same category
      if (l.productId) {
        const prod = productMap.get(l.productId);
        if (prod && prod.baseUom && prod.baseUom.categoryId !== uom.categoryId) {
          throw new BadRequestException(
            `Unit "${uom.name}" does not match the unit category of product "${prod.name}"`,
          );
        }
      }

      const qtyDecimal = new Prisma.Decimal(l.quantity);
      const priceDecimal = new Prisma.Decimal(l.unitPrice);
      const discPercentDecimal = new Prisma.Decimal(l.discountPercent || 0);

      // Amounts, PPN, and PPh withholding from the shared calculator (2-decimal lines, whole-Rupiah tax)
      const amounts = taxedLine(
        qtyDecimal,
        priceDecimal,
        discPercentDecimal,
        l.taxCodeId ? taxCodes.get(l.taxCodeId)! : null,
        l.withholdingTaxCodeId ? withholdingCodes.get(l.withholdingTaxCodeId)! : null,
      );

      return {
        ...amounts,
        productId: l.productId || null,
        productNameSnapshot: productName,
        productSkuSnapshot: productSku,
        description: l.description?.trim() || null,
        quantity: qtyDecimal,
        uomId: uom.id,
        uomNameSnapshot: uom.name,
        unitPrice: priceDecimal,
        discountPercent: discPercentDecimal,
        leadTimeDays: l.leadTimeDays || 1,
        analyticDistribution: distributions[lineIndex] ?? null,
      };
    });
  }
}
