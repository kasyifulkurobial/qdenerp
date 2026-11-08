import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AllocationDto,
  InvoiceDetailDto,
  InvoiceListItemDto,
  InvoiceRef,
  JournalEntryDto,
  PaginatedResult,
  PaymentDetailDto,
  PaymentListItemDto,
  WithholdingCertificateDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { readDistribution } from '../../core/analytics/analytic-distribution';
import { taxedDocumentDto, taxedLineDto } from '../../core/taxes/tax-amounts';
import { QueryInvoicesDto, QueryPaymentsDto } from './dto/invoicing.dto';

type Db = Prisma.TransactionClient | PrismaService;

export const invoiceRefSelect = {
  id: true,
  documentNumber: true,
  documentType: true,
  isDownPayment: true,
  status: true,
  paymentState: true,
  totalAmount: true,
} satisfies Prisma.InvoiceSelect;

const listInclude = {
  partner: { select: { name: true } },
  paymentTerm: { select: { id: true, name: true } },
  salesOrder: { select: { documentNumber: true } },
  purchaseOrder: { select: { documentNumber: true } },
  reversedInvoice: { select: { documentNumber: true } },
} satisfies Prisma.InvoiceInclude;

export const entryInclude = {
  journal: { select: { code: true } },
  reversedBy: { select: { id: true } },
  lines: {
    orderBy: { sequence: 'asc' },
    include: { account: { select: { code: true, name: true } }, partner: { select: { name: true } } },
  },
} satisfies Prisma.JournalEntryInclude;

const allocationInclude = {
  invoice: { select: { documentNumber: true } },
  payment: { select: { paymentNumber: true } },
  creditNote: { select: { documentNumber: true } },
} satisfies Prisma.DocumentAllocationInclude;

