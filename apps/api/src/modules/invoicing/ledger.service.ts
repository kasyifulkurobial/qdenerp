import { jakartaDay } from '../../common/date-range';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { FinancialAccount, FinancialJournal, Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AccountRole, DEFAULT_ACCOUNTS, DEFAULT_JOURNALS, ZERO, money, sum } from './invoicing.constants';

type Db = Prisma.TransactionClient | PrismaService;

/** Roles subject to the tax lock date: PPN accounts and every PPh (prepaid / withholding payable) account. */
const isTaxRole = (role: string | null | undefined): boolean =>
  role === 'VAT_OUTPUT' ||
  role === 'VAT_INPUT' ||
  (role != null && (role.startsWith('PREPAID_TAX_') || role.startsWith('WITHHOLDING_PAYABLE_')));

export interface PostingLine {
  accountId: string;
  partnerId?: string | null;
  label: string;
  debit?: Prisma.Decimal;
  credit?: Prisma.Decimal;
  /** Analytic split of this line (Phase 18.8): { analyticAccountId: percent } */
  analyticDistribution?: Record<string, number> | null;
}

export interface PostingRequest {
  tenantId: string;
  companyId: string;
  journalId: string;
  /** Unique per company: the database rejects a second posting of the same business event. */
  sourceKey: string;
  date: Date;
  reference: string;
  invoiceId?: string;
  paymentId?: string;
  reversalOfId?: string;
  /** The mirror of an existing entry: its journal and accounts may have been archived since, which must not stop the correction */
  isReversal?: boolean;
  createdById: string | null;
  lines: PostingLine[];
}

