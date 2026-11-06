import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CashFlowAccountLineDto,
  CashFlowLineDto,
  CashFlowLineKey,
  CashFlowMonthDto,
  CashFlowReportDto,
  CashFlowSectionDto,
  CashFlowSectionKey,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { ZERO } from '../invoicing/invoicing.constants';
import { AccountingActor, addDays } from './accounts.service';
import { utcTimestamp } from './accounting.constants';

type Activity = 'OPERATING' | 'INVESTING' | 'FINANCING';

/** Report group -> activity when the account has no explicit one (Odoo uses account tags; these are the defaults). */
const DEFAULT_ACTIVITY: Record<string, Activity> = {
  CURRENT_ASSET: 'OPERATING',
  CURRENT_LIABILITY: 'OPERATING',
  OPERATING_REVENUE: 'OPERATING',
  OTHER_INCOME: 'OPERATING',
  COST_OF_SALES: 'OPERATING',
  OPERATING_EXPENSE: 'OPERATING',
  OTHER_EXPENSE: 'OPERATING',
  FIXED_ASSET: 'INVESTING',
  OTHER_ASSET: 'INVESTING',
  LONG_TERM_LIABILITY: 'FINANCING',
  EQUITY: 'FINANCING',
  RETAINED_EARNINGS: 'FINANCING',
};

/** Layout of the Odoo 19 report: section -> lines in order. */
const LAYOUT: Array<{ key: CashFlowSectionKey; label: string; lines: Array<{ key: CashFlowLineKey; label: string }> }> = [
  {
    key: 'operating',
    label: 'Cash flows from operating activities',
    lines: [
      { key: 'advance_customers', label: 'Advance payments received from customers' },
      { key: 'received_operating', label: 'Cash received from operating activities' },
      { key: 'advance_suppliers', label: 'Advance payments made to suppliers' },
      { key: 'paid_operating', label: 'Cash paid for operating activities' },
    ],
  },
  {
    key: 'investing',
    label: 'Cash flows from investing activities',
    lines: [
      { key: 'investing_in', label: 'Cash in' },
      { key: 'investing_out', label: 'Cash out' },
    ],
  },
  {
    key: 'financing',
    label: 'Cash flows from financing activities',
    lines: [
      { key: 'financing_in', label: 'Cash in' },
      { key: 'financing_out', label: 'Cash out' },
    ],
  },
  {
    key: 'unclassified',
    label: 'Cash flows from unclassified activities',
    lines: [
      { key: 'unclassified_in', label: 'Cash in' },
      { key: 'unclassified_out', label: 'Cash out' },
    ],
  },
];

interface AccountInfo {
  id: string;
  code: string;
  name: string;
  role: string | null;
  reportGroup: string | null;
  cashFlowActivity: Activity | null;
}

const D = (v: unknown) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);
const dayOf = (value: string | undefined, fallback: Date) => (value ? new Date(value.slice(0, 10)) : fallback);

function lineKeyFor(account: AccountInfo, amount: Prisma.Decimal): CashFlowLineKey {
  const activity = account.cashFlowActivity ?? (account.reportGroup ? DEFAULT_ACTIVITY[account.reportGroup] : undefined);
  const cashIn = amount.gt(0);
  if (activity === 'OPERATING') return cashIn ? 'received_operating' : 'paid_operating';
  if (activity === 'INVESTING') return cashIn ? 'investing_in' : 'investing_out';
  if (activity === 'FINANCING') return cashIn ? 'financing_in' : 'financing_out';
  return cashIn ? 'unclassified_in' : 'unclassified_out';
}

/**
 * Cash flow statement, direct method, ported from the Odoo 19 `account.cash.flow.report.handler`:
 * every posted entry that touches a bank/cash account is split over its other lines (cash in positive). Payments of
 * invoices and bills are attributed to the accounts of the settled document in proportion to the amount settled
 * (Odoo's "reconciled moves"); what a payment holds beyond its allocations is an advance payment.
 */
@Injectable()
export class CashFlowService {
  constructor(private readonly prisma: PrismaService) {}

