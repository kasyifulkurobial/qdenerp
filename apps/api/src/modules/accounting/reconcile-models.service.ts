import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ReconcileModelDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { ZERO, isControlRole, money } from '../invoicing/invoicing.constants';
import { AccountingActor, AccountsService } from './accounts.service';
import { CreateReconcileModelDto, ReconcileModelLineDto, UpdateReconcileModelDto } from './dto/reconcile.dto';

const modelInclude = { lines: { orderBy: { sequence: 'asc' } } } satisfies Prisma.ReconcileModelInclude;

/**
 * Reconciliation models (Odoo account.reconcile.model, the "button" kind): the recipe of the entry that settles what is left of a
 * bank statement line, for charges and interest that no document explains. Applying one is in BankService.
 */
@Injectable()
export class ReconcileModelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async list(actor: AccountingActor, includeInactive = false): Promise<ReconcileModelDto[]> {
    const rows = await this.prisma.reconcileModel.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(includeInactive ? {} : { isActive: true }) },
      include: modelInclude,
      orderBy: { name: 'asc' },
    });
    return this.toDtos(actor, rows);
  }

  async get(actor: AccountingActor, id: string): Promise<ReconcileModelDto> {
    const row = await this.prisma.reconcileModel.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: modelInclude });
    if (!row) throw new NotFoundException('Reconciliation model not found');
    return (await this.toDtos(actor, [row]))[0]!;
  }

  async create(actor: AccountingActor, dto: CreateReconcileModelDto): Promise<ReconcileModelDto> {
    const name = dto.name.trim();
    await this.assertJournal(actor, dto.journalId);
    await this.assertLines(actor, dto.lines);
    try {
      const created = await this.prisma.reconcileModel.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          name,
          journalId: dto.journalId ?? null,
          createdById: actor.userId,
          lines: { create: dto.lines.map((l, i) => this.lineData(actor, l, i)) },
        },
      });
      await this.accounts.log(actor, 'accounting.reconcile-model.created', created.id, { name });
      return this.get(actor, created.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`A model named "${name}" already exists`);
      throw err;
    }
  }

  async update(actor: AccountingActor, id: string, dto: UpdateReconcileModelDto): Promise<ReconcileModelDto> {
    const existing = await this.prisma.reconcileModel.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Reconciliation model not found');
    if (dto.journalId !== undefined) await this.assertJournal(actor, dto.journalId);
    if (dto.lines) await this.assertLines(actor, dto.lines);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (dto.lines) {
          await tx.reconcileModelLine.deleteMany({ where: { modelId: id } });
          await tx.reconcileModelLine.createMany({ data: dto.lines.map((l, i) => ({ ...this.lineData(actor, l, i), modelId: id })) });
        }
        await tx.reconcileModel.update({
          where: { id },
          data: { name: dto.name?.trim(), isActive: dto.isActive, ...(dto.journalId !== undefined ? { journalId: dto.journalId } : {}) },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`A model named "${dto.name?.trim()}" already exists`);
      throw err;
    }
    await this.accounts.log(actor, 'accounting.reconcile-model.updated', id, { ...dto, lines: dto.lines ? dto.lines.length : undefined });
    return this.get(actor, id);
  }

  private lineData(actor: AccountingActor, l: ReconcileModelLineDto, index: number) {
    return {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      sequence: (index + 1) * 10,
      accountId: l.accountId,
      label: l.label?.trim() || null,
      amountType: l.amountType,
      amount: money(l.amount),
    };
  }

  private async assertJournal(actor: AccountingActor, journalId: string | null | undefined): Promise<void> {
    if (!journalId) return;
    const j = await this.prisma.financialJournal.findFirst({ where: { id: journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
    if (!j || (j.type !== 'BANK' && j.type !== 'CASH')) throw new BadRequestException('Choose an active bank or cash journal');
  }

  /** The counterpart accounts: active, of this company, not a receivable/payable control account and not a bank or cash account */
  private async assertLines(actor: AccountingActor, lines: ReconcileModelLineDto[]): Promise<void> {
    const ids = Array.from(new Set(lines.map((l) => l.accountId)));
    const [accounts, banks] = await Promise.all([
      this.prisma.financialAccount.findMany({ where: { id: { in: ids }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true, code: true, role: true } }),
      this.prisma.financialJournal.findMany({ where: { companyId: actor.companyId, type: { in: ['BANK', 'CASH'] }, defaultAccountId: { in: ids } }, select: { defaultAccountId: true } }),
    ]);
    if (accounts.length !== ids.length) throw new BadRequestException('An account of the model was not found or is inactive');
    const control = accounts.find((a) => isControlRole(a.role));
    if (control) throw new BadRequestException(`Account ${control.code} is a receivable or payable control account: it is settled with documents, not with a model`);
    if (banks.length > 0) throw new BadRequestException('A bank or cash account cannot be the counterpart of a bank statement line');
    for (const l of lines) {
      if (l.amountType === 'PERCENTAGE' && l.amount > 100) throw new BadRequestException('A percentage cannot be more than 100');
    }
    // Only percentages: they have to make the whole statement line (a fixed amount leaves the check to the moment the model is applied)
    if (lines.every((l) => l.amountType === 'PERCENTAGE')) {
      const total = lines.reduce((s, l) => s.add(money(l.amount)), ZERO);
      if (!total.equals(100)) throw new BadRequestException(`The percentages add up to ${total.toFixed(2)}%, they must add up to 100%`);
    }
  }

  private async toDtos(
    actor: AccountingActor,
    rows: Array<Prisma.ReconcileModelGetPayload<{ include: typeof modelInclude }>>,
  ): Promise<ReconcileModelDto[]> {
    const accountIds = Array.from(new Set(rows.flatMap((r) => r.lines.map((l) => l.accountId))));
    const journalIds = Array.from(new Set(rows.map((r) => r.journalId).filter((v): v is string => Boolean(v))));
    const [accounts, journals] = await Promise.all([
      this.prisma.financialAccount.findMany({ where: { id: { in: accountIds }, companyId: actor.companyId }, select: { id: true, code: true, name: true } }),
      this.prisma.financialJournal.findMany({ where: { id: { in: journalIds }, companyId: actor.companyId }, select: { id: true, code: true } }),
    ]);
    const accountOf = new Map(accounts.map((a) => [a.id, a]));
    const journalOf = new Map(journals.map((j) => [j.id, j.code]));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      isActive: r.isActive,
      journalId: r.journalId,
      journalCode: r.journalId ? journalOf.get(r.journalId) ?? null : null,
      lines: r.lines.map((l) => ({
        id: l.id,
        sequence: l.sequence,
        accountId: l.accountId,
        accountCode: accountOf.get(l.accountId)?.code ?? '',
        accountName: accountOf.get(l.accountId)?.name ?? '',
        label: l.label,
        amountType: l.amountType,
        amount: l.amount.toFixed(2),
      })),
    }));
  }
}
