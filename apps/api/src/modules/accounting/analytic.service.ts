import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AnalyticAccountDto, AnalyticPlanDto, AnalyticReportDto, AnalyticReportRowDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { AccountingActor } from './accounts.service';
import type { CreateAnalyticAccountDto, CreateAnalyticPlanDto, QueryAnalyticAccountsDto, QueryAnalyticReportDto, UpdateAnalyticAccountDto, UpdateAnalyticPlanDto } from './dto/analytic.dto';

const num = (d: Prisma.Decimal | null | undefined) => Number(d ?? 0);

/** Analytic plans and accounts (Odoo `analytic`) and the profit and loss per analytic account. */
@Injectable()
export class AnalyticService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------
  // PLANS
  // ---------------------------------------------------------------

  async listPlans(actor: AccountingActor, includeArchived = false): Promise<AnalyticPlanDto[]> {
    const plans = await this.prisma.analyticPlan.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(includeArchived ? {} : { isActive: true }) },
      include: { _count: { select: { accounts: true } } },
      orderBy: { name: 'asc' },
    });
    return plans.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive, accountCount: p._count.accounts }));
  }

  async createPlan(actor: AccountingActor, dto: CreateAnalyticPlanDto): Promise<AnalyticPlanDto> {
    const plan = await this.uniqueGuard(() =>
      this.prisma.analyticPlan.create({ data: { tenantId: actor.tenantId, companyId: actor.companyId, name: dto.name.trim() } }),
    'An analytic plan with this name already exists');
    await this.log(actor, 'accounting.analytic-plan.created', plan.id, { name: plan.name });
    return { id: plan.id, name: plan.name, isActive: plan.isActive, accountCount: 0 };
  }

  async updatePlan(actor: AccountingActor, id: string, dto: UpdateAnalyticPlanDto): Promise<AnalyticPlanDto> {
    await this.findPlan(actor, id);
    await this.uniqueGuard(
      () =>
        this.prisma.analyticPlan.update({
          where: { id },
          data: { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
        }),
      'An analytic plan with this name already exists',
    );
    await this.log(actor, 'accounting.analytic-plan.updated', id, { ...dto });
    return (await this.listPlans(actor, true)).find((p) => p.id === id)!;
  }

  // ---------------------------------------------------------------
  // ACCOUNTS
  // ---------------------------------------------------------------

  async listAccounts(actor: AccountingActor, q: QueryAnalyticAccountsDto = {}): Promise<AnalyticAccountDto[]> {
    const accounts = await this.prisma.analyticAccount.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(q.includeArchived ? {} : { isActive: true }),
        ...(q.planId ? { planId: q.planId } : {}),
        ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }] } : {}),
      },
      include: { plan: { select: { name: true } }, partner: { select: { name: true } } },
      orderBy: [{ plan: { name: 'asc' } }, { name: 'asc' }],
    });
    const balances = await this.prisma.analyticLine.groupBy({
      by: ['accountId'],
      where: { tenantId: actor.tenantId, companyId: actor.companyId, accountId: { in: accounts.map((a) => a.id) } },
      _sum: { amount: true },
    });
    const balanceOf = new Map(balances.map((b) => [b.accountId, num(b._sum.amount)]));
    return accounts.map((a) => ({
      id: a.id,
      planId: a.planId,
      planName: a.plan.name,
      code: a.code,
      name: a.name,
      partnerId: a.partnerId,
      partnerName: a.partner?.name ?? null,
      isActive: a.isActive,
      balance: balanceOf.get(a.id) ?? 0,
    }));
  }

  async createAccount(actor: AccountingActor, dto: CreateAnalyticAccountDto): Promise<AnalyticAccountDto> {
    const plan = await this.findPlan(actor, dto.planId);
    if (!plan.isActive) throw new ConflictException('The plan is archived');
    await this.assertPartner(actor, dto.partnerId);
    const account = await this.uniqueGuard(
      () =>
        this.prisma.analyticAccount.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            planId: dto.planId,
            code: dto.code?.trim() || null,
            name: dto.name.trim(),
            partnerId: dto.partnerId ?? null,
          },
        }),
      'This plan already has an analytic account with this name',
    );
    await this.log(actor, 'accounting.analytic-account.created', account.id, { name: account.name, planId: account.planId });
    return (await this.listAccounts(actor, { includeArchived: true })).find((a) => a.id === account.id)!;
  }

  async updateAccount(actor: AccountingActor, id: string, dto: UpdateAnalyticAccountDto): Promise<AnalyticAccountDto> {
    const existing = await this.prisma.analyticAccount.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Analytic account not found');
    if (dto.partnerId !== undefined) await this.assertPartner(actor, dto.partnerId);
    await this.uniqueGuard(
      () =>
        this.prisma.analyticAccount.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.code !== undefined ? { code: dto.code?.trim() || null } : {}),
            ...(dto.partnerId !== undefined ? { partnerId: dto.partnerId } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        }),
      'This plan already has an analytic account with this name',
    );
    await this.log(actor, 'accounting.analytic-account.updated', id, { ...dto });
    return (await this.listAccounts(actor, { includeArchived: true })).find((a) => a.id === id)!;
  }

  // ---------------------------------------------------------------
  // REPORT: profit and loss per analytic account
  // ---------------------------------------------------------------

  async report(actor: AccountingActor, q: QueryAnalyticReportDto = {}): Promise<AnalyticReportDto> {
    const date: Prisma.DateTimeFilter = {};
    if (q.dateFrom) date.gte = new Date(q.dateFrom);
    // The last day is included whole (the General Ledger reads it the same way)
    if (q.dateTo) date.lt = new Date(new Date(`${q.dateTo.slice(0, 10)}T00:00:00Z`).getTime() + 86_400_000);
    const base: Prisma.AnalyticLineWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.dateFrom || q.dateTo ? { date } : {}),
      ...(q.planId ? { planId: q.planId } : {}),
    };
    const [income, expense] = await Promise.all([
      this.prisma.analyticLine.groupBy({ by: ['accountId'], where: { ...base, kind: 'INCOME' }, _sum: { amount: true } }),
      this.prisma.analyticLine.groupBy({ by: ['accountId'], where: { ...base, kind: 'EXPENSE' }, _sum: { amount: true } }),
    ]);
    const ids = Array.from(new Set([...income.map((r) => r.accountId), ...expense.map((r) => r.accountId)]));
    const accounts = await this.prisma.analyticAccount.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, code: true, planId: true, plan: { select: { name: true } } },
    });
    const incomeOf = new Map(income.map((r) => [r.accountId, num(r._sum.amount)]));
    const expenseOf = new Map(expense.map((r) => [r.accountId, -num(r._sum.amount)]));
    const rows: AnalyticReportRowDto[] = accounts
      .map((a) => {
        const inc = incomeOf.get(a.id) ?? 0;
        const exp = expenseOf.get(a.id) ?? 0;
        return { accountId: a.id, accountName: a.name, accountCode: a.code, planId: a.planId, planName: a.plan.name, income: inc, expense: exp, balance: inc - exp };
      })
      .sort((x, y) => x.planName.localeCompare(y.planName) || y.balance - x.balance);
    const totals = rows.reduce((t, r) => ({ income: t.income + r.income, expense: t.expense + r.expense, balance: t.balance + r.balance }), { income: 0, expense: 0, balance: 0 });
    return { startDate: q.dateFrom ?? null, endDate: q.dateTo ?? null, planId: q.planId ?? null, rows, totals };
  }

  // ---------------------------------------------------------------

  private async findPlan(actor: AccountingActor, id: string) {
    const plan = await this.prisma.analyticPlan.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!plan) throw new NotFoundException('Analytic plan not found');
    return plan;
  }

  private async assertPartner(actor: AccountingActor, partnerId: string | null | undefined) {
    if (!partnerId) return;
    const partner = await this.prisma.contact.findFirst({ where: { id: partnerId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
    if (!partner) throw new NotFoundException('Partner not found');
  }

  private async uniqueGuard<T>(fn: () => Promise<T>, message: string): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(message);
      throw err;
    }
  }

  private log(actor: AccountingActor, action: string, id: string, details: Record<string, unknown>) {
    return this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'AnalyticAccounting', entityId: id, payload: details });
  }
}