  async report(actor: AccountingActor, q: { dateFrom?: string; dateTo?: string; journalIds?: string[] }): Promise<CashFlowReportDto> {
    const now = new Date();
    const to = dayOf(q.dateTo, new Date(now.toISOString().slice(0, 10)));
    const from = dayOf(q.dateFrom, new Date(Date.UTC(to.getUTCFullYear(), 0, 1)));
    if (from > to) throw new BadRequestException('The start date is after the end date');
    const toExclusive = addDays(to, 1);
    const journalIds = q.journalIds ?? [];

    const liquidity = await this.liquidityAccounts(actor, journalIds);
    const liquidityIds = new Set(liquidity.map((a) => a.id));
    const empty = (): CashFlowReportDto => this.assemble(from, to, journalIds, liquidity, ZERO, new Map(), new Map(), ZERO, ZERO);
    if (liquidityIds.size === 0) return empty();

    const ids = Array.from(liquidityIds);
    const openingRows = await this.prisma.$queryRaw<Array<{ opening: Prisma.Decimal | null }>>`
      SELECT COALESCE(SUM(l.debit - l.credit), 0) AS opening
      FROM mod_acc_journal_entry_lines l JOIN mod_acc_journal_entries e ON e.id = l."entryId"
      WHERE l."companyId" = ${actor.companyId} AND l."accountId" IN (${Prisma.join(ids)}) AND e.date < ${utcTimestamp(from)}`;
    const opening = D(openingRows[0]?.opening);

    const entries = await this.prisma.journalEntry.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        date: { gte: from, lt: toExclusive },
        lines: { some: { accountId: { in: ids } } },
      },
      include: { lines: { include: { account: { select: { id: true, code: true, name: true, role: true, reportGroup: true, cashFlowActivity: true } } } } },
      orderBy: [{ date: 'asc' }, { entryNumber: 'asc' }],
    });

    // Invoices and bills settled by the payments of this period: allocations + the posting entry of each document
    const paymentIds = Array.from(new Set(entries.map((e) => e.paymentId).filter((v): v is string => Boolean(v))));
    const allocations = paymentIds.length
      ? await this.prisma.documentAllocation.findMany({
          where: { paymentId: { in: paymentIds } },
          select: { paymentId: true, invoiceId: true, amount: true, invoice: { select: { totalAmount: true } } },
        })
      : [];
    const invoiceIds = Array.from(new Set(allocations.map((a) => a.invoiceId)));
    const invoiceEntries = invoiceIds.length
      ? await this.prisma.journalEntry.findMany({
          where: { tenantId: actor.tenantId, companyId: actor.companyId, invoiceId: { in: invoiceIds }, reversalOfId: null, sourceKey: { startsWith: 'invoice:' } },
          include: { lines: { include: { account: { select: { id: true, code: true, name: true, role: true, reportGroup: true, cashFlowActivity: true } } } } },
        })
      : [];
    const postingOf = new Map(invoiceEntries.map((e) => [e.invoiceId!, e]));
    const allocationsOf = new Map<string, typeof allocations>();
    for (const a of allocations) allocationsOf.set(a.paymentId!, [...(allocationsOf.get(a.paymentId!) ?? []), a]);

    const buckets = new Map<CashFlowLineKey, Map<string, CashFlowAccountLineDto & { sort: string }>>();
    const add = (key: CashFlowLineKey, account: AccountInfo | null, amount: Prisma.Decimal, fallbackName = '') => {
      if (amount.abs().lt(0.005)) return;
      const bucket = buckets.get(key) ?? new Map();
      const id = account?.id ?? `synthetic:${key}`;
      const cur = bucket.get(id) ?? { accountId: account?.id ?? null, code: account?.code ?? null, name: account?.name ?? fallbackName, amount: '0', sort: account?.code ?? '~' };
      cur.amount = D(cur.amount).add(amount).toFixed(2);
      bucket.set(id, cur);
      buckets.set(key, bucket);
    };

    const months = new Map<string, { inflow: Prisma.Decimal; outflow: Prisma.Decimal }>();
    let net = ZERO;

    for (const e of entries) {
      const liq = e.lines.filter((l) => liquidityIds.has(l.accountId));
      const others = e.lines.filter((l) => !liquidityIds.has(l.accountId));
      const cash = liq.reduce((s, l) => s.add(l.debit).sub(l.credit), ZERO);
      if (cash.isZero()) continue; // transfers between liquidity accounts
      net = net.add(cash);
      const m = e.date.toISOString().slice(0, 7);
      const bucket = months.get(m) ?? { inflow: ZERO, outflow: ZERO };
      if (cash.gt(0)) bucket.inflow = bucket.inflow.add(cash);
      else bucket.outflow = bucket.outflow.add(cash.neg());
      months.set(m, bucket);

      // Cash-in positive contribution of every other line
      const partnerLines = others.filter((l) => l.account.role === 'RECEIVABLE' || l.account.role === 'PAYABLE');
      const direct = others.filter((l) => !partnerLines.includes(l));
      for (const l of direct) {
        const amount = l.credit.sub(l.debit);
        add(lineKeyFor(l.account, amount), l.account, amount);
      }

      if (partnerLines.length) {
        const partnerTotal = partnerLines.reduce((s, l) => s.add(l.credit).sub(l.debit), ZERO);
        let attributed = ZERO;
        // A reversal mirrors its payment, so it uses the allocations of the payment with the opposite sign
        const sign = e.reversalOfId ? -1 : 1;
        for (const a of e.paymentId ? allocationsOf.get(e.paymentId) ?? [] : []) {
          const posting = postingOf.get(a.invoiceId);
          const total = D(a.invoice.totalAmount);
          if (!posting || total.isZero()) continue;
          const lines = posting.lines.filter((l) => l.account.role !== 'RECEIVABLE' && l.account.role !== 'PAYABLE');
          const raw = lines.map((l) => ({ l, amount: l.credit.sub(l.debit).mul(D(a.amount)).div(total).toDecimalPlaces(2) }));
          // Rounding: the largest share absorbs the cent differences so the shares add up to the allocation exactly
          const expected = raw.reduce((s, r) => s.add(r.l.credit.sub(r.l.debit)), ZERO).isNegative() ? D(a.amount).neg() : D(a.amount);
          const diff = expected.sub(raw.reduce((s, r) => s.add(r.amount), ZERO));
          if (raw.length && !diff.isZero()) {
            const biggest = raw.reduce((x, y) => (y.amount.abs().gt(x.amount.abs()) ? y : x));
            biggest.amount = biggest.amount.add(diff);
          }
          for (const r of raw) {
            const amount = r.amount.mul(sign);
            attributed = attributed.add(amount);
            add(lineKeyFor(r.l.account, amount), r.l.account, amount);
          }
        }
        const remainder = partnerTotal.sub(attributed);
        if (!remainder.isZero()) {
          const receivable = partnerLines.some((l) => l.account.role === 'RECEIVABLE');
          add(receivable ? 'advance_customers' : 'advance_suppliers', null, remainder, receivable ? 'Advance payments from customers' : 'Advance payments to suppliers');
        }
      }
    }

    const liabilities = await this.currentLiabilities(actor.companyId, toExclusive);
    return this.assemble(from, to, journalIds, liquidity, opening, buckets, months, net, liabilities);
  }

  /** Bank/cash accounts: the default account of the selected (or all bank and cash) journals, plus the system cash and bank roles. */
  private async liquidityAccounts(actor: AccountingActor, journalIds: string[]) {
    const journals = await this.prisma.financialJournal.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        isActive: true,
        ...(journalIds.length ? { id: { in: journalIds } } : { type: { in: ['BANK', 'CASH'] } }),
      },
      select: { defaultAccountId: true },
    });
    const ids = journals.map((j) => j.defaultAccountId).filter((v): v is string => Boolean(v));
    return this.prisma.financialAccount.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        OR: [{ id: { in: ids } }, ...(journalIds.length ? [] : [{ role: { in: ['CASH', 'BANK'] } }])],
      },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
  }

  private async currentLiabilities(companyId: string, toExclusive: Date): Promise<Prisma.Decimal> {
    const rows = await this.prisma.$queryRaw<Array<{ total: Prisma.Decimal | null }>>`
      SELECT COALESCE(SUM(l.credit - l.debit), 0) AS total
      FROM mod_acc_journal_entry_lines l
      JOIN mod_acc_journal_entries e ON e.id = l."entryId"
      JOIN mod_acc_accounts a ON a.id = l."accountId"
      WHERE l."companyId" = ${companyId} AND a."reportGroup" = 'CURRENT_LIABILITY' AND e.date < ${utcTimestamp(toExclusive)}`;
    return D(rows[0]?.total);
  }

  private assemble(
    from: Date,
    to: Date,
    journalIds: string[],
    liquidity: Array<{ id: string; code: string; name: string }>,
    opening: Prisma.Decimal,
    buckets: Map<CashFlowLineKey, Map<string, CashFlowAccountLineDto & { sort: string }>>,
    monthly: Map<string, { inflow: Prisma.Decimal; outflow: Prisma.Decimal }>,
    net: Prisma.Decimal,
    currentLiabilities: Prisma.Decimal,
  ): CashFlowReportDto {
    const sections: CashFlowSectionDto[] = LAYOUT.map((section) => {
      const lines: CashFlowLineDto[] = section.lines.map((line) => {
        const accounts = Array.from(buckets.get(line.key)?.values() ?? [])
          .sort((a, b) => a.sort.localeCompare(b.sort))
          .map(({ sort: _sort, ...rest }) => rest);
        return { key: line.key, label: line.label, amount: accounts.reduce((s, a) => s.add(a.amount), ZERO).toFixed(2), accounts };
      });
      return { key: section.key, label: section.label, amount: lines.reduce((s, l) => s.add(l.amount), ZERO).toFixed(2), lines };
    });
    const netIncrease = sections.reduce((s, x) => s.add(x.amount), ZERO);
    const closing = opening.add(net);

    // Every month of the range, also those without movement, so the chart has no gaps
    const months: CashFlowMonthDto[] = [];
    let running = opening;
    for (let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)); cursor <= to; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) {
      const key = cursor.toISOString().slice(0, 7);
      const b = monthly.get(key) ?? { inflow: ZERO, outflow: ZERO };
      running = running.add(b.inflow).sub(b.outflow);
      months.push({ month: key, inflow: b.inflow.toFixed(2), outflow: b.outflow.toFixed(2), net: b.inflow.sub(b.outflow).toFixed(2), closingBalance: running.toFixed(2) });
    }

    return {
      dateFrom: from.toISOString().slice(0, 10),
      dateTo: to.toISOString().slice(0, 10),
      journalIds,
      liquidityAccounts: liquidity,
      openingBalance: opening.toFixed(2),
      netIncrease: netIncrease.toFixed(2),
      closingBalance: closing.toFixed(2),
      unexplainedDifference: closing.sub(opening).sub(netIncrease).toFixed(2),
      sections,
      months,
      cashRatio: {
        cash: closing.toFixed(2),
        currentLiabilities: currentLiabilities.toFixed(2),
        ratio: currentLiabilities.gt(0) ? closing.div(currentLiabilities).toFixed(2) : null,
      },
    };
  }

  /** CSV export of the statement (same lines as the screen; account rows indented). */
  toCsv(report: CashFlowReportDto): string {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const rows: string[][] = [
      ['Cash Flow Statement', `${report.dateFrom} to ${report.dateTo}`, ''],
      ['Line', 'Account', 'Amount'],
      ['Cash and cash equivalents, beginning of period', '', report.openingBalance],
    ];
    for (const s of report.sections) {
      if (s.key === 'unclassified' && D(s.amount).isZero()) continue;
      rows.push([s.label, '', s.amount]);
      for (const l of s.lines) {
        if (s.key === 'unclassified' && l.accounts.length === 0) continue;
        rows.push([`  ${l.label}`, '', l.amount]);
        for (const a of l.accounts) rows.push(['', [a.code, a.name].filter(Boolean).join(' '), a.amount]);
      }
    }
    rows.push(['Net increase in cash and cash equivalents', '', report.netIncrease]);
    if (!D(report.unexplainedDifference).isZero()) rows.push(['Unexplained difference', '', report.unexplainedDifference]);
    rows.push(['Cash and cash equivalents, closing balance', '', report.closingBalance]);
    return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
  }
}
