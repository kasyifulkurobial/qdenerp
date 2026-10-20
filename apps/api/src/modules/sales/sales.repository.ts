import { Injectable } from '@nestjs/common';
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

    if (customerId) {
      where.customerId = customerId;
    }

    if (opportunityId) {
      where.opportunityId = opportunityId;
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
          createdBy: { select: { fullName: true } },
          _count: { select: { lines: true } },
        },
      }),
    ]);

    const data: SalesOrderListItemDto[] = rows.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      documentNumber: r.documentNumber,
      customerId: r.customerId,
      customerName: r.customerNameSnapshot,
      opportunityId: r.opportunityId,
      opportunityTitle: r.opportunity?.title || null,
      status: r.status as SalesOrderStatus,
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
        _sum: { totalAmount: true },
      }),
      this.prisma.salesOrder.aggregate({
        where: { ...baseWhere, status: 'SENT' },
        _sum: { totalAmount: true },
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
      totalConfirmedAmount: (confirmedSum._sum.totalAmount || new Prisma.Decimal(0)).toFixed(2),
      totalSentQuotationsAmount: (sentSum._sum.totalAmount || new Prisma.Decimal(0)).toFixed(2),
      recentOrders,
    };
  }

  private mapToDetailDto(order: any): SalesOrderDetailDto {
    const lines: SalesOrderLineDto[] = (order.lines || []).map((l: any) => ({
      id: l.id,
      salesOrderId: l.salesOrderId,
      sequence: l.sequence,
      productId: l.productId,
      productNameSnapshot: l.productNameSnapshot,
      productSkuSnapshot: l.productSkuSnapshot,
      description: l.description,
      quantity: l.quantity.toFixed(4),
      uomId: l.uomId,
      uomNameSnapshot: l.uomNameSnapshot,
      unitPrice: l.unitPrice.toFixed(2),
      discountPercent: l.discountPercent.toFixed(2),
      subtotal: l.subtotal.toFixed(2),
      discountAmount: l.discountAmount.toFixed(2),
      totalAmount: l.totalAmount.toFixed(2),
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
      status: order.status as SalesOrderStatus,
      quotationDate: order.quotationDate.toISOString(),
      expirationDate: order.expirationDate ? order.expirationDate.toISOString() : null,
      confirmedAt: order.confirmedAt ? order.confirmedAt.toISOString() : null,
      cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      cancelReason: order.cancelReason,
      currencyCode: order.currencyCode,
      subtotal: order.subtotal.toFixed(2),
      discountTotal: order.discountTotal.toFixed(2),
      totalAmount: order.totalAmount.toFixed(2),
      linesCount: lines.length,
      version: order.version,
      createdById: order.createdById,
      creatorName: order.createdBy?.fullName || null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      customerAddressSnapshot: order.customerAddressSnapshot,
      customerPhoneSnapshot: order.customerPhoneSnapshot,
      customerEmailSnapshot: order.customerEmailSnapshot,
      notes: order.notes,
      termsAndConditions: order.termsAndConditions,
      lines,
      customer: order.customer || null,
      opportunity: order.opportunity || null,
      creator: order.createdBy || null,
    };
  }
}