const detailInclude = {
  ...listInclude,
  reversedInvoice: { select: invoiceRefSelect },
  creditNotes: { select: invoiceRefSelect, orderBy: { createdAt: 'asc' } },
  createdBy: { select: { fullName: true } },
  lines: {
    orderBy: { sequence: 'asc' },
    include: { downPaymentInvoice: { select: { documentNumber: true } } },
  },
  allocations: { include: allocationInclude, orderBy: { createdAt: 'asc' } },
  appliedCredits: { include: allocationInclude, orderBy: { createdAt: 'asc' } },
  entries: { include: entryInclude, orderBy: { postedAt: 'asc' } },
  withholdingCertificates: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.InvoiceInclude;

const paymentListInclude = {
  partner: { select: { name: true } },
  journal: { select: { code: true, name: true } },
} satisfies Prisma.PaymentInclude;

@Injectable()
export class InvoicingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async generateNumber(tx: Prisma.TransactionClient, tenantId: string, companyId: string, sequenceType: string, prefix: string, date: Date): Promise<string> {
    const year = date.getFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId, type: sequenceType, year } },
      create: { tenantId, companyId, type: sequenceType, year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `${prefix}/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  /** Row lock serializing every financial change of one document. */
  async lockInvoices(tx: Prisma.TransactionClient, tenantId: string, companyId: string, ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_invoicing_invoices
      WHERE id IN (${Prisma.join(Array.from(new Set(ids)).sort())}) AND "tenantId" = ${tenantId} AND "companyId" = ${companyId}
      ORDER BY id
      FOR UPDATE`;
    return rows.length;
  }

  async lockOrder(tx: Prisma.TransactionClient, table: 'sales' | 'purchase', tenantId: string, companyId: string, id: string): Promise<{ status: string } | null> {
    const rows = table === 'sales'
      ? await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status::text AS status FROM mod_sales_orders WHERE id = ${id} AND "tenantId" = ${tenantId} AND "companyId" = ${companyId} FOR UPDATE`
      : await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status::text AS status FROM mod_purchase_orders WHERE id = ${id} AND "tenantId" = ${tenantId} AND "companyId" = ${companyId} FOR UPDATE`;
    return rows[0] ?? null;
  }

  async findDetail(db: Db, tenantId: string, companyId: string, id: string): Promise<InvoiceDetailDto | null> {
    const inv = await db.invoice.findFirst({ where: { id, tenantId, companyId }, include: detailInclude });
    if (!inv) return null;
    return {
      ...this.toListDto(inv as unknown as Prisma.InvoiceGetPayload<{ include: typeof listInclude }>),
      partnerAddressSnapshot: inv.partnerAddressSnapshot,
      partnerTaxIdTypeSnapshot: inv.partnerTaxIdTypeSnapshot,
      partnerTaxIdSnapshot: inv.partnerTaxIdSnapshot,
      partnerNitkuSnapshot: inv.partnerNitkuSnapshot,
      taxTransactionCode: (inv.taxTransactionCode as InvoiceDetailDto['taxTransactionCode']) ?? null,
      taxInvoiceNumber: inv.taxInvoiceNumber,
      efakturExportedAt: inv.efakturExportedAt?.toISOString() ?? null,
      subtotal: inv.subtotal.toFixed(2),
      discountTotal: inv.discountTotal.toFixed(2),
      ...taxedDocumentDto(inv),
      paymentTermId: inv.paymentTermId ?? null,
      paymentTermName: inv.paymentTerm?.name ?? null,
      paymentTerm: inv.paymentTerm ?? null,
      salesOrderId: inv.salesOrderId,
      purchaseOrderId: inv.purchaseOrderId,
      invoicingBasis: (inv.invoicingBasis as InvoiceDetailDto['invoicingBasis']) ?? null,
      reversedInvoice: inv.reversedInvoice ? toRef(inv.reversedInvoice) : null,
      creditNotes: inv.creditNotes.map(toRef),
      notes: inv.notes,
      version: inv.version,
      postedAt: inv.postedAt?.toISOString() ?? null,
      cancelledAt: inv.cancelledAt?.toISOString() ?? null,
      cancelReason: inv.cancelReason,
      createdByName: inv.createdBy?.fullName ?? null,
      lines: inv.lines.map((l) => ({
        id: l.id,
        sequence: l.sequence,
        lineKind: l.lineKind,
        productId: l.productId,
        productNameSnapshot: l.productNameSnapshot,
        productSkuSnapshot: l.productSkuSnapshot,
        description: l.description,
        quantity: l.quantity.toString(),
        uomId: l.uomId,
        uomNameSnapshot: l.uomNameSnapshot,
        unitPrice: l.unitPrice.toFixed(2),
        discountPercent: l.discountPercent.toFixed(2),
        subtotal: l.subtotal.toFixed(2),
        discountAmount: l.discountAmount.toFixed(2),
        totalAmount: l.totalAmount.toFixed(2),
        ...taxedLineDto(l),
        analyticDistribution: readDistribution(l.analyticDistribution),
        salesOrderLineId: l.salesOrderLineId,
        purchaseOrderLineId: l.purchaseOrderLineId,
        downPaymentInvoiceId: l.downPaymentInvoiceId,
        downPaymentInvoiceNumber: l.downPaymentInvoice?.documentNumber ?? null,
      })),
      allocations: inv.allocations.map(toAllocationDto),
      appliedTo: inv.appliedCredits.map(toAllocationDto),
      journalEntries: inv.entries.map(toEntryDto),
      withholdingCertificates: inv.withholdingCertificates.map((c) => toWithholdingCertificateDto(c, inv.documentNumber, inv.documentType)),
    };
  }

  async findMany(tenantId: string, companyId: string, q: QueryInvoicesDto): Promise<PaginatedResult<InvoiceListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const groupTypes = {
      customer: ['CUSTOMER_INVOICE'],
      vendor: ['VENDOR_BILL'],
      credit: ['CUSTOMER_CREDIT_NOTE', 'VENDOR_CREDIT_NOTE'],
    } as const;
    const where: Prisma.InvoiceWhereInput = {
      tenantId,
      companyId,
      ...(q.documentType ? { documentType: q.documentType } : q.group ? { documentType: { in: [...groupTypes[q.group]] } } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.paymentState ? { paymentState: q.paymentState, status: 'POSTED' } : {}),
      ...(q.downPayment !== undefined ? { isDownPayment: q.downPayment } : {}),
      ...(q.partnerId ? { partnerId: q.partnerId } : {}),
      ...(q.salesOrderId ? { salesOrderId: q.salesOrderId } : {}),
      ...(q.purchaseOrderId ? { purchaseOrderId: q.purchaseOrderId } : {}),
      ...(q.originInvoiceId ? { reversedInvoiceId: q.originInvoiceId } : {}),
      ...(q.search
        ? {
            OR: [
              { documentNumber: { contains: q.search, mode: 'insensitive' } },
              { partnerNameSnapshot: { contains: q.search, mode: 'insensitive' } },
              { vendorReference: { contains: q.search, mode: 'insensitive' } },
              { salesOrder: { documentNumber: { contains: q.search, mode: 'insensitive' } } },
              { purchaseOrder: { documentNumber: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        include: listInclude,
        orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map((r) => this.toListDto(r)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async findPayment(db: Db, tenantId: string, companyId: string, id: string): Promise<PaymentDetailDto | null> {
    const p = await db.payment.findFirst({
      where: { id, tenantId, companyId },
      include: {
        ...paymentListInclude,
        createdBy: { select: { fullName: true } },
        allocations: { include: allocationInclude, orderBy: { createdAt: 'asc' } },
        entries: { include: entryInclude, orderBy: { postedAt: 'asc' } },
      },
    });
    if (!p) return null;
    return {
      ...toPaymentListDto(p),
      journalId: p.journalId,
      journalName: p.journal.name,
      version: p.version,
      cancelledAt: p.cancelledAt?.toISOString() ?? null,
      cancelReason: p.cancelReason,
      createdByName: p.createdBy?.fullName ?? null,
      allocations: p.allocations.map(toAllocationDto),
      journalEntries: p.entries.map(toEntryDto),
    };
  }

  async findPayments(tenantId: string, companyId: string, q: QueryPaymentsDto): Promise<PaginatedResult<PaymentListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.PaymentWhereInput = {
      tenantId,
      companyId,
      ...(q.direction ? { direction: q.direction } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.partnerId ? { partnerId: q.partnerId } : {}),
      ...(q.invoiceId ? { allocations: { some: { invoiceId: q.invoiceId } } } : {}),
      ...(q.search
        ? { OR: [{ paymentNumber: { contains: q.search, mode: 'insensitive' } }, { reference: { contains: q.search, mode: 'insensitive' } }, { partner: { name: { contains: q.search, mode: 'insensitive' } } }] }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({ where, include: paymentListInclude, orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map(toPaymentListDto), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async recentPayments(tenantId: string, companyId: string, take: number): Promise<PaymentListItemDto[]> {
    const rows = await this.prisma.payment.findMany({ where: { tenantId, companyId }, include: paymentListInclude, orderBy: { createdAt: 'desc' }, take });
    return rows.map(toPaymentListDto);
  }

  toListDto(inv: Prisma.InvoiceGetPayload<{ include: typeof listInclude }>): InvoiceListItemDto {
    return {
      id: inv.id,
      documentType: inv.documentType,
      documentNumber: inv.documentNumber,
      isDownPayment: inv.isDownPayment,
      status: inv.status,
      paymentState: inv.paymentState,
      partnerId: inv.partnerId,
      partnerName: inv.partnerNameSnapshot,
      paymentTermId: inv.paymentTermId ?? null,
      paymentTermName: inv.paymentTerm?.name ?? null,
      vendorReference: inv.vendorReference,
      invoiceDate: inv.invoiceDate.toISOString(),
      dueDate: inv.dueDate?.toISOString() ?? null,
      currencyCode: inv.currencyCode,
      totalAmount: inv.totalAmount.toFixed(2),
      amountPaid: inv.amountPaid.toFixed(2),
      amountDue: inv.status === 'POSTED' ? inv.totalAmount.sub(inv.amountPaid).toFixed(2) : '0.00',
      originDocumentNumber: inv.salesOrder?.documentNumber ?? inv.purchaseOrder?.documentNumber ?? inv.reversedInvoice?.documentNumber ?? null,
      createdAt: inv.createdAt.toISOString(),
    };
  }
}

export function toRef(r: Prisma.InvoiceGetPayload<{ select: typeof invoiceRefSelect }>): InvoiceRef {
  return { ...r, totalAmount: r.totalAmount.toFixed(2) };
}

function toAllocationDto(a: Prisma.DocumentAllocationGetPayload<{ include: typeof allocationInclude }>): AllocationDto {
  return {
    id: a.id,
    amount: a.amount.toFixed(2),
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    invoiceId: a.invoiceId,
    invoiceNumber: a.invoice.documentNumber,
    paymentId: a.paymentId,
    paymentNumber: a.payment?.paymentNumber ?? null,
    creditNoteId: a.creditNoteId,
    creditNoteNumber: a.creditNote?.documentNumber ?? null,
  };
}

export function toEntryDto(e: Prisma.JournalEntryGetPayload<{ include: typeof entryInclude }>): JournalEntryDto {
  return {
    id: e.id,
    entryNumber: e.entryNumber,
    journalCode: e.journal.code,
    date: e.date.toISOString(),
    reference: e.reference,
    totalDebit: e.totalDebit.toFixed(2),
    totalCredit: e.totalCredit.toFixed(2),
    reversalOfId: e.reversalOfId,
    isReversed: Boolean(e.reversedBy),
    lines: e.lines.map((l) => ({
      accountCode: l.account.code,
      accountName: l.account.name,
      partnerName: l.partner?.name ?? null,
      label: l.label,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
    })),
  };
}

function toPaymentListDto(p: Prisma.PaymentGetPayload<{ include: typeof paymentListInclude }>): PaymentListItemDto {
  return {
    id: p.id,
    paymentNumber: p.paymentNumber,
    direction: p.direction,
    partnerType: p.partnerType as 'CUSTOMER' | 'VENDOR',
    partnerId: p.partnerId,
    partnerName: p.partner.name,
    journalCode: p.journal.code,
    method: p.method as PaymentListItemDto['method'],
    paymentDate: p.paymentDate.toISOString(),
    amount: p.amount.toFixed(2),
    reference: p.reference,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
  };
}

export function toWithholdingCertificateDto(
  c: Prisma.WithholdingCertificateGetPayload<Record<string, never>>,
  invoiceNumber: string | null,
  invoiceDocumentType: InvoiceDetailDto['documentType'],
): WithholdingCertificateDto {
  return {
    id: c.id,
    correctsCertificateId: c.correctsCertificateId ?? null,
    companyId: c.companyId,
    invoiceId: c.invoiceId,
    invoiceNumber,
    invoiceDocumentType,
    direction: c.direction,
    status: c.status,
    certificateNumber: c.certificateNumber,
    certificateDate: c.certificateDate.toISOString(),
    withholdingTaxCodeId: c.withholdingTaxCodeId,
    taxType: c.taxType,
    taxObjectCode: c.taxObjectCode,
    taxNameSnapshot: c.taxNameSnapshot,
    partnerId: c.partnerId,
    partnerNameSnapshot: c.partnerNameSnapshot,
    partnerTaxIdTypeSnapshot: c.partnerTaxIdTypeSnapshot,
    partnerTaxIdSnapshot: c.partnerTaxIdSnapshot,
    partnerNitkuSnapshot: c.partnerNitkuSnapshot,
    grossAmount: c.grossAmount.toFixed(2),
    taxRate: c.taxRate.toFixed(2),
    taxAmount: c.taxAmount.toFixed(2),
    ntpn: c.ntpn,
    settledAt: c.settledAt?.toISOString() ?? null,
    reportedPeriod: c.reportedPeriod,
    notes: c.notes,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
