import { Injectable, NotFoundException } from '@nestjs/common';
import { FinancialAccountType, Prisma } from '@prisma/client';
import type { AccountingOverviewDto, BalanceSheetDto, GeneralLedgerDto, ProfitLossDto, ReportLineDto, TrialBalanceDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { ZERO } from '../invoicing/invoicing.constants';
import { jakartaDay } from '../../common/date-range';
import { AccountingActor, addDays } from './accounts.service';
import { DEFAULT_GROUP, GROUP_LABELS, utcTimestamp } from './accounting.constants';
import { QueryLedgerDto } from './dto/accounting.dto';

interface AccountBalanceRow {
  id: string;
  code: string;
  name: string;
  type: FinancialAccountType;
  isActive: boolean;
  reportGroup: string | null;
  role: string | null;
  opening: Prisma.Decimal;
  periodDebit: Prisma.Decimal;
  periodCredit: Prisma.Decimal;
}

const EPOCH = new Date('1900-01-01T00:00:00Z');
const D = (v: unknown) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);

/** Reporting days are UTC calendar days of the entry date. `to` is inclusive. */
function day(value: string | undefined, fallback: Date): Date {
  return value ? new Date(value.slice(0, 10)) : fallback;
}
function today(): Date {
  return jakartaDay();
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Opening (before `from`) and period movements (from..to inclusive) per account, aggregated in PostgreSQL. */
  async balances(companyId: string, from: Date, to: Date): Promise<AccountBalanceRow[]> {
    const toExclusive = addDays(to, 1);
    const rows = await this.prisma.$queryRaw<AccountBalanceRow[]>`
      SELECT a.id, a.code, a.name, a.type::text AS type, a."isActive", a."reportGroup", a.role,
        COALESCE(SUM(CASE WHEN e.date < ${utcTimestamp(from)} THEN l.debit - l.credit END), 0) AS opening,
        COALESCE(SUM(CASE WHEN e.date >= ${utcTimestamp(from)} THEN l.debit END), 0) AS "periodDebit",
        COALESCE(SUM(CASE WHEN e.date >= ${utcTimestamp(from)} THEN l.credit END), 0) AS "periodCredit"
      FROM mod_acc_accounts a
      LEFT JOIN mod_acc_journal_entry_lines l ON l."accountId" = a.id
      LEFT JOIN mod_acc_journal_entries e ON e.id = l."entryId" AND e.date < ${utcTimestamp(toExclusive)}
      WHERE a."companyId" = ${companyId}
      GROUP BY a.id
      ORDER BY a.code`;
    return rows.map((r) => ({ ...r, opening: D(r.opening), periodDebit: D(r.periodDebit), periodCredit: D(r.periodCredit) }));
  }

  async generalLedger(actor: AccountingActor, q: QueryLedgerDto): Promise<GeneralLedgerDto> {
    const account = await this.prisma.financialAccount.findFirst({ where: { id: q.accountId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!account) throw new NotFoundException('Account not found');
    const from = day(q.dateFrom, EPOCH);
    const to = day(q.dateTo, today());
    const toExclusive = addDays(to, 1);
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const journal = q.journalId ? Prisma.sql`AND e."journalId" = ${q.journalId}` : Prisma.empty;

    const [[agg], rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ opening: unknown; debit: unknown; credit: unknown; n: bigint }>>`
        SELECT
          COALESCE(SUM(CASE WHEN e.date < ${utcTimestamp(from)} THEN l.debit - l.credit END), 0) AS opening,
          COALESCE(SUM(CASE WHEN e.date >= ${utcTimestamp(from)} AND e.date < ${utcTimestamp(toExclusive)} THEN l.debit END), 0) AS debit,
          COALESCE(SUM(CASE WHEN e.date >= ${utcTimestamp(from)} AND e.date < ${utcTimestamp(toExclusive)} THEN l.credit END), 0) AS credit,
          COUNT(*) FILTER (WHERE e.date >= ${utcTimestamp(from)} AND e.date < ${utcTimestamp(toExclusive)})::bigint AS n
        FROM mod_acc_journal_entry_lines l
        JOIN mod_acc_journal_entries e ON e.id = l."entryId"
        WHERE l."accountId" = ${account.id} AND l."companyId" = ${actor.companyId} ${journal}`,
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT * FROM (
          SELECT l.id AS "entryLineId", e.id AS "entryId", e."entryNumber", j.code AS "journalCode", e.date, e.reference, l.label,
            c.name AS "partnerName", l.debit, l.credit, l.sequence AS seq, e."invoiceId", e."paymentId", m.id AS "manualId",
            SUM(l.debit - l.credit) OVER (ORDER BY e.date, e."entryNumber", l.sequence ROWS UNBOUNDED PRECEDING) AS running
          FROM mod_acc_journal_entry_lines l
          JOIN mod_acc_journal_entries e ON e.id = l."entryId"
          JOIN mod_acc_journals j ON j.id = e."journalId"
          LEFT JOIN mod_contacts c ON c.id = l."partnerId"
          LEFT JOIN mod_acc_manual_entries m ON m."journalEntryId" = e.id
          WHERE l."accountId" = ${account.id} AND l."companyId" = ${actor.companyId} AND e.date >= ${utcTimestamp(from)} AND e.date < ${utcTimestamp(toExclusive)} ${journal}
        ) t
        ORDER BY t.date, t."entryNumber", t.seq
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    ]);
    const opening = D(agg?.opening);
    const debit = D(agg?.debit);
    const credit = D(agg?.credit);
    const total = Number(agg?.n ?? 0);
    return {
      account: { id: account.id, code: account.code, name: account.name, type: account.type },
      dateFrom: q.dateFrom ? from.toISOString().slice(0, 10) : null,
      dateTo: to.toISOString().slice(0, 10),
      openingBalance: opening.toFixed(2),
      periodDebit: debit.toFixed(2),
      periodCredit: credit.toFixed(2),
      closingBalance: opening.add(debit).sub(credit).toFixed(2),
      lines: {
        items: rows.map((r) => ({
          entryLineId: r.entryLineId as string,
          entryId: r.entryId as string,
          entryNumber: r.entryNumber as string,
          journalCode: r.journalCode as string,
          date: (r.date as Date).toISOString(),
          reference: r.reference as string,
          label: r.label as string,
          partnerName: (r.partnerName as string | null) ?? null,
          debit: D(r.debit).toFixed(2),
          credit: D(r.credit).toFixed(2),
          runningBalance: opening.add(D(r.running)).toFixed(2),
          source: r.invoiceId
            ? { kind: 'INVOICE' as const, id: r.invoiceId as string }
            : r.paymentId
              ? { kind: 'PAYMENT' as const, id: r.paymentId as string }
              : r.manualId
                ? { kind: 'MANUAL' as const, id: r.manualId as string }
                : { kind: 'OTHER' as const, id: null },
        })),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /** Net amounts shown on the debit or credit side by sign; totals must be equal for a balanced ledger. */
  async trialBalance(actor: AccountingActor, dateFrom?: string, dateTo?: string): Promise<TrialBalanceDto> {
    const from = day(dateFrom, EPOCH);
    const to = day(dateTo, today());
    const split = (v: Prisma.Decimal) => (v.gte(0) ? { d: v, c: ZERO } : { d: ZERO, c: v.neg() });
    // Income and expense start over with the fiscal year (the calendar year), as in Odoo: what earlier years made is not in their
    // opening balance but in one line of equity, "Previous years unallocated earnings", so that the opening totals stay equal
    const base = await this.balances(actor.companyId, from, to);
    const prior = new Map<string, Prisma.Decimal>();
    if (dateFrom) {
      const fiscalYearStart = new Date(Date.UTC(from.getUTCFullYear(), 0, 1));
      for (const r of await this.balances(actor.companyId, fiscalYearStart, to)) {
        if ((r.type === 'INCOME' || r.type === 'EXPENSE') && !r.opening.isZero()) prior.set(r.id, r.opening);
      }
    }
    const adjusted = base.map((r) => (prior.has(r.id) ? { ...r, opening: r.opening.sub(prior.get(r.id)!) } : r));
    const priorTotal = Array.from(prior.values()).reduce((s, v) => s.add(v), ZERO);
    if (!priorTotal.isZero()) {
      adjusted.push({ id: '', code: '', name: 'Previous years unallocated earnings', type: 'EQUITY', isActive: true, opening: priorTotal, periodDebit: ZERO, periodCredit: ZERO } as unknown as AccountBalanceRow);
    }
    const rows = adjusted
      .filter((r) => !r.opening.isZero() || !r.periodDebit.isZero() || !r.periodCredit.isZero())
      .map((r) => {
        const o = split(r.opening);
        const c = split(r.opening.add(r.periodDebit).sub(r.periodCredit));
        return {
          accountId: r.id,
          code: r.code,
          name: r.name,
          type: r.type,
          isActive: r.isActive,
          openingDebit: o.d,
          openingCredit: o.c,
          periodDebit: r.periodDebit,
          periodCredit: r.periodCredit,
          closingDebit: c.d,
          closingCredit: c.c,
        };
      });
    const keys = ['openingDebit', 'openingCredit', 'periodDebit', 'periodCredit', 'closingDebit', 'closingCredit'] as const;
    const fixed = (v: Record<(typeof keys)[number], Prisma.Decimal>): TrialBalanceDto['totals'] => ({
      openingDebit: v.openingDebit.toFixed(2),
      openingCredit: v.openingCredit.toFixed(2),
      periodDebit: v.periodDebit.toFixed(2),
      periodCredit: v.periodCredit.toFixed(2),
      closingDebit: v.closingDebit.toFixed(2),
      closingCredit: v.closingCredit.toFixed(2),
    });
    const totals = Object.fromEntries(keys.map((k) => [k, rows.reduce((acc, r) => acc.add(r[k]), ZERO)])) as Record<(typeof keys)[number], Prisma.Decimal>;
    return {
      dateFrom: dateFrom ? from.toISOString().slice(0, 10) : null,
      dateTo: to.toISOString().slice(0, 10),
      rows: rows.map((r) => ({
        accountId: r.accountId,
        code: r.code,
        name: r.name,
        type: r.type,
        isActive: r.isActive,
        ...fixed(r),
      })),
      totals: fixed(totals),
      isBalanced: totals.openingDebit.equals(totals.openingCredit) && totals.periodDebit.equals(totals.periodCredit) && totals.closingDebit.equals(totals.closingCredit),
    };
  }

  async profitLoss(actor: AccountingActor, dateFrom?: string, dateTo?: string, compare = false): Promise<ProfitLossDto> {
    const now = today();
    const from = day(dateFrom, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const to = day(dateTo, now);
    const length = Math.round((to.getTime() - from.getTime()) / 864e5) + 1;
    const compareTo = compare ? addDays(from, -1) : null;
    const compareFrom = compareTo ? addDays(compareTo, -(length - 1)) : null;

    const current = await this.balances(actor.companyId, from, to);
    const previous = compareFrom && compareTo ? await this.balances(actor.companyId, compareFrom, compareTo) : null;
    // Natural sign: income = credit − debit, expense = debit − credit
    const movement = (r: AccountBalanceRow) => (r.type === 'INCOME' ? r.periodCredit.sub(r.periodDebit) : r.periodDebit.sub(r.periodCredit));
    const lines = (type: FinancialAccountType): Array<ReportLineDto & { raw: Prisma.Decimal; rawCompare: Prisma.Decimal }> =>
      current
        .filter((r) => r.type === type)
        .map((r) => {
          const prev = previous?.find((p) => p.id === r.id);
          const raw = movement(r);
          const rawCompare = prev ? movement(prev) : ZERO;
          return {
            accountId: r.id,
            code: r.code,
            name: r.name,
            group: GROUP_LABELS[r.reportGroup ?? DEFAULT_GROUP[type]] ?? r.reportGroup ?? '',
            amount: raw.toFixed(2),
            compareAmount: previous ? rawCompare.toFixed(2) : null,
            raw,
            rawCompare,
          };
        })
        .filter((l) => !l.raw.isZero() || !l.rawCompare.isZero());
    const income = lines('INCOME');
    const expense = lines('EXPENSE');
    const total = (ls: typeof income, key: 'raw' | 'rawCompare') => ls.reduce((acc, l) => acc.add(l[key]), ZERO);
    const strip = (ls: typeof income): ReportLineDto[] => ls.map(({ raw: _r, rawCompare: _c, ...l }) => l);
    return {
      dateFrom: from.toISOString().slice(0, 10),
      dateTo: to.toISOString().slice(0, 10),
      compareFrom: compareFrom?.toISOString().slice(0, 10) ?? null,
      compareTo: compareTo?.toISOString().slice(0, 10) ?? null,
      income: strip(income),
      expense: strip(expense),
      totalIncome: total(income, 'raw').toFixed(2),
      totalExpense: total(expense, 'raw').toFixed(2),
      compareTotalIncome: previous ? total(income, 'rawCompare').toFixed(2) : null,
      compareTotalExpense: previous ? total(expense, 'rawCompare').toFixed(2) : null,
      netProfit: total(income, 'raw').sub(total(expense, 'raw')).toFixed(2),
      compareNetProfit: previous ? total(income, 'rawCompare').sub(total(expense, 'rawCompare')).toFixed(2) : null,
    };
  }

  /** Without year-end closing, cumulative income − expense is shown as unclosed current earnings in equity. */
  async balanceSheet(actor: AccountingActor, asOf?: string): Promise<BalanceSheetDto> {
    const date = day(asOf, today());
    const rows = await this.balances(actor.companyId, EPOCH, date);
    const balance = (r: AccountBalanceRow) => r.periodDebit.sub(r.periodCredit); // EPOCH start: opening is 0
    const section = (type: FinancialAccountType, natural: 1 | -1): ReportLineDto[] =>
      rows
        .filter((r) => r.type === type && !balance(r).isZero())
        .map((r) => ({
          accountId: r.id,
          code: r.code,
          name: r.name,
          group: GROUP_LABELS[r.reportGroup ?? DEFAULT_GROUP[type]] ?? '',
          amount: balance(r).mul(natural).toFixed(2),
          compareAmount: null,
        }));
    const assets = section('ASSET', 1);
    const liabilities = section('LIABILITY', -1);
    const equity = section('EQUITY', -1);
    const earnings = rows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').reduce((acc, r) => acc.sub(balance(r)), ZERO);
    // Odoo keeps "current year" and "previous years" unallocated earnings apart: the fiscal year is the calendar year
    const yearRows = await this.balances(actor.companyId, new Date(Date.UTC(date.getUTCFullYear(), 0, 1)), date);
    const currentYear = yearRows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').reduce((acc, r) => acc.sub(r.periodDebit.sub(r.periodCredit)), ZERO);
    const previousYears = earnings.sub(currentYear);
    if (!previousYears.isZero()) {
      equity.push({ accountId: null, code: null, name: 'Previous years earnings (not yet closed)', group: GROUP_LABELS.RETAINED_EARNINGS!, amount: previousYears.toFixed(2), compareAmount: null });
    }
    if (!currentYear.isZero() || (previousYears.isZero() && !earnings.isZero())) {
      equity.push({ accountId: null, code: null, name: 'Current year earnings (not yet closed)', group: GROUP_LABELS.RETAINED_EARNINGS!, amount: currentYear.toFixed(2), compareAmount: null });
    }
    const sumOf = (ls: ReportLineDto[]) => ls.reduce((acc, l) => acc.add(l.amount), ZERO);
    const totalAssets = sumOf(assets);
    const totalLiabilities = sumOf(liabilities);
    const totalEquity = sumOf(equity);
    const difference = totalAssets.sub(totalLiabilities.add(totalEquity));
    return {
      asOf: date.toISOString().slice(0, 10),
      assets,
      liabilities,
      equity,
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      totalEquity: totalEquity.toFixed(2),
      difference: difference.toFixed(2),
      isBalanced: difference.isZero(),
    };
  }

  async overview(actor: AccountingActor, billsNeedingReview: number): Promise<AccountingOverviewDto> {
    const now = today();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [all, month, drafts, unreconciled, locked, totals] = await Promise.all([
      this.balances(actor.companyId, EPOCH, now),
      this.balances(actor.companyId, monthStart, now),
      this.prisma.manualEntry.count({ where: { companyId: actor.companyId, status: 'DRAFT' } }),
      this.prisma.bankStatementLine.count({ where: { companyId: actor.companyId, status: { not: 'RECONCILED' } } }),
      this.prisma.accountingPeriod.count({ where: { companyId: actor.companyId, status: 'LOCKED' } }),
      this.prisma.journalEntryLine.aggregate({ where: { companyId: actor.companyId }, _sum: { debit: true, credit: true } }),
    ]);
    const cashAccounts = new Set(
      (await this.prisma.financialJournal.findMany({ where: { companyId: actor.companyId, type: { in: ['CASH', 'BANK'] } }, select: { defaultAccountId: true } }))
        .map((j) => j.defaultAccountId)
        .filter(Boolean),
    );
    const bal = (r: AccountBalanceRow) => r.periodDebit.sub(r.periodCredit);
    const byRole = (role: string) => all.filter((r) => r.role === role).reduce((acc, r) => acc.add(bal(r)), ZERO);
    return {
      cashAndBank: all.filter((r) => cashAccounts.has(r.id)).reduce((acc, r) => acc.add(bal(r)), ZERO).toFixed(2),
      receivable: byRole('RECEIVABLE').toFixed(2),
      payable: byRole('PAYABLE').neg().toFixed(2),
      monthIncome: month.filter((r) => r.type === 'INCOME').reduce((acc, r) => acc.add(r.periodCredit).sub(r.periodDebit), ZERO).toFixed(2),
      monthExpense: month.filter((r) => r.type === 'EXPENSE').reduce((acc, r) => acc.add(r.periodDebit).sub(r.periodCredit), ZERO).toFixed(2),
      draftEntries: drafts,
      unreconciledStatementLines: unreconciled,
      billsNeedingReview,
      lockedPeriods: locked,
      ledgerBalanced: D(totals._sum.debit).equals(D(totals._sum.credit)),
    };
  }
}
