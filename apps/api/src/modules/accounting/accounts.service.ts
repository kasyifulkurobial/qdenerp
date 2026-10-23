import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FinancialAccountType, Prisma } from '@prisma/client';
import type { AccountDto, AccountingPeriodDto, JournalConfigDto, StarterChartResult } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { LedgerService } from '../invoicing/ledger.service';
import { ZERO, isControlRole } from '../invoicing/invoicing.constants';
import { DEFAULT_GROUP, REPORT_GROUPS, STARTER_CHART } from './accounting.constants';
import { CreateAccountDto, CreatePeriodDto, QueryAccountsDto, UpdateAccountDto, UpdateJournalDto } from './dto/accounting.dto';

export interface AccountingActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
}

/** Journals the posting engine depends on: they cannot be deactivated. */
const SYSTEM_JOURNALS = ['INV', 'BILL', 'MISC'];

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  // -------------------------------------------------------------
  // CHART OF ACCOUNTS
  // -------------------------------------------------------------

  async list(actor: AccountingActor, q: QueryAccountsDto = {}): Promise<AccountDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const where: Prisma.FinancialAccountWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.includeArchived ? {} : { isActive: true }),
      ...(q.type ? { type: q.type } : {}),
      ...(q.search ? { OR: [{ code: { contains: q.search } }, { name: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [accounts, sums] = await Promise.all([
      this.prisma.financialAccount.findMany({ where, include: { parent: { select: { code: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.journalEntryLine.groupBy({ by: ['accountId'], where: { companyId: actor.companyId }, _sum: { debit: true, credit: true }, _count: { _all: true } }),
    ]);
    const byId = new Map(sums.map((s) => [s.accountId, s]));
    return accounts.map((a) => {
      const s = byId.get(a.id);
      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        role: a.role,
        reportGroup: (a.reportGroup as AccountDto['reportGroup']) ?? null,
        parentId: a.parentId,
        parentCode: a.parent?.code ?? null,
        reconcilable: a.reconcilable,
        isActive: a.isActive,
        isControlAccount: isControlRole(a.role),
        hasPostings: (s?._count._all ?? 0) > 0,
        balance: (s?._sum.debit ?? ZERO).sub(s?._sum.credit ?? ZERO).toFixed(2),
      };
    });
  }

  async get(actor: AccountingActor, id: string): Promise<AccountDto> {
    const account = (await this.list(actor, { includeArchived: true })).find((a) => a.id === id);
    if (!account) throw new NotFoundException('Akun tidak ditemukan');
    return account;
  }

  async create(actor: AccountingActor, dto: CreateAccountDto): Promise<AccountDto> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const reportGroup = this.validGroup(dto.type, dto.reportGroup);
    if (dto.parentId) await this.assertParent(actor, dto.parentId, dto.type);
    try {
      const created = await this.prisma.financialAccount.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          code: dto.code,
          name: dto.name.trim(),
          type: dto.type,
          reportGroup,
          parentId: dto.parentId ?? null,
          reconcilable: dto.reconcilable ?? false,
        },
      });
      await this.log(actor, 'accounting.account.created', created.id, { code: dto.code, type: dto.type });
      return this.get(actor, created.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Kode akun ${dto.code} sudah digunakan di perusahaan ini`);
      }
      throw err;
    }
  }

  /** Posted history pins an account's code and type; archiving is the only way to retire it. */
  async update(actor: AccountingActor, id: string, dto: UpdateAccountDto): Promise<AccountDto> {
    const account = await this.prisma.financialAccount.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!account) throw new NotFoundException('Akun tidak ditemukan');
    const postings = await this.prisma.journalEntryLine.count({ where: { accountId: id } });
    if (postings > 0 && dto.code !== undefined && dto.code !== account.code) {
      throw new BadRequestException('Kode akun yang sudah memiliki jurnal tidak dapat diubah');
    }
    if (postings > 0 && dto.type !== undefined && dto.type !== account.type) {
      throw new BadRequestException('Tipe akun yang sudah memiliki jurnal tidak dapat diubah karena akan mengubah laporan historis');
    }
    if (account.role && dto.type !== undefined && dto.type !== account.type) {
      throw new BadRequestException('Tipe akun sistem tidak dapat diubah');
    }
    const type = dto.type ?? account.type;
    const reportGroup = dto.reportGroup !== undefined || dto.type !== undefined ? this.validGroup(type, dto.reportGroup ?? account.reportGroup) : undefined;
    if (dto.parentId) {
      if (dto.parentId === id) throw new BadRequestException('Akun tidak dapat menjadi induk bagi dirinya sendiri');
      await this.assertParent(actor, dto.parentId, type);
      await this.assertNoCycle(id, dto.parentId);
    }
    if (dto.isActive === false && account.isActive) {
      if (account.role) throw new BadRequestException('Akun sistem dipakai oleh proses posting dan tidak dapat diarsipkan');
      const usedByJournal = await this.prisma.financialJournal.count({ where: { defaultAccountId: id, isActive: true } });
      if (usedByJournal > 0) throw new BadRequestException('Akun masih menjadi akun kas/bank sebuah jurnal aktif');
      const children = await this.prisma.financialAccount.count({ where: { parentId: id, isActive: true } });
      if (children > 0) throw new BadRequestException('Arsipkan sub-akun terlebih dahulu');
    }
    try {
      await this.prisma.financialAccount.update({
        where: { id },
        data: {
          code: dto.code,
          name: dto.name?.trim(),
          type: dto.type,
          reportGroup,
          parentId: dto.parentId,
          reconcilable: dto.reconcilable,
          isActive: dto.isActive,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Kode akun ${dto.code} sudah digunakan`);
      throw err;
    }
    await this.log(actor, 'accounting.account.updated', id, { before: { code: account.code, name: account.name, type: account.type, isActive: account.isActive }, changes: { ...dto } });
    return this.get(actor, id);
  }

  /** Explicit, permission-gated: adds only missing codes and never overwrites existing accounts. */
  async installStarterChart(actor: AccountingActor): Promise<StarterChartResult> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const existing = new Set((await this.prisma.financialAccount.findMany({ where: { companyId: actor.companyId }, select: { code: true } })).map((a) => a.code));
    const created: string[] = [];
    const skipped: string[] = [];
    for (const a of STARTER_CHART) {
      if (existing.has(a.code)) {
        skipped.push(a.code);
        continue;
      }
      try {
        await this.prisma.financialAccount.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, code: a.code, name: a.name, type: a.type, reportGroup: a.group, reconcilable: a.reconcilable ?? false },
        });
        created.push(a.code);
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        skipped.push(a.code);
      }
    }
    await this.log(actor, 'accounting.chart.starter_installed', null, { created, skipped });
    return { created, skipped };
  }

  // -------------------------------------------------------------
  // JOURNALS
  // -------------------------------------------------------------

  async journals(actor: AccountingActor): Promise<JournalConfigDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.financialJournal.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { defaultAccount: { select: { code: true, name: true } }, _count: { select: { entries: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((j) => ({
      id: j.id,
      code: j.code,
      name: j.name,
      type: j.type,
      defaultAccountId: j.defaultAccountId,
      defaultAccountCode: j.defaultAccount?.code ?? null,
      defaultAccountName: j.defaultAccount?.name ?? null,
      isActive: j.isActive,
      entryCount: j._count.entries,
    }));
  }

  async updateJournal(actor: AccountingActor, id: string, dto: UpdateJournalDto): Promise<JournalConfigDto[]> {
    const journal = await this.prisma.financialJournal.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!journal) throw new NotFoundException('Jurnal tidak ditemukan');
    if (dto.isActive === false && SYSTEM_JOURNALS.includes(journal.code)) {
      throw new BadRequestException(`Jurnal ${journal.code} dipakai oleh proses posting dan tidak dapat dinonaktifkan`);
    }
    if (dto.defaultAccountId !== undefined && dto.defaultAccountId !== journal.defaultAccountId) {
      if (journal.type !== 'CASH' && journal.type !== 'BANK') throw new BadRequestException('Hanya jurnal kas/bank yang memiliki akun kas/bank');
      if (!dto.defaultAccountId) throw new BadRequestException('Jurnal kas/bank wajib memiliki akun kas/bank');
      const account = await this.prisma.financialAccount.findFirst({ where: { id: dto.defaultAccountId, companyId: actor.companyId, isActive: true } });
      if (!account || account.type !== 'ASSET' || isControlRole(account.role)) {
        throw new BadRequestException('Akun kas/bank harus akun aset aktif milik perusahaan ini (bukan akun piutang/utang)');
      }
      const matches = await this.prisma.bankReconciliationMatch.count({ where: { status: 'ACTIVE', statementLine: { journalId: id } } });
      if (matches > 0) throw new BadRequestException('Akun kas/bank tidak dapat diganti karena jurnal ini sudah memiliki rekonsiliasi aktif');
    }
    await this.prisma.financialJournal.update({ where: { id }, data: { name: dto.name?.trim(), defaultAccountId: dto.defaultAccountId ?? undefined, isActive: dto.isActive } });
    await this.log(actor, 'accounting.journal.updated', id, { code: journal.code, changes: { ...dto } });
    return this.journals(actor);
  }

  // -------------------------------------------------------------
  // PERIODS
  // -------------------------------------------------------------

  async periods(actor: AccountingActor): Promise<AccountingPeriodDto[]> {
    const rows = await this.prisma.accountingPeriod.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, orderBy: { startDate: 'desc' } });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.lockedById).filter((v): v is string => Boolean(v)) } }, select: { id: true, fullName: true } });
    return Promise.all(
      rows.map(async (p) => ({
        id: p.id,
        name: p.name,
        startDate: p.startDate.toISOString().slice(0, 10),
        endDate: p.endDate.toISOString().slice(0, 10),
        status: p.status,
        lockedAt: p.lockedAt?.toISOString() ?? null,
        lockedByName: users.find((u) => u.id === p.lockedById)?.fullName ?? null,
        entryCount: await this.prisma.journalEntry.count({ where: { companyId: actor.companyId, date: { gte: p.startDate, lt: addDays(p.endDate, 1) } } }),
      })),
    );
  }

  async createPeriod(actor: AccountingActor, dto: CreatePeriodDto): Promise<AccountingPeriodDto[]> {
    const start = new Date(dto.startDate.slice(0, 10));
    const end = new Date(dto.endDate.slice(0, 10));
    if (end < start) throw new BadRequestException('Tanggal akhir periode harus setelah tanggal awal');
    const overlap = await this.prisma.accountingPeriod.findFirst({ where: { companyId: actor.companyId, startDate: { lte: end }, endDate: { gte: start } }, select: { name: true } });
    if (overlap) throw new ConflictException(`Periode bertumpang tindih dengan "${overlap.name}"`);
    const p = await this.prisma.accountingPeriod.create({
      data: { tenantId: actor.tenantId, companyId: actor.companyId, name: dto.name.trim(), startDate: start, endDate: end, createdById: actor.userId },
    });
    await this.log(actor, 'accounting.period.created', p.id, { name: p.name, startDate: dto.startDate, endDate: dto.endDate });
    return this.periods(actor);
  }

  async setPeriodStatus(actor: AccountingActor, id: string, status: 'OPEN' | 'LOCKED', reason?: string): Promise<AccountingPeriodDto[]> {
    const res = await this.prisma.accountingPeriod.updateMany({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId, status: status === 'LOCKED' ? 'OPEN' : 'LOCKED' },
      data: status === 'LOCKED' ? { status, lockedAt: new Date(), lockedById: actor.userId } : { status, lockedAt: null, lockedById: null },
    });
    if (res.count === 0) {
      const exists = await this.prisma.accountingPeriod.count({ where: { id, companyId: actor.companyId } });
      if (!exists) throw new NotFoundException('Periode tidak ditemukan');
      throw new ConflictException(status === 'LOCKED' ? 'Periode sudah dikunci' : 'Periode tidak sedang dikunci');
    }
    await this.log(actor, status === 'LOCKED' ? 'accounting.period.locked' : 'accounting.period.unlocked', id, reason ? { reason } : {});
    return this.periods(actor);
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  private validGroup(type: FinancialAccountType, group?: string | null): string {
    if (!group) return DEFAULT_GROUP[type];
    if (!REPORT_GROUPS[type].includes(group)) throw new BadRequestException(`Kelompok laporan ${group} tidak sesuai dengan tipe akun ${type}`);
    return group;
  }

  private async assertParent(actor: AccountingActor, parentId: string, type: FinancialAccountType) {
    const parent = await this.prisma.financialAccount.findFirst({ where: { id: parentId, companyId: actor.companyId } });
    if (!parent) throw new BadRequestException('Akun induk tidak ditemukan di perusahaan ini');
    if (parent.type !== type) throw new BadRequestException('Akun induk harus memiliki tipe yang sama');
  }

  private async assertNoCycle(id: string, parentId: string) {
    let cursor: string | null = parentId;
    for (let depth = 0; cursor && depth < 20; depth++) {
      if (cursor === id) throw new BadRequestException('Hierarki akun sirkular terdeteksi');
      const next: { parentId: string | null } | null = await this.prisma.financialAccount.findUnique({ where: { id: cursor }, select: { parentId: true } });
      cursor = next?.parentId ?? null;
    }
  }

  async log(actor: AccountingActor, action: string, entityId: string | null, payload: Record<string, unknown>) {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Accounting', entityId, payload });
  }
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 864e5);
}