/**
 * Minimal double-entry posting service (not a full accounting module).
 * Entries are insert-only; corrections are mirror entries created by `reverse`.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Idempotently create whatever operational accounts and journals are missing (by role / code).
   * Never overwrites existing records; only fills classification fields that are still empty.
   */
  async ensureDefaults(tenantId: string, companyId: string, db?: Db): Promise<void> {
    // Called inside a transaction, the completeness check runs on that transaction's own connection (a second pooled connection per
    // posting could starve the pool); only filling what is missing, which is rare, goes through the pool.
    const reader = db ?? this.prisma;
    const [accounts, journals] = await Promise.all([
      reader.financialAccount.findMany({ where: { companyId, role: { not: null } }, select: { role: true, reportGroup: true } }),
      reader.financialJournal.findMany({ where: { companyId }, select: { code: true } }),
    ]);
    const roles = new Map(accounts.map((a) => [a.role, a]));
    const codes = new Set(journals.map((j) => j.code));
    const complete = DEFAULT_ACCOUNTS.every((a) => roles.get(a.role)?.reportGroup) && DEFAULT_JOURNALS.every((j) => codes.has(j.code));
    if (complete) return;

    for (const a of DEFAULT_ACCOUNTS) {
      const existing = roles.get(a.role);
      if (!existing) {
        const claimed = await this.prisma.financialAccount.updateMany({
          where: { companyId, code: a.code, role: null },
          data: { role: a.role, reportGroup: a.reportGroup, reconcilable: a.reconcilable },
        });
        if (claimed.count === 0) {
          await this.createIgnoringRace(() =>
            this.prisma.financialAccount.create({
              data: { tenantId, companyId, code: a.code, name: a.name, type: a.type, role: a.role, reportGroup: a.reportGroup, reconcilable: a.reconcilable },
            }),
          );
        }
      } else if (!existing.reportGroup) {
        // Phase 11 accounts predate classification: fill the new, still-empty fields only
        await this.prisma.financialAccount.updateMany({
          where: { companyId, role: a.role, reportGroup: null },
          data: { reportGroup: a.reportGroup, reconcilable: a.reconcilable },
        });
      }
    }
    for (const j of DEFAULT_JOURNALS) {
      if (codes.has(j.code)) continue;
      const defaultAccountId = j.accountRole ? (await this.accountByRole(this.prisma, companyId, j.accountRole)).id : null;
      await this.createIgnoringRace(() =>
        this.prisma.financialJournal.create({ data: { tenantId, companyId, code: j.code, name: j.name, type: j.type, defaultAccountId } }),
      );
    }
  }

  /**
   * Reject postings dated inside a locked accounting period or on or before a lock date of the company (all posting paths go
   * through `post`). `scope`: the type of journal and whether the entry carries tax, which the sales, purchase and tax lock dates ask for.
   */
  async assertPeriodOpen(db: Db, companyId: string, date: Date, scope: { journalType?: string; taxed?: boolean } = {}): Promise<void> {
    const day = jakartaDay(date);
    const locked = await db.accountingPeriod.findFirst({
      where: { companyId, status: 'LOCKED', startDate: { lte: day }, endDate: { gte: day } },
      select: { name: true },
    });
    if (locked) {
      throw new BadRequestException(`Accounting period "${locked.name}" is locked. Transactions dated ${day.toISOString().slice(0, 10)} cannot be posted.`);
    }
    await this.assertLockDates(db, companyId, day, scope);
  }

  /** The lock dates of the company (Odoo 19): hard, fiscal year, tax, sales and purchase. */
  async assertLockDates(db: Db, companyId: string, day: Date, scope: { journalType?: string; taxed?: boolean }): Promise<void> {
    const locks = await db.accountingLockDates.findUnique({ where: { companyId } });
    if (!locks) return;
    const on = (d: Date | null) => d !== null && day.getTime() <= d.getTime();
    const date = day.toISOString().slice(0, 10);
    const lockedBy = (label: string, d: Date | null) => new BadRequestException(`Transactions dated ${date} cannot be posted: the ${label} lock date is ${d!.toISOString().slice(0, 10)}.`);
    if (on(locks.hardLockDate)) throw lockedBy('hard', locks.hardLockDate);
    if (on(locks.fiscalLockDate)) throw lockedBy('fiscal year', locks.fiscalLockDate);
    if (scope.journalType === 'SALES' && on(locks.saleLockDate)) throw lockedBy('sales', locks.saleLockDate);
    if (scope.journalType === 'PURCHASE' && on(locks.purchaseLockDate)) throw lockedBy('purchase', locks.purchaseLockDate);
    if (scope.taxed && on(locks.taxLockDate)) throw lockedBy('tax', locks.taxLockDate);
  }

  /**
   * Cancelling a posted document reverses its entries with a mirror dated today, which passes the period check of `post`
   * and would undo a closed period from the outside. A document whose entries sit in a locked period cannot be cancelled
   * (Odoo refuses to reset a posted move inside the lock date); correct it with a credit note or a refund instead.
   */
  async assertOriginalsInOpenPeriod(db: Db, params: { tenantId: string; companyId: string; where: Prisma.JournalEntryWhereInput; what: string }): Promise<void> {
    const entries = await db.journalEntry.findMany({
      where: { ...params.where, tenantId: params.tenantId, companyId: params.companyId, reversalOfId: null, reversedBy: { is: null } },
      select: { date: true, entryNumber: true, journal: { select: { type: true } }, lines: { select: { account: { select: { role: true } } } } },
    });
    for (const e of entries) {
      const day = jakartaDay(e.date);
      const locked = await db.accountingPeriod.findFirst({
        where: { companyId: params.companyId, status: 'LOCKED', startDate: { lte: day }, endDate: { gte: day } },
        select: { name: true },
      });
      if (locked) {
        throw new BadRequestException(
          `${params.what} was posted in the locked accounting period "${locked.name}" (entry ${e.entryNumber}, ${day.toISOString().slice(0, 10)}) and cannot be cancelled. Issue a credit note or a refund instead.`,
        );
      }
      try {
        await this.assertLockDates(db, params.companyId, day, { journalType: e.journal.type, taxed: e.lines.some((l) => isTaxRole(l.account.role)) });
      } catch (err) {
        if (err instanceof BadRequestException) {
          throw new BadRequestException(`${params.what} was posted on a date that is locked (entry ${e.entryNumber}, ${day.toISOString().slice(0, 10)}) and cannot be cancelled. Issue a credit note or a refund instead.`);
        }
        throw err;
      }
    }
  }

  async accountByRole(db: Db, companyId: string, role: AccountRole): Promise<FinancialAccount> {
    const account = await db.financialAccount.findUnique({ where: { companyId_role: { companyId, role } } });
    if (!account || !account.isActive) {
      throw new BadRequestException(`The financial account for role ${role} is missing or inactive`);
    }
    return account;
  }

  async journalByCode(db: Db, companyId: string, code: string): Promise<FinancialJournal> {
    const journal = await db.financialJournal.findUnique({ where: { companyId_code: { companyId, code } } });
    if (!journal || !journal.isActive) throw new BadRequestException(`Journal ${code} is missing or inactive`);
    return journal;
  }

  /** Validate and insert a balanced entry inside the caller's transaction. */
  async post(tx: Prisma.TransactionClient, request: PostingRequest): Promise<string> {
    // The entry belongs to the Jakarta day of its date (a posting at 03:00 on the 1st is dated the 1st)
    const req: PostingRequest = { ...request, date: jakartaDay(request.date) };
    const lines = req.lines
      .map((l) => ({ ...l, debit: money(l.debit ?? ZERO), credit: money(l.credit ?? ZERO) }))
      .filter((l) => !(l.debit.isZero() && l.credit.isZero()));

    if (lines.length < 2) throw new BadRequestException('A journal entry needs at least two lines');
    for (const l of lines) {
      if (l.debit.isNegative() || l.credit.isNegative() || (!l.debit.isZero() && !l.credit.isZero())) {
        throw new BadRequestException('Each journal line may only hold a positive debit or credit');
      }
    }
    const totalDebit = sum(lines.map((l) => l.debit));
    const totalCredit = sum(lines.map((l) => l.credit));
    if (!totalDebit.equals(totalCredit)) {
      throw new BadRequestException(`The journal entry is not balanced: debit ${totalDebit.toFixed(2)} ≠ credit ${totalCredit.toFixed(2)}`);
    }

    const [journal, accounts] = await Promise.all([
      tx.financialJournal.findFirst({ where: { id: req.journalId, tenantId: req.tenantId, companyId: req.companyId, ...(req.isReversal ? {} : { isActive: true }) } }),
      tx.financialAccount.findMany({
        where: { id: { in: Array.from(new Set(lines.map((l) => l.accountId))) }, tenantId: req.tenantId, companyId: req.companyId, ...(req.isReversal ? {} : { isActive: true }) },
        select: { id: true, role: true },
      }),
    ]);
    if (!journal) throw new BadRequestException('Journal not found, inactive, or belongs to another company');
    if (accounts.length !== new Set(lines.map((l) => l.accountId)).size) {
      throw new BadRequestException('Journal account not found, inactive, or belongs to another company');
    }

    await this.assertPeriodOpen(tx, req.companyId, req.date, {
      journalType: journal.type,
      taxed: accounts.some((a) => isTaxRole(a.role)),
    });
    const entryNumber = await this.nextEntryNumber(tx, req.tenantId, req.companyId, journal.code, req.date);
    try {
      const entry = await tx.journalEntry.create({
        data: {
          tenantId: req.tenantId,
          companyId: req.companyId,
          journalId: journal.id,
          entryNumber,
          sourceKey: req.sourceKey,
          date: req.date,
          reference: req.reference.slice(0, 255),
          invoiceId: req.invoiceId,
          paymentId: req.paymentId,
          reversalOfId: req.reversalOfId,
          totalDebit,
          totalCredit,
          createdById: req.createdById,
          lines: {
            create: lines.map((l, i) => ({
              tenantId: req.tenantId,
              companyId: req.companyId,
              sequence: i + 1,
              accountId: l.accountId,
              partnerId: l.partnerId ?? null,
              label: l.label.slice(0, 255),
              debit: l.debit,
              credit: l.credit,
            })),
          },
        },
      });
      await this.postAnalyticLines(tx, req, entry.id, lines);
      return entry.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('This transaction is already posted to the journal');
      }
      throw err;
    }
  }

  /**
   * Analytic rows for the lines that carry a distribution: amount = (credit - debit) x percent, so income is
   * positive and expense negative. Rows are insert-only; a reversal mirrors them (see `reverseEntries`).
   */
  private async postAnalyticLines(
    tx: Prisma.TransactionClient,
    req: PostingRequest,
    entryId: string,
    lines: Array<PostingLine & { debit: Prisma.Decimal; credit: Prisma.Decimal }>,
  ): Promise<void> {
    if (!lines.some((l) => l.analyticDistribution && Object.keys(l.analyticDistribution).length)) return;
    const accountIds = Array.from(new Set(lines.flatMap((l) => Object.keys(l.analyticDistribution ?? {}))));
    const accounts = await tx.analyticAccount.findMany({
      where: { id: { in: accountIds }, tenantId: req.tenantId, companyId: req.companyId },
      select: { id: true, planId: true },
    });
    const planOf = new Map(accounts.map((a) => [a.id, a.planId]));
    const typeOf = new Map(
      (await tx.financialAccount.findMany({ where: { id: { in: Array.from(new Set(lines.map((l) => l.accountId))) } }, select: { id: true, type: true } })).map((a) => [a.id, a.type]),
    );
    const saved = await tx.journalEntryLine.findMany({ where: { entryId }, orderBy: { sequence: 'asc' }, select: { id: true } });
    const rows: Prisma.AnalyticLineCreateManyInput[] = [];
    lines.forEach((l, i) => {
      for (const [accountId, percent] of Object.entries(l.analyticDistribution ?? {})) {
        const planId = planOf.get(accountId);
        if (!planId) throw new BadRequestException('An analytic account is missing or belongs to another company');
        rows.push({
          tenantId: req.tenantId,
          companyId: req.companyId,
          accountId,
          planId,
          entryId,
          entryLineId: saved[i]?.id ?? null,
          invoiceId: req.invoiceId ?? null,
          partnerId: l.partnerId ?? null,
          date: req.date,
          label: l.label.slice(0, 255),
          kind: typeOf.get(l.accountId) === 'INCOME' ? 'INCOME' : typeOf.get(l.accountId) === 'EXPENSE' ? 'EXPENSE' : l.credit.gt(l.debit) ? 'INCOME' : 'EXPENSE',
          percent: new Prisma.Decimal(percent),
          amount: l.credit.sub(l.debit).mul(percent).div(100).toDecimalPlaces(2),
        });
      }
    });
    if (rows.length) await tx.analyticLine.createMany({ data: rows });
  }

  /**
   * Lock the journal entries that match `where` (FOR UPDATE, in id order). Whoever reverses an entry and whoever matches one of its
   * lines with a bank statement take this lock before they look at the other's work, so "reversed" and "matched" cannot both pass.
   */
  async lockEntries(tx: Prisma.TransactionClient, params: { tenantId: string; companyId: string; where: Prisma.JournalEntryWhereInput }): Promise<void> {
    const rows = await tx.journalEntry.findMany({ where: { ...params.where, tenantId: params.tenantId, companyId: params.companyId }, select: { id: true }, orderBy: { id: 'asc' } });
    for (const row of rows) await tx.$queryRaw`SELECT id FROM mod_acc_journal_entries WHERE id = ${row.id} FOR UPDATE`;
  }

  /** Post the exact mirror of every non-reversed entry with the given source prefix. */
  async reverseEntries(
    tx: Prisma.TransactionClient,
    params: { tenantId: string; companyId: string; where: Prisma.JournalEntryWhereInput; reason: string; createdById: string | null; date: Date },
  ): Promise<number> {
    // Take the entry locks here, whatever the caller did: a bank match checks that the entry is not reversed under the same lock, so a
    // caller that reverses without it (the unmatch of a reconcile model) could leave a match on a reversed entry. A second lock of the
    // same row in the same transaction is free.
    await this.lockEntries(tx, { tenantId: params.tenantId, companyId: params.companyId, where: params.where });
    const entries = await tx.journalEntry.findMany({
      where: { ...params.where, tenantId: params.tenantId, companyId: params.companyId, reversalOfId: null, reversedBy: { is: null } },
      include: { lines: true },
    });
    for (const e of entries) {
      const analytic = await tx.analyticLine.findMany({ where: { entryId: e.id } });
      const mirrorId = await this.post(tx, {
        tenantId: params.tenantId,
        companyId: params.companyId,
        journalId: e.journalId,
        sourceKey: `${e.sourceKey}:reversal`,
        date: params.date,
        reference: `Pembalikan ${e.entryNumber}: ${params.reason}`,
        invoiceId: e.invoiceId ?? undefined,
        paymentId: e.paymentId ?? undefined,
        reversalOfId: e.id,
        isReversal: true,
        createdById: params.createdById,
        lines: e.lines.map((l) => ({ accountId: l.accountId, partnerId: l.partnerId, label: `Pembalikan: ${l.label}`, debit: l.credit, credit: l.debit })),
      });
      if (analytic.length) {
        // The mirror keeps the line order, so the analytic rows follow the same sequence numbers
        const bySeq = new Map(e.lines.map((l) => [l.id, l.sequence]));
        const mirrorLines = await tx.journalEntryLine.findMany({ where: { entryId: mirrorId }, select: { id: true, sequence: true } });
        const idBySeq = new Map(mirrorLines.map((m) => [m.sequence, m.id]));
        await tx.analyticLine.createMany({
          data: analytic.map((a) => ({
            tenantId: a.tenantId,
            companyId: a.companyId,
            accountId: a.accountId,
            planId: a.planId,
            entryId: mirrorId,
            entryLineId: (a.entryLineId && idBySeq.get(bySeq.get(a.entryLineId) ?? -1)) || null,
            invoiceId: a.invoiceId,
            partnerId: a.partnerId,
            date: jakartaDay(params.date),
            label: `Pembalikan: ${a.label}`.slice(0, 255),
            kind: a.kind,
            percent: a.percent,
            amount: a.amount.neg(),
          })),
        });
      }
    }
    return entries.length;
  }

  private async nextEntryNumber(tx: Prisma.TransactionClient, tenantId: string, companyId: string, journalCode: string, date: Date): Promise<string> {
    const year = jakartaDay(date).getUTCFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId, type: `JOURNAL_${journalCode}`, year } },
      create: { tenantId, companyId, type: `JOURNAL_${journalCode}`, year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `${journalCode}/JE/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  private async createIgnoringRace(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }
}
