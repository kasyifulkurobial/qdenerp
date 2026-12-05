import { jakartaDay } from '../../common/date-range';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AgedPartnerBalanceDto,
  FinancialAccountDto,
  FinancialJournalDto,
  InvoicingOverviewDto,
  PartnerBalanceRowDto,
  PartnerLedgerDto,
  PartnerLedgerLineDto,
  PartnerLedgerPartnerDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { InvoicingRepository } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { InvoicingActor } from './invoices.service';
import { ZERO } from './invoicing.constants';
import { CreatePaymentJournalDto, UpdateAccountDto } from './dto/invoicing.dto';

@Injectable()
export class InvoicingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
  ) {}

  async overview(actor: InvoicingActor): Promise<InvoicingOverviewDto> {
    const base = { tenantId: actor.tenantId, companyId: actor.companyId };
    const today = jakartaDay();
    // Open credit notes that are not yet applied reduce what the partner owes (same netting as the aged balances)
    const due = async (documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL', overdue: boolean) => {
      const creditType = documentType === 'CUSTOMER_INVOICE' ? 'CUSTOMER_CREDIT_NOTE' : 'VENDOR_CREDIT_NOTE';
      const open = async (type: 'CUSTOMER_INVOICE' | 'VENDOR_BILL' | 'CUSTOMER_CREDIT_NOTE' | 'VENDOR_CREDIT_NOTE') => {
        const agg = await this.prisma.invoice.aggregate({
          where: { ...base, documentType: type, status: 'POSTED', paymentState: { not: 'PAID' }, ...(overdue ? { dueDate: { lt: today } } : {}) },
          _sum: { totalAmount: true, amountPaid: true },
        });
        return (agg._sum.totalAmount ?? ZERO).sub(agg._sum.amountPaid ?? ZERO);
      };
      const [invoiced, credited] = await Promise.all([open(documentType), open(creditType)]);
      return invoiced.sub(credited).toFixed(2);
    };
    const count = (documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL', where: Prisma.InvoiceWhereInput) =>
      this.prisma.invoice.count({ where: { ...base, documentType, ...where } });

    const [receivableDue, receivableOverdue, payableDue, payableOverdue, draftCustomerInvoices, draftVendorBills, unpaidCustomerInvoices, unpaidVendorBills, recentPayments] =
      await Promise.all([
        due('CUSTOMER_INVOICE', false),
        due('CUSTOMER_INVOICE', true),
        due('VENDOR_BILL', false),
        due('VENDOR_BILL', true),
        count('CUSTOMER_INVOICE', { status: 'DRAFT' }),
        count('VENDOR_BILL', { status: 'DRAFT' }),
        count('CUSTOMER_INVOICE', { status: 'POSTED', paymentState: { not: 'PAID' } }),
        count('VENDOR_BILL', { status: 'POSTED', paymentState: { not: 'PAID' } }),
        this.repo.recentPayments(actor.tenantId, actor.companyId, 8),
      ]);
    const openCredit = async (partnerType: 'CUSTOMER' | 'VENDOR') =>
      (await this.repo.unallocatedPayments(this.prisma, actor.tenantId, actor.companyId, { partnerType, direction: partnerType === 'CUSTOMER' ? 'INBOUND' : 'OUTBOUND' })).reduce((s, r) => s.add(r.unallocated), ZERO);
    const [receivableCredit, payableCredit] = await Promise.all([openCredit('CUSTOMER'), openCredit('VENDOR')]);
    return {
      receivableDue: new Prisma.Decimal(receivableDue).sub(receivableCredit).toFixed(2),
      payableDue: new Prisma.Decimal(payableDue).sub(payableCredit).toFixed(2),
      receivableOverdue, payableOverdue, draftCustomerInvoices, draftVendorBills, unpaidCustomerInvoices, unpaidVendorBills, recentPayments };
  }

  /** Outstanding per partner from posted documents (credit notes net against invoices of the same side), bucketed by days overdue relative to `asOf`. */
  async partnerBalances(actor: InvoicingActor, side: 'CUSTOMER' | 'VENDOR', asOf?: string): Promise<PartnerBalanceRowDto[]> {
    const [debitType, creditType] = side === 'CUSTOMER' ? ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] : ['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'];
    const asOfStr = asOf ? asOf.slice(0, 10) : jakartaDay().toISOString().slice(0, 10);
    const asOfDate = new Date(`${asOfStr}T00:00:00Z`);

    // For a date in the past the report is rebuilt as of that date: only documents dated up to it (a document cancelled later
    // was still open then), and only what had been paid or credited by then. Today or later: the current state.
    const historical = asOfStr < jakartaDay().toISOString().slice(0, 10);
    const asOfEnd = new Date(asOfDate.getTime() + 86400000);
    const docs = await this.prisma.invoice.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: { in: [debitType, creditType] as ('CUSTOMER_INVOICE' | 'CUSTOMER_CREDIT_NOTE' | 'VENDOR_BILL' | 'VENDOR_CREDIT_NOTE')[] },
        ...(historical
          ? { invoiceDate: { lt: asOfEnd }, OR: [{ status: 'POSTED' as const }, { status: 'CANCELLED' as const, postedAt: { not: null }, cancelledAt: { gte: asOfEnd } }] }
          : { status: 'POSTED' as const }),
      },
      include: { partner: { select: { name: true } } },
    });
    const paidAsOf = new Map<string, Prisma.Decimal>();
    if (historical && docs.length > 0) {
      const ids = docs.map((d) => d.id);
      const allocations = await this.prisma.documentAllocation.findMany({
        where: { tenantId: actor.tenantId, companyId: actor.companyId, OR: [{ invoiceId: { in: ids } }, { creditNoteId: { in: ids } }] },
        include: { payment: { select: { paymentDate: true } } },
      });
      for (const a of allocations) {
        const happened = a.payment?.paymentDate ?? a.createdAt; // a credit note settles when it is posted
        const stillApplied = a.status === 'ACTIVE' || a.updatedAt >= asOfEnd;
        if (!(happened < asOfEnd && stillApplied)) continue;
        for (const docId of [a.invoiceId, a.creditNoteId]) {
          if (docId) paidAsOf.set(docId, (paidAsOf.get(docId) ?? ZERO).add(a.amount));
        }
      }
    }

    const map = new Map<
      string,
      {
        partnerName: string;
        documentCount: number;
        current: Prisma.Decimal;
        days1To30: Prisma.Decimal;
        days31To60: Prisma.Decimal;
        days61To90: Prisma.Decimal;
        daysOver90: Prisma.Decimal;
      }
    >();

    const place = (partnerId: string, partnerName: string, signed: Prisma.Decimal, daysOverdue: number) => {
      let entry = map.get(partnerId);
      if (!entry) {
        entry = { partnerName, documentCount: 0, current: ZERO, days1To30: ZERO, days31To60: ZERO, days61To90: ZERO, daysOver90: ZERO };
        map.set(partnerId, entry);
      }
      entry.documentCount += 1;
      if (daysOverdue <= 0) entry.current = entry.current.add(signed);
      else if (daysOverdue <= 30) entry.days1To30 = entry.days1To30.add(signed);
      else if (daysOverdue <= 60) entry.days31To60 = entry.days31To60.add(signed);
      else if (daysOverdue <= 90) entry.days61To90 = entry.days61To90.add(signed);
      else entry.daysOver90 = entry.daysOver90.add(signed);
    };

    for (const d of docs) {
      const open = d.totalAmount.sub(historical ? (paidAsOf.get(d.id) ?? ZERO) : d.amountPaid);
      if (open.isZero()) continue;
      const signed = d.documentType === debitType ? open : open.neg();
      const dueStr = (d.dueDate ?? d.invoiceDate).toISOString().slice(0, 10);
      const dueDate = new Date(`${dueStr}T00:00:00Z`);
      const daysOverdue = Math.floor((asOfDate.getTime() - dueDate.getTime()) / 86400000);

      place(d.partnerId, d.partner.name, signed, daysOverdue);
    }

    // A payment that is not applied to any document (an advance, an overpayment) is an open credit of the partner, aged by its date
    const credits = await this.repo.unallocatedPayments(this.prisma, actor.tenantId, actor.companyId, {
      partnerType: side,
      direction: side === 'CUSTOMER' ? 'INBOUND' : 'OUTBOUND',
      ...(historical ? { asOf: asOfDate } : {}),
    });
    if (credits.length > 0) {
      const names = new Map((await this.prisma.contact.findMany({ where: { id: { in: credits.map((c) => c.partnerId) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
      for (const c of credits) {
        const daysOverdue = Math.floor((asOfDate.getTime() - jakartaDay(c.paymentDate).getTime()) / 86400000);
        place(c.partnerId, names.get(c.partnerId) ?? '-', c.unallocated.neg(), daysOverdue);
      }
    }

    return Array.from(map.entries())
      .map(([partnerId, v]) => {
        const overdue = v.days1To30.add(v.days31To60).add(v.days61To90).add(v.daysOver90);
        const total = v.current.add(overdue);
        return {
          partnerId,
          partnerName: v.partnerName,
          side,
          documentCount: v.documentCount,
          current: v.current.toFixed(2),
          days1To30: v.days1To30.toFixed(2),
          days31To60: v.days31To60.toFixed(2),
          days61To90: v.days61To90.toFixed(2),
          daysOver90: v.daysOver90.toFixed(2),
          overdueAmount: overdue.toFixed(2),
          amountDue: total.toFixed(2),
          _sortTotal: total,
        };
      })
      .sort((a, b) => b._sortTotal.comparedTo(a._sortTotal))
      .map(({ _sortTotal: _s, ...row }) => row);
  }

  /** Aged Receivable / Payable summary with grand totals across all aging buckets. */
  async agedBalances(actor: InvoicingActor, side: 'CUSTOMER' | 'VENDOR', asOf?: string): Promise<AgedPartnerBalanceDto> {
    const asOfStr = asOf ? asOf.slice(0, 10) : jakartaDay().toISOString().slice(0, 10);
    const rows = await this.partnerBalances(actor, side, asOfStr);
    const sum = (key: 'current' | 'days1To30' | 'days31To60' | 'days61To90' | 'daysOver90' | 'overdueAmount' | 'amountDue') =>
      rows.reduce((acc, r) => acc.add(new Prisma.Decimal(r[key] ?? '0')), ZERO).toFixed(2);
    return {
      asOf: asOfStr,
      side,
      rows,
      totals: {
        current: sum('current'),
        days1To30: sum('days1To30'),
        days31To60: sum('days31To60'),
        days61To90: sum('days61To90'),
        daysOver90: sum('daysOver90'),
        overdueAmount: sum('overdueAmount'),
        amountDue: sum('amountDue'),
      },
    };
  }

  /** Partner Ledger across control accounts (Receivable 1100, Customer Down Payment 2200, Payable 2100). */
  async partnerLedger(
    actor: InvoicingActor,
    q: { side?: 'CUSTOMER' | 'VENDOR' | 'ALL'; partnerId?: string; dateFrom?: string; dateTo?: string },
  ): Promise<PartnerLedgerDto> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const side = q.side === 'CUSTOMER' || q.side === 'VENDOR' ? q.side : 'ALL';
    const roles =
      side === 'CUSTOMER'
        ? ['RECEIVABLE', 'CUSTOMER_DOWN_PAYMENT']
        : side === 'VENDOR'
          ? ['PAYABLE']
          : ['RECEIVABLE', 'CUSTOMER_DOWN_PAYMENT', 'PAYABLE'];

    const dateFromStr = q.dateFrom ? q.dateFrom.slice(0, 10) : null;
    const dateToStr = q.dateTo ? q.dateTo.slice(0, 10) : jakartaDay().toISOString().slice(0, 10);
    const fromDate = dateFromStr ? new Date(`${dateFromStr}T00:00:00Z`) : new Date('1900-01-01T00:00:00Z');
    const toDateExclusive = new Date(`${dateToStr}T00:00:00Z`);
    toDateExclusive.setUTCDate(toDateExclusive.getUTCDate() + 1);

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        partnerId: q.partnerId ? q.partnerId : { not: null },
        account: { role: { in: roles } },
        // Reversed entries and their reversals stay: a document that was open at the date was open then, and the totals tie to the General Ledger
        entry: {
          date: { lt: toDateExclusive },
        },
      },
      include: {
        account: { select: { code: true, name: true } },
        partner: { select: { id: true, name: true } },
        entry: {
          select: {
            id: true,
            entryNumber: true,
            date: true,
            reference: true,
            invoiceId: true,
            paymentId: true,
            journal: { select: { code: true } },
            manualEntry: { select: { id: true } },
          },
        },
      },
      orderBy: [{ entry: { date: 'asc' } }, { entry: { entryNumber: 'asc' } }, { sequence: 'asc' }],
    });

    const partnerMap = new Map<
      string,
      {
        partnerId: string;
        partnerName: string;
        opening: Prisma.Decimal;
        periodDebit: Prisma.Decimal;
        periodCredit: Prisma.Decimal;
        running: Prisma.Decimal;
        lines: PartnerLedgerLineDto[];
      }
    >();

    for (const l of lines) {
      if (!l.partnerId || !l.partner) continue;
      let p = partnerMap.get(l.partnerId);
      if (!p) {
        p = {
          partnerId: l.partnerId,
          partnerName: l.partner.name,
          opening: ZERO,
          periodDebit: ZERO,
          periodCredit: ZERO,
          running: ZERO,
          lines: [],
        };
        partnerMap.set(l.partnerId, p);
      }

      const delta = l.debit.sub(l.credit);
      if (l.entry.date < fromDate) {
        p.opening = p.opening.add(delta);
        p.running = p.opening;
      } else {
        p.periodDebit = p.periodDebit.add(l.debit);
        p.periodCredit = p.periodCredit.add(l.credit);
        p.running = p.running.add(delta);
        const source = l.entry.invoiceId
          ? { kind: 'INVOICE' as const, id: l.entry.invoiceId }
          : l.entry.paymentId
            ? { kind: 'PAYMENT' as const, id: l.entry.paymentId }
            : l.entry.manualEntry?.id
              ? { kind: 'MANUAL' as const, id: l.entry.manualEntry.id }
              : { kind: 'OTHER' as const, id: null };
        p.lines.push({
          entryLineId: l.id,
          entryId: l.entry.id,
          entryNumber: l.entry.entryNumber,
          journalCode: l.entry.journal.code,
          accountCode: l.account.code,
          accountName: l.account.name,
          date: l.entry.date.toISOString().slice(0, 10),
          reference: l.entry.reference,
          label: l.label,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
          runningBalance: p.running.toFixed(2),
          source,
        });
      }
    }

    const partners: PartnerLedgerPartnerDto[] = Array.from(partnerMap.values())
      .filter((p) => !p.opening.isZero() || p.lines.length > 0)
      .sort((a, b) => a.partnerName.localeCompare(b.partnerName))
      .map((p) => ({
        partnerId: p.partnerId,
        partnerName: p.partnerName,
        openingBalance: p.opening.toFixed(2),
        periodDebit: p.periodDebit.toFixed(2),
        periodCredit: p.periodCredit.toFixed(2),
        closingBalance: p.opening.add(p.periodDebit).sub(p.periodCredit).toFixed(2),
        lines: p.lines,
      }));

    const sum = (key: 'openingBalance' | 'periodDebit' | 'periodCredit' | 'closingBalance') =>
      partners.reduce((acc, p) => acc.add(new Prisma.Decimal(p[key])), ZERO).toFixed(2);

    return {
      dateFrom: dateFromStr,
      dateTo: dateToStr,
      side,
      partners,
      totals: {
        openingBalance: sum('openingBalance'),
        periodDebit: sum('periodDebit'),
        periodCredit: sum('periodCredit'),
        closingBalance: sum('closingBalance'),
      },
    };
  }

  // -------------------------------------------------------------
  // CONFIGURATION
  // -------------------------------------------------------------

  async accounts(actor: InvoicingActor, withBalance = true): Promise<FinancialAccountDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const [accounts, sums] = await Promise.all([
      this.prisma.financialAccount.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, orderBy: { code: 'asc' } }),
      this.prisma.journalEntryLine.groupBy({ by: ['accountId'], where: { tenantId: actor.tenantId, companyId: actor.companyId }, _sum: { debit: true, credit: true } }),
    ]);
    return accounts.map((a) => {
      const s = sums.find((x) => x.accountId === a.id);
      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        role: a.role,
        isActive: a.isActive,
        // The balance is a ledger figure: it needs accounting.read, not just the invoicing screens
        balance: withBalance ? (s?._sum.debit ?? ZERO).sub(s?._sum.credit ?? ZERO).toFixed(2) : null,
      };
    });
  }

  async journals(actor: InvoicingActor): Promise<FinancialJournalDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.financialJournal.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { defaultAccount: { select: { code: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((j) => ({
      id: j.id,
      code: j.code,
      name: j.name,
      type: j.type,
      defaultAccountId: j.defaultAccountId,
      defaultAccountCode: j.defaultAccount?.code ?? null,
      isActive: j.isActive,
    }));
  }

  /** Additional cash/bank journal with its own asset account (e.g. a second bank account). */
  async createPaymentJournal(actor: InvoicingActor, dto: CreatePaymentJournalDto): Promise<FinancialJournalDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const code = dto.code.toUpperCase();
    try {
      await this.prisma.$transaction(async (tx) => {
        const account = await tx.financialAccount.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, code: dto.accountCode, name: dto.name.trim(), type: 'ASSET' },
        });
        await tx.financialJournal.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, code, name: dto.name.trim(), type: dto.type, defaultAccountId: account.id },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('The journal code or account code is already used');
      }
      throw err;
    }
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'invoicing.journal.created', entity: 'FinancialJournal', entityId: code, payload: { ...dto } });
    return this.journals(actor);
  }

  async renameAccount(actor: InvoicingActor, id: string, dto: UpdateAccountDto, withBalance = false): Promise<FinancialAccountDto[]> {
    const account = await this.prisma.financialAccount.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!account) throw new NotFoundException('Account not found');
    await this.prisma.financialAccount.update({ where: { id }, data: { name: dto.name.trim() } });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'invoicing.account.renamed', entity: 'FinancialAccount', entityId: id, payload: { from: account.name, to: dto.name.trim() } });
    return this.accounts(actor, withBalance);
  }
}
