import { Injectable } from '@nestjs/common';
import { taxedDocumentDto, taxedLineDto } from '../../core/taxes/tax-amounts';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  SalesOrderListItemDto,
  SalesOrderDetailDto,
  SalesOrderLineDto,
  PaginatedSalesOrdersResponse,
  SalesDashboardMetricsDto,
  SalesOrderStatus,
} from '@nusa-erp/core-manifest';
import { QuerySalesOrderDto } from './dto/sales.dto';

@Injectable()
export class SalesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Concurrency-safe atomic document numbering generator.
   * e.g., "SO/2026/000001"
   */
  async generateDocumentNumber(
    tenantId: string,
    companyId: string,
    year: number,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const client = tx || this.prisma;
    const seq = await client.companyDocumentSequence.upsert({
      where: {
        companyId_type_year: {
          companyId,
          type: 'SALES_ORDER',
          year,
        },
      },
      create: {
        tenantId,
        companyId,
        type: 'SALES_ORDER',
        year,
        lastNumber: 1,
      },
      update: {
        lastNumber: { increment: 1 },
      },
    });

    return `SO/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  async findById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<SalesOrderDetailDto | null> {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
      include: {
        lines: {
          orderBy: { sequence: 'asc' },
        },
        customer: {
          select: { id: true, name: true, email: true, phone: true },
        },
        opportunity: {
          select: { id: true, title: true },
        },
        salesperson: {
          select: { id: true, fullName: true, email: true },
        },
        team: {
          select: { id: true, name: true },
        },
        paymentTerm: {
          select: { id: true, name: true },
        },
        priceList: {
          select: { id: true, name: true, currencyCode: true },
        },
        warehouse: {
          select: { id: true, name: true, code: true },
        },
        utmCampaign: {
          select: { id: true, name: true },
        },
        utmMedium: {
          select: { id: true, name: true },
        },
        utmSource: {
          select: { id: true, name: true },
        },
        template: {
          select: { id: true, name: true },
        },
        lockedBy: {
          select: { id: true, fullName: true },
        },
        tags: {
          include: { tag: true },
        },
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    if (!order) return null;
    return this.mapToDetailDto(order);
  }

  async findMany(
    tenantId: string,
    companyId: string,
    query: QuerySalesOrderDto,
    statusesAllowed?: SalesOrderStatus[],
  ): Promise<PaginatedSalesOrdersResponse> {
    const {
      status,
      customerId,
      opportunityId,
      salespersonId,
      teamId,
      search,
      startDate,
      endDate,
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;

    const where: Prisma.SalesOrderWhereInput = {
      tenantId,
      companyId,
    };

    if (status) {
      where.status = status;
    } else if (statusesAllowed && statusesAllowed.length > 0) {
      where.status = { in: statusesAllowed };
    }

    if (query.invoiceStatus) {
      where.invoiceStatus = query.invoiceStatus as any;
    }

    if (customerId) {
      where.customerId = customerId;
    }

    if (opportunityId) {
      where.opportunityId = opportunityId;
    }

    if (salespersonId) {
      where.salespersonId = salespersonId;
    }

    if (teamId) {
      where.teamId = teamId;
    }

    if (startDate || endDate) {
      where.quotationDate = {};
      if (startDate) where.quotationDate.gte = new Date(startDate);
      if (endDate) where.quotationDate.lte = new Date(endDate);
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { documentNumber: { contains: q, mode: 'insensitive' } },
        { customerNameSnapshot: { contains: q, mode: 'insensitive' } },
        { customerEmailSnapshot: { contains: q, mode: 'insensitive' } },
        { customerPhoneSnapshot: { contains: q, mode: 'insensitive' } },
        { customerReference: { contains: q, mode: 'insensitive' } },
        { sourceDocument: { contains: q, mode: 'insensitive' } },
      ];
    }

    const skip = (page - 1) * limit;

    const [total, rows] = await Promise.all([
      this.prisma.salesOrder.count({ where }),
      this.prisma.salesOrder.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          opportunity: { select: { title: true } },
          salesperson: { select: { fullName: true } },
          team: { select: { name: true } },
          paymentTerm: { select: { name: true } },
          priceList: { select: { name: true } },
          warehouse: { select: { name: true } },
          template: { select: { name: true } },
          tags: { include: { tag: true } },
          createdBy: { select: { fullName: true } },
          _count: { select: { lines: true } },
        },
      }),
    ]);

    const data: SalesOrderListItemDto[] = rows.map((r: any) => ({
      id: r.id,
      companyId: r.companyId,
      documentNumber: r.documentNumber,
      customerId: r.customerId,
      customerName: r.customerNameSnapshot,
      opportunityId: r.opportunityId,
      opportunityTitle: r.opportunity?.title || null,
      salespersonId: r.salespersonId,
      salespersonName: r.salesperson?.fullName || null,
      teamId: r.teamId,
      teamName: r.team?.name || null,
      customerReference: r.customerReference || null,
      paymentTermId: r.paymentTermId,
      paymentTermName: r.paymentTerm?.name || null,
      priceListId: r.priceListId,
      priceListName: r.priceList?.name || null,
      warehouseId: r.warehouseId,
      warehouseName: r.warehouse?.name || null,
      deliveryDate: r.deliveryDate ? r.deliveryDate.toISOString() : null,
      sourceDocument: r.sourceDocument || null,
      tags: (r.tags || []).map((t: any) => ({
        id: t.tag.id,
        name: t.tag.name,
        colorHex: t.tag.colorHex,
      })),
      status: r.status as SalesOrderStatus,
      invoiceStatus: (r.invoiceStatus || 'NOTHING') as any,
      isLocked: Boolean(r.isLocked),
      lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
      lockedById: r.lockedById || null,
      templateId: r.templateId || null,
      templateName: r.template?.name || null,
      quotationDate: r.quotationDate.toISOString(),
      expirationDate: r.expirationDate ? r.expirationDate.toISOString() : null,
      confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      cancelReason: r.cancelReason,
      currencyCode: r.currencyCode,
      subtotal: r.subtotal.toFixed(2),
      discountTotal: r.discountTotal.toFixed(2),
      totalAmount: r.totalAmount.toFixed(2),
      linesCount: r._count.lines,
      version: r.version,
      createdById: r.createdById,
      creatorName: r.createdBy?.fullName || null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getDashboardMetrics(
    tenantId: string,
    companyId: string,
  ): Promise<SalesDashboardMetricsDto> {
    const baseWhere = { tenantId, companyId };

    const [
      totalDraftQuotations,
      totalSentQuotations,
      totalConfirmedOrders,
      totalCancelledOrders,
      confirmedSum,
      sentSum,
      recentRecords,
    ] = await Promise.all([
      this.prisma.salesOrder.count({
        where: { ...baseWhere, status: 'DRAFT' },
      }),
      this.prisma.salesOrder.count({
        where: { ...baseWhere, status: 'SENT' },
      }),
      this.prisma.salesOrder.count({
        where: { ...baseWhere, status: 'CONFIRMED' },
      }),
      this.prisma.salesOrder.count({
        where: { ...baseWhere, status: 'CANCELLED' },
      }),
      this.prisma.salesOrder.aggregate({
        where: { ...baseWhere, status: 'CONFIRMED' },
        _sum: { totalAmount: true, taxTotal: true },
      }),
      this.prisma.salesOrder.aggregate({
        where: { ...baseWhere, status: 'SENT' },
        _sum: { totalAmount: true, taxTotal: true },
      }),
      this.prisma.salesOrder.findMany({
        where: baseWhere,
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          opportunity: { select: { title: true } },
          createdBy: { select: { fullName: true } },
          _count: { select: { lines: true } },
        },
      }),
    ]);

    const recentOrders: SalesOrderListItemDto[] = recentRecords.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      documentNumber: r.documentNumber,
      customerId: r.customerId,
      customerName: r.customerNameSnapshot,
      opportunityId: r.opportunityId,
      opportunityTitle: r.opportunity?.title || null,
      status: r.status as SalesOrderStatus,
      invoiceStatus: (r.invoiceStatus || 'NOTHING') as any,
      isLocked: Boolean(r.isLocked),
      lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
      lockedById: r.lockedById || null,
      templateId: r.templateId || null,
      templateName: null,
      quotationDate: r.quotationDate.toISOString(),
      expirationDate: r.expirationDate ? r.expirationDate.toISOString() : null,
      confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      cancelReason: r.cancelReason,
      currencyCode: r.currencyCode,
      subtotal: r.subtotal.toFixed(2),
      discountTotal: r.discountTotal.toFixed(2),
      totalAmount: r.totalAmount.toFixed(2),
      linesCount: r._count.lines,
      version: r.version,
      createdById: r.createdById,
      creatorName: r.createdBy?.fullName || null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return {
      totalDraftQuotations,
      totalSentQuotations,
      totalConfirmedOrders,
      totalCancelledOrders,
      // Turnover excludes PPN (a tax collected for the state, not revenue)
      totalConfirmedAmount: untaxedSum(confirmedSum._sum),
      totalSentQuotationsAmount: untaxedSum(sentSum._sum),
      recentOrders,
    };
  }

  private mapToDetailDto(order: any): SalesOrderDetailDto {
    const lines: SalesOrderLineDto[] = (order.lines || []).map((l: any) => ({
      id: l.id,
      salesOrderId: l.salesOrderId,
      sequence: l.sequence,
      lineType: l.lineType || 'PRODUCT',
      isOptional: Boolean(l.isOptional),
      productId: l.productId,
      productNameSnapshot: l.productNameSnapshot,
      productSkuSnapshot: l.productSkuSnapshot,
      description: l.description,
      quantity: l.quantity ? l.quantity.toFixed(4) : '0.0000',
      uomId: l.uomId,
      uomNameSnapshot: l.uomNameSnapshot,
      unitPrice: l.unitPrice ? l.unitPrice.toFixed(2) : '0.00',
      discountPercent: l.discountPercent ? l.discountPercent.toFixed(2) : '0.00',
      subtotal: l.subtotal ? l.subtotal.toFixed(2) : '0.00',
      discountAmount: l.discountAmount ? l.discountAmount.toFixed(2) : '0.00',
      totalAmount: l.totalAmount ? l.totalAmount.toFixed(2) : '0.00',
      ...taxedLineDto(l),
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    }));

    return {
      id: order.id,
      companyId: order.companyId,
      documentNumber: order.documentNumber,
      customerId: order.customerId,
      customerName: order.customerNameSnapshot,
      opportunityId: order.opportunityId,
      opportunityTitle: order.opportunity?.title || null,
      salespersonId: order.salespersonId,
      salespersonName: order.salesperson?.fullName || null,
      teamId: order.teamId,
      teamName: order.team?.name || null,
      customerReference: order.customerReference || null,
      paymentTermId: order.paymentTermId,
      paymentTermName: order.paymentTerm?.name || null,
      priceListId: order.priceListId,
      priceListName: order.priceList?.name || null,
      warehouseId: order.warehouseId,
      warehouseName: order.warehouse?.name || null,
      deliveryDate: order.deliveryDate ? order.deliveryDate.toISOString() : null,
      sourceDocument: order.sourceDocument || null,
      tags: (order.tags || []).map((t: any) => ({
        id: t.tag.id,
        name: t.tag.name,
        colorHex: t.tag.colorHex,
      })),
      status: order.status as SalesOrderStatus,
      invoiceStatus: (order.invoiceStatus || 'NOTHING') as any,
      isLocked: Boolean(order.isLocked),
      lockedAt: order.lockedAt ? order.lockedAt.toISOString() : null,
      lockedById: order.lockedById || null,
      lockedBy: order.lockedBy || null,
      templateId: order.templateId || null,
      templateName: order.template?.name || null,
      template: order.template || null,
      quotationDate: order.quotationDate.toISOString(),
      expirationDate: order.expirationDate ? order.expirationDate.toISOString() : null,
      confirmedAt: order.confirmedAt ? order.confirmedAt.toISOString() : null,
      cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      cancelReason: order.cancelReason,
      currencyCode: order.currencyCode,
      subtotal: order.subtotal.toFixed(2),
      discountTotal: order.discountTotal.toFixed(2),
      totalAmount: order.totalAmount.toFixed(2),
      ...taxedDocumentDto(order),
      linesCount: lines.length,
      version: order.version,
      createdById: order.createdById,
      creatorName: order.createdBy?.fullName || null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      customerAddressSnapshot: order.customerAddressSnapshot,
      customerPhoneSnapshot: order.customerPhoneSnapshot,
      customerEmailSnapshot: order.customerEmailSnapshot,
      invoiceAddressSnapshot: order.invoiceAddressSnapshot || null,
      deliveryAddressSnapshot: order.deliveryAddressSnapshot || null,
      utmCampaignId: order.utmCampaignId || null,
      utmCampaignName: order.utmCampaign?.name || null,
      utmMediumId: order.utmMediumId || null,
      utmMediumName: order.utmMedium?.name || null,
      utmSourceId: order.utmSourceId || null,
      utmSourceName: order.utmSource?.name || null,
      notes: order.notes,
      termsAndConditions: order.termsAndConditions,
      lines,
      customer: order.customer || null,
      opportunity: order.opportunity || null,
      salesperson: order.salesperson || null,
      team: order.team || null,
      paymentTerm: order.paymentTerm || null,
      priceList: order.priceList || null,
      warehouse: order.warehouse || null,
      utmCampaign: order.utmCampaign || null,
      utmMedium: order.utmMedium || null,
      utmSource: order.utmSource || null,
      creator: order.createdBy || null,
    };
  }
}

function untaxedSum(sum: { totalAmount: Prisma.Decimal | null; taxTotal: Prisma.Decimal | null }): string {
  return (sum.totalAmount ?? new Prisma.Decimal(0)).sub(sum.taxTotal ?? new Prisma.Decimal(0)).toFixed(2);
}
