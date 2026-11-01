import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PageResult, PosOverviewDto, PosPaymentDto, PosReportDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { CompanyProfileService } from '../../core/companies/company-profile.service';
import { PdfService, taxRowsFor } from '../../common/pdf/pdf.service';
import { ZERO } from '../invoicing/invoicing.constants';
import { utcTimestamp } from '../accounting/accounting.constants';
import { PosActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { PosOrdersService, toPaymentDto } from './pos-orders.service';
import { SETTLED_STATUSES } from './pos-sessions.service';
import { BUSINESS_TZ, addDays, localDay, localDayStart } from './pos.constants';
import { QueryPaymentsDto, QueryReportDto } from './dto/pos.dto';

const d2 = (v: Prisma.Decimal | null | undefined) => (v ?? ZERO).toFixed(2);

/**
 * Sales figures from POS documents. Totals are what was charged at the till (gross, discounts, net)
 * and refunds issued; they are not bank-settled funds or cash deposits.
 */
@Injectable()
export class PosReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly config: PosConfigService,
    private readonly orders: PosOrdersService,
    private readonly companyProfile: CompanyProfileService,
  ) {}

  async overview(actor: PosActor): Promise<PosOverviewDto> {
    const today = localDay();
    const scope = { tenantId: actor.tenantId, companyId: actor.companyId };
    const [sales, openSessions, pending, registers] = await Promise.all([
      this.prisma.posOrder.aggregate({
        where: { ...scope, status: { in: [...SETTLED_STATUSES] }, completedAt: { gte: localDayStart(today), lt: localDayStart(addDays(today, 1)) } },
        _sum: { totalAmount: true, taxTotal: true },
        _count: { _all: true },
      }),
      this.prisma.posSession.count({ where: { ...scope, status: { in: ['OPEN', 'CLOSING'] } } }),
      this.prisma.posOrder.count({ where: { ...scope, status: 'DRAFT' } }),
      this.config.registers(actor, false),
    ]);
    // Net sales exclude PPN (collected for the state)
    return { todayNetSales: untaxed(sales._sum), todayOrders: sales._count._all, openSessions, pendingVerifications: pending, registers };
  }

  async payments(actor: PosActor, q: QueryPaymentsDto): Promise<PageResult<PosPaymentDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.PosPaymentWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      order: { status: { not: 'CANCELLED' }, ...(q.sessionId ? { sessionId: q.sessionId } : {}) },
      ...(q.methodType ? { methodType: q.methodType } : {}),
      ...(q.verificationStatus ? { verificationStatus: q.verificationStatus } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.posPayment.count({ where }),
      this.prisma.posPayment.findMany({
        where,
        include: { verifiedBy: { select: { fullName: true } }, order: { select: { orderNumber: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map((p) => toPaymentDto(p, p.order.orderNumber)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async report(actor: PosActor, q: QueryReportDto): Promise<PosReportDto> {
    const dateTo = q.dateTo?.slice(0, 10) ?? localDay();
    const dateFrom = q.dateFrom?.slice(0, 10) ?? `${dateTo.slice(0, 8)}01`;
    const from = localDayStart(dateFrom);
    const to = localDayStart(addDays(dateTo, 1));
    const scope = { tenantId: actor.tenantId, companyId: actor.companyId, ...(q.registerId ? { registerId: q.registerId } : {}) };
    const orderWhere: Prisma.PosOrderWhereInput = { ...scope, status: { in: [...SETTLED_STATUSES] }, completedAt: { gte: from, lt: to } };
    const refundWhere: Prisma.PosRefundWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      createdAt: { gte: from, lt: to },
      ...(q.registerId ? { order: { registerId: q.registerId } } : {}),
    };
    const register = q.registerId ? Prisma.sql`AND o."registerId" = ${q.registerId}` : Prisma.empty;
    const refundRegister = q.registerId ? Prisma.sql`AND o."registerId" = ${q.registerId}` : Prisma.empty;

    const [totals, refunds, byRegister, byCashier, byProduct, byMethod, salesByDay, refundsByDay, sessions, registers, users] = await Promise.all([
      this.prisma.posOrder.aggregate({ where: orderWhere, _sum: { subtotal: true, discountTotal: true, totalAmount: true, taxTotal: true }, _count: { _all: true } }),
      this.prisma.posRefund.aggregate({ where: refundWhere, _sum: { amount: true, taxAmount: true } }),
      this.prisma.posOrder.groupBy({ by: ['registerId'], where: orderWhere, _sum: { totalAmount: true, taxTotal: true }, _count: { _all: true } }),
      this.prisma.posOrder.groupBy({ by: ['createdById'], where: orderWhere, _sum: { totalAmount: true, taxTotal: true }, _count: { _all: true } }),
      // Grouped by tax inclusion too, so the untaxed amount can be derived (included prices contain the PPN)
      this.prisma.posOrderLine.groupBy({
        by: ['productId', 'productNameSnapshot', 'taxPriceIncluded'],
        where: { order: orderWhere },
        _sum: { quantity: true, refundedQuantity: true, totalAmount: true, taxAmount: true },
        orderBy: { _sum: { totalAmount: 'desc' } },
        take: 100,
      }),
      this.prisma.posPayment.groupBy({ by: ['methodName', 'methodType'], where: { verificationStatus: 'VERIFIED', order: orderWhere }, _sum: { amount: true }, orderBy: { methodName: 'asc' } }),
      // Local business day of completion (stored UTC → Asia/Jakarta)
      this.prisma.$queryRaw<Array<{ day: string; n: bigint; net: Prisma.Decimal }>>`
        SELECT to_char((o."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${BUSINESS_TZ}, 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS n, SUM(o."totalAmount" - o."taxTotal") AS net
        FROM mod_pos_orders o
        WHERE o."companyId" = ${actor.companyId} AND o."tenantId" = ${actor.tenantId}
          AND o.status::text IN ('COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED')
          AND o."completedAt" >= ${utcTimestamp(from)} AND o."completedAt" < ${utcTimestamp(to)} ${register}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ day: string; amount: Prisma.Decimal }>>`
        SELECT to_char((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${BUSINESS_TZ}, 'YYYY-MM-DD') AS day, SUM(r.amount - r."taxAmount") AS amount
        FROM mod_pos_refunds r JOIN mod_pos_orders o ON o.id = r."orderId"
        WHERE r."companyId" = ${actor.companyId} AND r."tenantId" = ${actor.tenantId}
          AND r."createdAt" >= ${utcTimestamp(from)} AND r."createdAt" < ${utcTimestamp(to)} ${refundRegister}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.posSession.findMany({
        where: { ...scope, status: 'CLOSED', closedAt: { gte: from, lt: to } },
        include: { register: { select: { name: true } } },
        orderBy: { closedAt: 'asc' },
      }),
      this.prisma.posRegister.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, fullName: true } }),
    ]);

    const net = (totals._sum.totalAmount ?? ZERO).sub(totals._sum.taxTotal ?? ZERO);
    const refundTotal = (refunds._sum.amount ?? ZERO).sub(refunds._sum.taxAmount ?? ZERO);
    const taxes = (totals._sum.taxTotal ?? ZERO).sub(refunds._sum.taxAmount ?? ZERO);
    const products = new Map<string, { productId: string; productName: string; quantity: Prisma.Decimal; refundedQuantity: Prisma.Decimal; net: Prisma.Decimal }>();
    for (const r of byProduct) {
      const p = products.get(r.productId) ?? { productId: r.productId, productName: r.productNameSnapshot, quantity: ZERO, refundedQuantity: ZERO, net: ZERO };
      p.quantity = p.quantity.add(r._sum.quantity ?? ZERO);
      p.refundedQuantity = p.refundedQuantity.add(r._sum.refundedQuantity ?? ZERO);
      p.net = p.net.add((r._sum.totalAmount ?? ZERO).sub(r.taxPriceIncluded ? (r._sum.taxAmount ?? ZERO) : ZERO));
      products.set(r.productId, p);
    }
    const days = new Map<string, { day: string; orderCount: number; netSales: Prisma.Decimal; refunds: Prisma.Decimal }>();
    for (const r of salesByDay) days.set(r.day, { day: r.day, orderCount: Number(r.n), netSales: new Prisma.Decimal(r.net ?? 0), refunds: ZERO });
    for (const r of refundsByDay) {
      const d = days.get(r.day) ?? { day: r.day, orderCount: 0, netSales: ZERO, refunds: ZERO };
      d.refunds = new Prisma.Decimal(r.amount ?? 0);
      days.set(r.day, d);
    }
    return {
      dateFrom,
      dateTo,
      timezone: BUSINESS_TZ,
      totals: {
        orderCount: totals._count._all,
        grossSales: d2(totals._sum.subtotal),
        discounts: d2(totals._sum.discountTotal),
        netSales: net.toFixed(2),
        taxes: taxes.toFixed(2),
        refunds: refundTotal.toFixed(2),
        netAfterRefunds: net.sub(refundTotal).toFixed(2),
      },
      byDay: Array.from(days.values())
        .sort((a, b) => a.day.localeCompare(b.day))
        .map((d) => ({ day: d.day, orderCount: d.orderCount, netSales: d.netSales.toFixed(2), refunds: d.refunds.toFixed(2) })),
      byRegister: byRegister.map((r) => ({ registerId: r.registerId, registerName: registers.find((x) => x.id === r.registerId)?.name ?? '—', orderCount: r._count._all, netSales: untaxed(r._sum) })),
      byCashier: byCashier.map((r) => ({ userId: r.createdById, cashierName: users.find((u) => u.id === r.createdById)?.fullName ?? 'Unknown', orderCount: r._count._all, netSales: untaxed(r._sum) })),
      byProduct: Array.from(products.values())
        .sort((a, b) => b.net.comparedTo(a.net))
        .slice(0, 50)
        .map((p) => ({ productId: p.productId, productName: p.productName, quantity: p.quantity.toFixed(4), refundedQuantity: p.refundedQuantity.toFixed(4), netSales: p.net.toFixed(2) })),
      byPaymentMethod: byMethod.map((m) => ({ methodName: m.methodName, methodType: m.methodType, amount: d2(m._sum.amount) })),
      sessions: sessions.map((s) => ({
        sessionId: s.id,
        sessionNumber: s.sessionNumber,
        registerName: s.register.name,
        closedAt: s.closedAt?.toISOString() ?? null,
        expectedCash: s.expectedCash?.toFixed(2) ?? null,
        countedCash: s.countedCash?.toFixed(2) ?? null,
        cashDifference: s.cashDifference?.toFixed(2) ?? null,
      })),
    };
  }

  /** Smart Button counts for other modules' records; scoped to the active company. */
  async relatedCount(actor: PosActor, link: { productId?: string; customerId?: string }): Promise<{ count: number }> {
    const count = await this.prisma.posOrder.count({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        status: { not: 'CANCELLED' },
        ...(link.customerId ? { customerId: link.customerId } : {}),
        ...(link.productId ? { lines: { some: { productId: link.productId } } } : {}),
      },
    });
    return { count };
  }

  /** A4 receipt from the stored snapshot through the shared PDF service; not a tax invoice. */
  async receiptPdf(actor: PosActor, orderId: string): Promise<{ buffer: Buffer; filename: string }> {
    const o = await this.orders.get(actor, orderId);
    if (!o.orderNumber) throw new NotFoundException('A receipt is available only for completed orders');
    const c = await this.companyProfile.documentHeader(actor.tenantId, actor.companyId);
    const company = { name: c.name, code: c.code, address: c.address, phone: c.phone, email: c.email, npwp: c.isPkp ? c.npwp : null, logo: c.logo };
    const at = new Date(o.completedAt ?? o.createdAt).toLocaleString('id-ID', { timeZone: BUSINESS_TZ, dateStyle: 'long', timeStyle: 'short' });
    const buffer = await this.pdf.generateCommercialDocumentPdf({
      documentType: 'POS_RECEIPT',
      documentTitle: 'STRUK PENJUALAN',
      documentNumber: o.orderNumber,
      date: at,
      validOrArrivalDateLabel: 'Kasir',
      validOrArrivalDate: `${o.registerName} · ${o.cashierName ?? '—'}`,
      company,
      partner: { label: 'Pelanggan', name: o.customerName ?? 'Pelanggan umum' },
      creatorName: o.cashierName,
      currencyCode: o.currencyCode,
      lines: o.lines.map((l) => ({
        sequence: l.sequence,
        productName: l.productName,
        sku: l.productSku,
        quantity: Number(l.quantity),
        uom: l.uomName,
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        totalAmount: Number(l.totalAmount),
      })),
      subtotal: Number(o.subtotal),
      discountTotal: Number(o.discountTotal),
      taxRows: taxRowsFor(o.lines, o.untaxedTotal),
      totalAmount: Number(o.totalAmount),
      summaryRows: [
        ...(Number(o.roundingAmount) ? [{ label: 'Pembulatan', amount: Number(o.roundingAmount) }, { label: 'Total dibayar', amount: Number(o.paidAmount), bold: true }] : []),
        ...o.payments.map((p) => ({ label: `${p.methodName}${p.tenderedAmount ? ' (diterima)' : ''}`, amount: Number(p.tenderedAmount ?? p.amount) })),
        ...(Number(o.changeAmount) > 0 ? [{ label: 'Kembalian', amount: Number(o.changeAmount) }] : []),
        ...(Number(o.refundedAmount) > 0 ? [{ label: 'Diretur', amount: Number(o.refundedAmount), bold: true }] : []),
      ],
      footerNote: 'Struk ini bukan Faktur Pajak.',
    });
    return { buffer, filename: `${o.orderNumber.replace(/\//g, '-')}.pdf` };
  }
}

/** Sum of order totals without PPN. */
function untaxed(sum: { totalAmount: Prisma.Decimal | null; taxTotal: Prisma.Decimal | null }): string {
  return (sum.totalAmount ?? ZERO).sub(sum.taxTotal ?? ZERO).toFixed(2);
}
