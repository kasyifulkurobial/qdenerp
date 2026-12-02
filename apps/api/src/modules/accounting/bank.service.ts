import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { AutoMatchResult, CreateStatementLinesResult, ImportBankCsvResult, PageResult, ReconciliationCandidateDto, StatementLineDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { ZERO, formatIdr, money } from '../invoicing/invoicing.constants';
import { AccountingActor, AccountsService } from './accounts.service';
import { LedgerService } from '../invoicing/ledger.service';
import { utcTimestamp } from './accounting.constants';
import { CreateMatchDto, CreateStatementLinesDto, ImportBankCsvDto, QueryStatementLinesDto } from './dto/accounting.dto';
import { parseBankStatementCsv } from './bank-csv-parser';

const TX = { timeout: 20000, maxWait: 10000 };

const lineInclude = {
  journal: { select: { code: true } },
  matches: { orderBy: { createdAt: 'asc' }, include: { entryLine: { select: { entry: { select: { entryNumber: true } } } } } },
} satisfies Prisma.BankStatementLineInclude;

function statusFor(amount: Prisma.Decimal, reconciled: Prisma.Decimal): 'UNRECONCILED' | 'PARTIAL' | 'RECONCILED' {
  if (reconciled.isZero()) return 'UNRECONCILED';
  return reconciled.gte(amount.abs()) ? 'RECONCILED' : 'PARTIAL';
}

/**
 * Manual bank statements and reconciliation against posted ledger lines on the journal's bank/cash account.
 * Convention: statement amount > 0 is money in (debit on the bank account), < 0 is money out (credit).
 * Matching never edits invoices, payments or journal entries; it only records auditable match rows.
 */
@Injectable()
export class BankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly ledger: LedgerService,
  ) {}

  async list(actor: AccountingActor, q: QueryStatementLinesDto): Promise<PageResult<StatementLineDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where: Prisma.BankStatementLineWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.journalId ? { journalId: q.journalId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.bankStatementLine.count({ where }),
      this.prisma.bankStatementLine.findMany({ where, include: lineInclude, orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map(toDto), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async get(actor: AccountingActor, id: string): Promise<StatementLineDto> {
    const row = await this.prisma.bankStatementLine.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: lineInclude });
    if (!row) throw new NotFoundException('Bank statement line not found');
    return toDto(row);
  }

  /** Dedup policy: `externalId` is unique per journal; identical lines without it are allowed but flagged. */
  async create(actor: AccountingActor, dto: CreateStatementLinesDto): Promise<CreateStatementLinesResult> {
    const journal = await this.bankJournal(actor, dto.journalId);
    const externalIds = dto.lines.map((l) => l.externalId?.trim()).filter((v): v is string => Boolean(v));
    if (new Set(externalIds).size !== externalIds.length) throw new BadRequestException('Bank transaction IDs must be unique within one upload');

    const possibleDuplicates: string[] = [];
    let created: string[] = [];
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const ids: string[] = [];
        for (const l of dto.lines) {
          const amount = money(l.amount);
          const date = new Date(l.transactionDate.slice(0, 10));
          // Only lines that were there before this upload count as twins: two equal lines of one file are two transactions
          const twin = await tx.bankStatementLine.findFirst({
            where: { journalId: journal.id, transactionDate: date, amount, reference: l.reference?.trim() || null, id: { notIn: ids } },
            select: { id: true },
          });
          if (twin) possibleDuplicates.push(`${l.transactionDate.slice(0, 10)} ${formatIdr(amount)} ${l.description}`);
          const row = await tx.bankStatementLine.create({
            data: {
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              journalId: journal.id,
              transactionDate: date,
              description: l.description.trim(),
              reference: l.reference?.trim() || null,
              externalId: l.externalId?.trim() || null,
              amount,
              createdById: actor.userId,
            },
          });
          ids.push(row.id);
        }
        return ids;
      }, TX);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('A statement line with the same bank transaction ID is already recorded in this journal');
      }
      throw err;
    }
    await this.accounts.log(actor, 'accounting.bank.statement_lines_created', journal.id, { count: created.length, possibleDuplicates: possibleDuplicates.length });
    const rows = await this.prisma.bankStatementLine.findMany({ where: { id: { in: created } }, include: lineInclude, orderBy: { transactionDate: 'asc' } });
    return { created: rows.map(toDto), possibleDuplicates };
  }

  /** Parses Indonesian bank statement CSV (BCA / Mandiri / BRI / Generic) and optionally persists statement lines. */
  async importCsv(actor: AccountingActor, dto: ImportBankCsvDto): Promise<ImportBankCsvResult> {
    await this.bankJournal(actor, dto.journalId);
    const { detectedPreset, lines } = parseBankStatementCsv(dto.csvText, dto.preset ?? 'AUTO', dto.yearHint);
    // The lines of a file are held to the bounds of a typed-in statement (CreateStatementLinesDto): the same line count and amount range
    if (lines.length > 500) throw new BadRequestException('A statement file can hold at most 500 lines. Import it in parts.');
    if (lines.some((l) => Math.abs(Number(l.amount)) > 9_999_999_999_999)) throw new BadRequestException('A line of the file has an amount that is too large');
    if (dto.dryRun) {
      return { detectedPreset, parsedLines: lines, created: [], possibleDuplicates: [], skippedDuplicates: 0 };
    }
    // Importing the same file again must not double its lines (Odoo keeps a unique import id): a line that is already recorded
    // (same journal, date, amount, description and reference) is skipped, as many times as it is recorded
    const dates = lines.map((l) => new Date(l.transactionDate.slice(0, 10)).getTime());
    const existing = lines.length === 0 ? [] : await this.prisma.bankStatementLine.findMany({
      where: { journalId: dto.journalId, tenantId: actor.tenantId, companyId: actor.companyId, transactionDate: { gte: new Date(Math.min(...dates)), lte: new Date(Math.max(...dates)) } },
      select: { transactionDate: true, amount: true, description: true, reference: true },
    });
    const keyOf = (date: string, amount: Prisma.Decimal.Value, description: string, reference?: string | null) =>
      `${date.slice(0, 10)}|${money(amount).toFixed(2)}|${description.trim()}|${reference?.trim() || ''}`;
    const recorded = new Map<string, number>();
    for (const e of existing) {
      const key = keyOf(e.transactionDate.toISOString(), e.amount, e.description, e.reference);
      recorded.set(key, (recorded.get(key) ?? 0) + 1);
    }
    const fresh = lines.filter((l) => {
      const key = keyOf(l.transactionDate, l.amount, l.description, l.reference);
      const left = recorded.get(key) ?? 0;
      if (left > 0) {
        recorded.set(key, left - 1);
        return false;
      }
      return true;
    });
    const res = fresh.length > 0 ? await this.create(actor, { journalId: dto.journalId, lines: fresh }) : { created: [], possibleDuplicates: [] };
    return {
      detectedPreset,
      parsedLines: lines,
      created: res.created,
      possibleDuplicates: res.possibleDuplicates,
      skippedDuplicates: lines.length - fresh.length,
    };
  }

  async remove(actor: AccountingActor, id: string): Promise<{ deleted: boolean }> {
    const res = await this.prisma.bankStatementLine.deleteMany({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId, reconciledAmount: 0, matches: { none: {} } },
    });
    if (res.count === 0) throw new BadRequestException('Statement line not found or already matched (matching history cannot be deleted)');
    await this.accounts.log(actor, 'accounting.bank.statement_line_deleted', id, {});
    return { deleted: true };
  }

  async candidates(actor: AccountingActor, statementLineId: string): Promise<ReconciliationCandidateDto[]> {
    const line = await this.prisma.bankStatementLine.findFirst({ where: { id: statementLineId, tenantId: actor.tenantId, companyId: actor.companyId }, include: { journal: true } });
    if (!line) throw new NotFoundException('Bank statement line not found');
    if (!line.journal.defaultAccountId) return [];
    const remaining = line.amount.abs().sub(line.reconciledAmount);
    const inbound = line.amount.gt(0);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT l.id AS "entryLineId", e.id AS "entryId", e."entryNumber", e.date, e.reference, l.label, c.name AS "partnerName",
        (l.debit - l.credit) AS amount,
        ABS(l.debit - l.credit) - COALESCE((SELECT SUM(m.amount) FROM mod_acc_bank_matches m WHERE m."entryLineId" = l.id AND m.status = 'ACTIVE'), 0) AS remaining
      FROM mod_acc_journal_entry_lines l
      JOIN mod_acc_journal_entries e ON e.id = l."entryId"
      LEFT JOIN mod_contacts c ON c.id = l."partnerId"
      WHERE l."companyId" = ${actor.companyId} AND l."accountId" = ${line.journal.defaultAccountId}
        AND ${inbound ? Prisma.sql`l.debit > 0` : Prisma.sql`l.credit > 0`}
        AND e."reversalOfId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM mod_acc_journal_entries r WHERE r."reversalOfId" = e.id)
      -- Exact open amounts first, inside the SQL limit: a busy account must not push the right line out
      ORDER BY CASE WHEN ABS(l.debit - l.credit) - COALESCE((SELECT SUM(m.amount) FROM mod_acc_bank_matches m WHERE m."entryLineId" = l.id AND m.status = 'ACTIVE'), 0) = ${remaining} THEN 0 ELSE 1 END,
        ABS(EXTRACT(EPOCH FROM (e.date - ${utcTimestamp(line.transactionDate)}))) ASC, e."entryNumber"
      LIMIT 200`;
    return rows
      .map((r) => {
        const rem = new Prisma.Decimal(r.remaining as Prisma.Decimal.Value);
        const days = Math.abs((r.date as Date).getTime() - line.transactionDate.getTime()) / 864e5;
        return {
          entryLineId: r.entryLineId as string,
          entryId: r.entryId as string,
          entryNumber: r.entryNumber as string,
          date: (r.date as Date).toISOString(),
          reference: r.reference as string,
          label: r.label as string,
          partnerName: (r.partnerName as string | null) ?? null,
          amount: new Prisma.Decimal(r.amount as Prisma.Decimal.Value).toFixed(2),
          remaining: rem.toFixed(2),
          isExactMatch: rem.equals(remaining) && days <= 7,
          rem,
        };
      })
      .filter((c) => c.rem.gt(0))
      .sort((a, b) => Number(b.isExactMatch) - Number(a.isExactMatch))
      .slice(0, 50)
      .map(({ rem: _r, ...c }) => c);
  }

  async match(actor: AccountingActor, dto: CreateMatchDto): Promise<StatementLineDto> {
    const amount = money(dto.amount);
    await this.prisma.$transaction(async (tx) => {
      // Lock order is always statement line, then ledger line: concurrent matches serialize without deadlock
      const line = await this.lockLine(tx, actor, dto.statementLineId);
      const journal = await tx.financialJournal.findUniqueOrThrow({ where: { id: line.journalId } });
      const entryLines = await tx.$queryRaw<Array<{ id: string; entryId: string }>>`
        SELECT l.id, l."entryId" FROM mod_acc_journal_entry_lines l WHERE l.id = ${dto.entryLineId} AND l."companyId" = ${actor.companyId} FOR UPDATE`;
      if (entryLines.length === 0) throw new BadRequestException('Journal item not found or belongs to another company');
      // The entry itself is locked too (statement line, then entry, then the reads below): whoever reverses the entry holds the same lock
      // while they count the matches, so the reversal and this match cannot both pass each other's check
      await tx.$queryRaw`SELECT id FROM mod_acc_journal_entries WHERE id = ${entryLines[0]!.entryId} FOR UPDATE`;
      const entryLine = await tx.journalEntryLine.findUniqueOrThrow({ where: { id: dto.entryLineId }, include: { entry: { include: { reversedBy: { select: { id: true } } } } } });

      if (entryLine.accountId !== journal.defaultAccountId) throw new BadRequestException('The journal item is not on the bank/cash account of this journal');
      if (entryLine.entry.reversalOfId || entryLine.entry.reversedBy) throw new BadRequestException('Reversed journal entries cannot be reconciled');
      const signed = entryLine.debit.sub(entryLine.credit);
      if (signed.gt(0) !== line.amount.gt(0)) throw new BadRequestException('The statement line and the journal item go in different directions (money in vs money out)');

      const lineRemaining = line.amount.abs().sub(line.reconciledAmount);
      const used = await tx.bankReconciliationMatch.aggregate({ where: { entryLineId: entryLine.id, status: 'ACTIVE' }, _sum: { amount: true } });
      const entryRemaining = signed.abs().sub(used._sum.amount ?? ZERO);
      if (amount.gt(lineRemaining)) throw new BadRequestException(`The amount exceeds the unmatched remainder of the statement line (${formatIdr(lineRemaining)})`);
      if (amount.gt(entryRemaining)) throw new BadRequestException(`The amount exceeds the unmatched remainder of the journal item (${formatIdr(entryRemaining)})`);

      await tx.bankReconciliationMatch.create({
        data: { tenantId: actor.tenantId, companyId: actor.companyId, statementLineId: line.id, entryLineId: entryLine.id, amount, createdById: actor.userId },
      });
      const reconciled = line.reconciledAmount.add(amount);
      await tx.bankStatementLine.update({ where: { id: line.id }, data: { reconciledAmount: reconciled, status: statusFor(line.amount, reconciled) } });
    }, TX);
    await this.accounts.log(actor, 'accounting.bank.matched', dto.statementLineId, { entryLineId: dto.entryLineId, amount: amount.toFixed(2) });
    return this.get(actor, dto.statementLineId);
  }

  /**
   * Settle what is left of a statement line with a reconciliation model (Odoo: the model button of the bank reconciliation): an
   * entry on the line's bank journal is posted, the bank account against the accounts of the model, and the line is matched with
   * its bank leg in one step. Percentages are taken of what is left on the line; the model has to cover all of it.
   */
  async applyModel(actor: AccountingActor, statementLineId: string, modelId: string): Promise<StatementLineDto> {
    const model = await this.prisma.reconcileModel.findFirst({ where: { id: modelId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, include: { lines: { orderBy: { sequence: 'asc' } } } });
    if (!model) throw new NotFoundException('Reconciliation model not found or inactive');
    await this.prisma.$transaction(async (tx) => {
      const line = await this.lockLine(tx, actor, statementLineId);
      if (model.journalId && model.journalId !== line.journalId) throw new BadRequestException(`The model "${model.name}" is for another bank journal`);
      const remaining = line.amount.abs().sub(line.reconciledAmount);
      if (!remaining.gt(0)) throw new BadRequestException('This statement line has nothing left to reconcile');
      const journal = await tx.financialJournal.findFirst({ where: { id: line.journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
      if (!journal?.defaultAccountId) throw new BadRequestException('The bank journal is inactive or has no bank/cash account');

      const parts = model.lines.map((l) => ({
        accountId: l.accountId,
        label: l.label,
        amount: l.amountType === 'PERCENTAGE' ? money(remaining.mul(l.amount).div(100)) : money(l.amount),
      }));
      // Percentages only: the last part takes the cent that rounding left over
      if (model.lines.every((l) => l.amountType === 'PERCENTAGE')) {
        const others = parts.slice(0, -1).reduce((s, p) => s.add(p.amount), ZERO);
        parts[parts.length - 1]!.amount = remaining.sub(others);
      }
      const total = parts.reduce((s, p) => s.add(p.amount), ZERO);
      if (!total.equals(remaining) || parts.some((p) => !p.amount.gt(0))) {
        throw new BadRequestException(`The model "${model.name}" writes off ${formatIdr(total)} but ${formatIdr(remaining)} is left on the statement line`);
      }

      const inbound = line.amount.gt(0);
      const entryId = await this.ledger.post(tx, {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        journalId: journal.id,
        sourceKey: `bank-model:${line.id}:${randomUUID()}`,
        date: line.transactionDate,
        reference: `${model.name} · ${line.description}`.slice(0, 255),
        createdById: actor.userId,
        lines: [
          { accountId: journal.defaultAccountId, label: line.description.slice(0, 255), ...(inbound ? { debit: remaining } : { credit: remaining }) },
          ...parts.map((p) => ({ accountId: p.accountId, label: (p.label || model.name).slice(0, 255), ...(inbound ? { credit: p.amount } : { debit: p.amount }) })),
        ],
      });
      const bankLeg = await tx.journalEntryLine.findFirstOrThrow({ where: { entryId, accountId: journal.defaultAccountId } });
      await tx.bankReconciliationMatch.create({
        data: { tenantId: actor.tenantId, companyId: actor.companyId, statementLineId: line.id, entryLineId: bankLeg.id, amount: remaining, createdById: actor.userId },
      });
      const reconciled = line.reconciledAmount.add(remaining);
      await tx.bankStatementLine.update({ where: { id: line.id }, data: { reconciledAmount: reconciled, status: statusFor(line.amount, reconciled) } });
    }, TX);
    await this.accounts.log(actor, 'accounting.bank.model_applied', statementLineId, { model: model.name });
    return this.get(actor, statementLineId);
  }

  /**
   * Match by itself what is unambiguous (Odoo's automatic invoice matching, in its simplest form): a statement line that has
   * exactly one candidate journal item of the same remaining amount, within a week of its date, is matched with it. A line with
   * no such item, or with several, is left for a person to decide.
   */
  async autoMatch(actor: AccountingActor, journalId: string): Promise<AutoMatchResult> {
    const journal = await this.bankJournal(actor, journalId);
    const lines = await this.prisma.bankStatementLine.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, journalId, status: { in: ['UNRECONCILED', 'PARTIAL'] } },
      orderBy: [{ transactionDate: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
    // The open journal items of the bank account, read once: asking for the candidates of every line would scan the account again each time
    const rows = await this.prisma.$queryRaw<Array<{ id: string; date: Date; inbound: boolean; remaining: Prisma.Decimal.Value }>>`
      SELECT l.id, e.date, (l.debit > 0) AS inbound,
        ABS(l.debit - l.credit) - COALESCE((SELECT SUM(m.amount) FROM mod_acc_bank_matches m WHERE m."entryLineId" = l.id AND m.status = 'ACTIVE'), 0) AS remaining
      FROM mod_acc_journal_entry_lines l
      JOIN mod_acc_journal_entries e ON e.id = l."entryId"
      WHERE l."companyId" = ${actor.companyId} AND l."accountId" = ${journal.defaultAccountId}
        AND e."reversalOfId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM mod_acc_journal_entries r WHERE r."reversalOfId" = e.id)`;
    const items = rows.map((r) => ({ id: r.id, time: r.date.getTime(), inbound: r.inbound, remaining: new Prisma.Decimal(r.remaining) })).filter((r) => r.remaining.gt(0));

    let matched = 0;
    let ambiguous = 0;
    let notFound = 0;
    const claimed = new Set<string>();
    for (const line of lines) {
      const remaining = line.amount.abs().sub(line.reconciledAmount);
      const inbound = line.amount.gt(0);
      const exact = items.filter(
        (i) => !claimed.has(i.id) && i.inbound === inbound && i.remaining.equals(remaining) && Math.abs(i.time - line.transactionDate.getTime()) / 864e5 <= 7,
      );
      if (exact.length === 0) {
        notFound += 1;
        continue;
      }
      if (exact.length > 1) {
        ambiguous += 1;
        continue;
      }
      try {
        await this.match(actor, { statementLineId: line.id, entryLineId: exact[0]!.id, amount: remaining.toNumber() });
        claimed.add(exact[0]!.id);
        matched += 1;
      } catch {
        notFound += 1; // matched by someone else in the meantime: leave it
      }
    }
    await this.accounts.log(actor, 'accounting.bank.auto_matched', journalId, { matched, ambiguous, notFound });
    return { checked: lines.length, matched, ambiguous, notFound };
  }

  async unmatch(actor: AccountingActor, matchId: string): Promise<StatementLineDto> {
    const match = await this.prisma.bankReconciliationMatch.findFirst({ where: { id: matchId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!match) throw new NotFoundException('Match not found');
    await this.prisma.$transaction(async (tx) => {
      const line = await this.lockLine(tx, actor, match.statementLineId);
      const res = await tx.bankReconciliationMatch.updateMany({
        where: { id: matchId, status: 'ACTIVE' },
        data: { status: 'REVERSED', reversedAt: new Date(), reversedById: actor.userId },
      });
      if (res.count === 0) throw new ConflictException('The match was already removed');
      // A match made by a reconcile model owns the entry that model posted (Odoo: unreconciling a write-off removes its counterpart
      // move). Without this the line is open again with the entry still posted, and applying the model again would post a second one.
      const entryLine = await tx.journalEntryLine.findUnique({ where: { id: match.entryLineId }, select: { entryId: true, entry: { select: { sourceKey: true } } } });
      if (entryLine?.entry.sourceKey.startsWith('bank-model:')) {
        await this.ledger.assertOriginalsInOpenPeriod(tx, { tenantId: actor.tenantId, companyId: actor.companyId, where: { id: entryLine.entryId }, what: 'The entry posted by the reconciliation model' });
        await this.ledger.reverseEntries(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          where: { id: entryLine.entryId },
          reason: 'Reconciliation model removed from the bank statement line',
          createdById: actor.userId,
          date: new Date(),
        });
      }
      const reconciled = line.reconciledAmount.sub(match.amount);
      await tx.bankStatementLine.update({ where: { id: line.id }, data: { reconciledAmount: reconciled, status: statusFor(line.amount, reconciled) } });
    }, TX);
    await this.accounts.log(actor, 'accounting.bank.unmatched', match.statementLineId, { matchId, amount: match.amount.toFixed(2) });
    return this.get(actor, match.statementLineId);
  }

  private async lockLine(tx: Prisma.TransactionClient, actor: AccountingActor, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_acc_bank_statement_lines WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Bank statement line not found');
    return tx.bankStatementLine.findUniqueOrThrow({ where: { id } });
  }

  private async bankJournal(actor: AccountingActor, journalId: string) {
    const journal = await this.prisma.financialJournal.findFirst({ where: { id: journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
    if (!journal || (journal.type !== 'CASH' && journal.type !== 'BANK') || !journal.defaultAccountId) {
      throw new BadRequestException('Select an active bank or cash journal that has a bank/cash account');
    }
    return journal;
  }
}

function toDto(r: Prisma.BankStatementLineGetPayload<{ include: typeof lineInclude }>): StatementLineDto {
  return {
    id: r.id,
    journalId: r.journalId,
    journalCode: r.journal.code,
    transactionDate: r.transactionDate.toISOString().slice(0, 10),
    description: r.description,
    reference: r.reference,
    externalId: r.externalId,
    amount: r.amount.toFixed(2),
    reconciledAmount: r.reconciledAmount.toFixed(2),
    remaining: r.amount.abs().sub(r.reconciledAmount).toFixed(2),
    status: r.status,
    matches: r.matches.map((m) => ({ id: m.id, entryNumber: m.entryLine.entry.entryNumber, amount: m.amount.toFixed(2), status: m.status, createdAt: m.createdAt.toISOString() })),
  };
}
