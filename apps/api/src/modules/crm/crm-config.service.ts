import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CrmActivityPlanDto,
  CrmRecurringPlanDto,
  CrmSettingsDto,
  RecordActivityDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { assertOwned } from '../../core/commercial/ownership';
import { CrmService } from './crm.service';
import {
  ActivityPlanTemplateDto,
  CreateActivityPlanDto,
  CreateRecurringPlanDto,
  QueryCrmPlansDto,
  UpdateActivityPlanDto,
  UpdateCrmSettingsBodyDto,
  UpdateRecurringPlanDto,
} from './dto/crm-config.dto';

type Page<T> = { data: T[]; meta: { total: number; page: number; limit: number; totalPages: number } };

const planInclude = {
  templates: {
    orderBy: [{ sequence: 'asc' as const }, { createdAt: 'asc' as const }],
    include: {
      activityType: { select: { name: true } },
      responsibleUser: { select: { fullName: true } },
    },
  },
} satisfies Prisma.CrmActivityPlanInclude;
type PlanRow = Prisma.CrmActivityPlanGetPayload<{ include: typeof planInclude }>;

function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Due date of a template: the base date plus its delay (days, weeks or calendar months). */
export function addDelay(base: Date, count: number, unit: 'DAYS' | 'WEEKS' | 'MONTHS'): Date {
  if (unit === 'MONTHS') return addMonthsUtc(base, count);
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + count * (unit === 'WEEKS' ? 7 : 1));
  return d;
}

@Injectable()
export class CrmConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crm: CrmService,
  ) {}

  private paging(q: QueryCrmPlansDto) {
    const page = Math.max(1, q.page || 1);
    const limit = Math.min(100, Math.max(1, q.limit || 20));
    return { page, limit, skip: (page - 1) * limit };
  }

  private async assertUniqueName(
    model: 'crmRecurringPlan' | 'crmActivityPlan',
    tenantId: string,
    companyId: string,
    name: string,
    excludeId?: string,
  ): Promise<void> {
    const delegate = this.prisma[model] as unknown as { findFirst(args: Record<string, unknown>): Promise<{ id: string } | null> };
    const clash = await delegate.findFirst({
      where: { tenantId, companyId, name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`A plan named "${name}" already exists`);
  }

  // -------------------------------------------------------------
  // RECURRING PLANS (Odoo crm.recurring.plan)
  // -------------------------------------------------------------

  private toRecurringDto(p: Prisma.CrmRecurringPlanGetPayload<object>): CrmRecurringPlanDto {
    return {
      id: p.id,
      companyId: p.companyId,
      name: p.name,
      numberOfMonths: p.numberOfMonths,
      sequence: p.sequence,
      isActive: p.isActive,
      version: p.version,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async listRecurringPlans(tenantId: string, companyId: string, q: QueryCrmPlansDto): Promise<Page<CrmRecurringPlanDto>> {
    await this.crm.assertModuleActive(tenantId);
    const { page, limit, skip } = this.paging(q);
    const where: Prisma.CrmRecurringPlanWhereInput = {
      tenantId,
      companyId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search?.trim() ? { name: { contains: q.search.trim(), mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.crmRecurringPlan.count({ where }),
      this.prisma.crmRecurringPlan.findMany({ where, orderBy: [{ sequence: 'asc' }, { name: 'asc' }], skip, take: limit }),
    ]);
    return { data: rows.map((r) => this.toRecurringDto(r)), meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async createRecurringPlan(tenantId: string, companyId: string, userId: string, dto: CreateRecurringPlanDto): Promise<CrmRecurringPlanDto> {
    await this.crm.assertModuleActive(tenantId);
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Name is required');
    await this.assertUniqueName('crmRecurringPlan', tenantId, companyId, name);
    const created = await this.prisma.crmRecurringPlan.create({
      data: {
        tenantId, companyId, name,
        numberOfMonths: dto.numberOfMonths,
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive ?? true,
        createdById: userId,
        updatedById: userId,
      },
    });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_RECURRING_PLAN_CREATED', entity: 'CrmRecurringPlan', entityId: created.id, payload: { name, numberOfMonths: created.numberOfMonths } });
    return this.toRecurringDto(created);
  }

  async updateRecurringPlan(tenantId: string, companyId: string, userId: string, id: string, dto: UpdateRecurringPlanDto): Promise<CrmRecurringPlanDto> {
    await this.crm.assertModuleActive(tenantId);
    const existing = await this.prisma.crmRecurringPlan.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Recurring plan not found');
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException('Name is required');
    if (name && name.toLowerCase() !== existing.name.toLowerCase()) await this.assertUniqueName('crmRecurringPlan', tenantId, companyId, name, id);
    const updated = await this.prisma.crmRecurringPlan.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(dto.numberOfMonths !== undefined ? { numberOfMonths: dto.numberOfMonths } : {}),
        ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        updatedById: userId,
        version: { increment: 1 },
      },
    });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_RECURRING_PLAN_UPDATED', entity: 'CrmRecurringPlan', entityId: id, payload: { name: updated.name, changed: Object.keys(dto) } });
    return this.toRecurringDto(updated);
  }

  async deleteRecurringPlan(tenantId: string, companyId: string, userId: string, id: string): Promise<{ success: boolean }> {
    await this.crm.assertModuleActive(tenantId);
    const existing = await this.prisma.crmRecurringPlan.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Recurring plan not found');
    // No CRM record points at a recurring plan yet, so nothing can block the delete (archive through isActive otherwise)
    await this.prisma.crmRecurringPlan.delete({ where: { id } });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_RECURRING_PLAN_DELETED', entity: 'CrmRecurringPlan', entityId: id, payload: { name: existing.name } });
    return { success: true };
  }

  // -------------------------------------------------------------
  // ACTIVITY PLANS (Odoo mail.activity.plan + templates)
  // -------------------------------------------------------------

  private toPlanDto(p: PlanRow): CrmActivityPlanDto {
    return {
      id: p.id,
      companyId: p.companyId,
      name: p.name,
      isActive: p.isActive,
      version: p.version,
      templates: p.templates.map((t) => ({
        id: t.id,
        sequence: t.sequence,
        activityTypeId: t.activityTypeId,
        activityTypeName: t.activityType.name,
        summary: t.summary,
        note: t.note,
        responsibleType: t.responsibleType,
        responsibleUserId: t.responsibleUserId,
        responsibleUserName: t.responsibleUser?.fullName ?? null,
        delayCount: t.delayCount,
        delayUnit: t.delayUnit,
        delayFrom: t.delayFrom,
      })),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async listActivityPlans(tenantId: string, companyId: string, q: QueryCrmPlansDto): Promise<Page<CrmActivityPlanDto>> {
    await this.crm.assertModuleActive(tenantId);
    const { page, limit, skip } = this.paging(q);
    const where: Prisma.CrmActivityPlanWhereInput = {
      tenantId,
      companyId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search?.trim() ? { name: { contains: q.search.trim(), mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.crmActivityPlan.count({ where }),
      this.prisma.crmActivityPlan.findMany({ where, include: planInclude, orderBy: { name: 'asc' }, skip, take: limit }),
    ]);
    return { data: rows.map((r) => this.toPlanDto(r)), meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async getActivityPlan(tenantId: string, companyId: string, id: string): Promise<CrmActivityPlanDto> {
    await this.crm.assertModuleActive(tenantId);
    const plan = await this.prisma.crmActivityPlan.findFirst({ where: { id, tenantId, companyId }, include: planInclude });
    if (!plan) throw new NotFoundException('Activity plan not found');
    return this.toPlanDto(plan);
  }

  /** Every activity type and responsible user of the templates must belong to the company; OTHER needs a user. */
  private async validateTemplates(tenantId: string, companyId: string, templates: ActivityPlanTemplateDto[]): Promise<void> {
    const scope = { tenantId, companyId };
    templates.forEach((t, i) => {
      const type = t.responsibleType ?? 'SALESPERSON';
      if (type === 'OTHER' && !t.responsibleUserId) {
        throw new BadRequestException(`Template ${i + 1}: choose the responsible user, or set the responsible to the salesperson`);
      }
    });
    await assertOwned(this.prisma, scope, {
      activityType: templates.map((t) => t.activityTypeId),
      user: templates.filter((t) => (t.responsibleType ?? 'SALESPERSON') === 'OTHER').map((t) => t.responsibleUserId),
    });
    const typeIds = Array.from(new Set(templates.map((t) => t.activityTypeId)));
    if (typeIds.length) {
      const inactive = await this.prisma.activityType.count({ where: { id: { in: typeIds }, isActive: false } });
      if (inactive > 0) throw new BadRequestException('An archived activity type cannot be used in a plan');
    }
  }

  private templateRows(tenantId: string, companyId: string, templates: ActivityPlanTemplateDto[]) {
    return templates.map((t, i) => {
      const responsibleType = t.responsibleType ?? 'SALESPERSON';
      return {
        tenantId,
        companyId,
        sequence: t.sequence ?? (i + 1) * 10,
        activityTypeId: t.activityTypeId,
        summary: t.summary?.trim() || null,
        note: t.note?.trim() || null,
        responsibleType,
        responsibleUserId: responsibleType === 'OTHER' ? t.responsibleUserId ?? null : null,
        delayCount: t.delayCount ?? 0,
        delayUnit: t.delayUnit ?? 'DAYS',
        delayFrom: t.delayFrom ?? 'PLAN_DATE',
      };
    });
  }

  async createActivityPlan(tenantId: string, companyId: string, userId: string, dto: CreateActivityPlanDto): Promise<CrmActivityPlanDto> {
    await this.crm.assertModuleActive(tenantId);
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Name is required');
    await this.assertUniqueName('crmActivityPlan', tenantId, companyId, name);
    const templates = dto.templates ?? [];
    await this.validateTemplates(tenantId, companyId, templates);
    const id = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.crmActivityPlan.create({
        data: { tenantId, companyId, name, isActive: dto.isActive ?? true, createdById: userId, updatedById: userId },
      });
      if (templates.length) await tx.crmActivityPlanTemplate.createMany({ data: this.templateRows(tenantId, companyId, templates).map((r) => ({ ...r, planId: plan.id })) });
      return plan.id;
    });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_ACTIVITY_PLAN_CREATED', entity: 'CrmActivityPlan', entityId: id, payload: { name, templates: templates.length } });
    return this.getActivityPlan(tenantId, companyId, id);
  }

  async updateActivityPlan(tenantId: string, companyId: string, userId: string, id: string, dto: UpdateActivityPlanDto): Promise<CrmActivityPlanDto> {
    await this.crm.assertModuleActive(tenantId);
    const existing = await this.prisma.crmActivityPlan.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Activity plan not found');
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException('Name is required');
    if (name && name.toLowerCase() !== existing.name.toLowerCase()) await this.assertUniqueName('crmActivityPlan', tenantId, companyId, name, id);
    if (dto.templates) await this.validateTemplates(tenantId, companyId, dto.templates);
    await this.prisma.$transaction(async (tx) => {
      await tx.crmActivityPlan.update({
        where: { id },
        data: {
          ...(name ? { name } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          updatedById: userId,
          version: { increment: 1 },
        },
      });
      if (dto.templates) {
        await tx.crmActivityPlanTemplate.deleteMany({ where: { planId: id } });
        if (dto.templates.length) await tx.crmActivityPlanTemplate.createMany({ data: this.templateRows(tenantId, companyId, dto.templates).map((r) => ({ ...r, planId: id })) });
      }
    });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_ACTIVITY_PLAN_UPDATED', entity: 'CrmActivityPlan', entityId: id, payload: { name: name ?? existing.name, changed: Object.keys(dto) } });
    return this.getActivityPlan(tenantId, companyId, id);
  }

  async deleteActivityPlan(tenantId: string, companyId: string, userId: string, id: string): Promise<{ success: boolean }> {
    await this.crm.assertModuleActive(tenantId);
    const existing = await this.prisma.crmActivityPlan.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Activity plan not found');
    // Launched activities are ordinary activities with no link back to the plan, so a plan can always be deleted
    await this.prisma.crmActivityPlan.delete({ where: { id } });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_ACTIVITY_PLAN_DELETED', entity: 'CrmActivityPlan', entityId: id, payload: { name: existing.name } });
    return { success: true };
  }

  /**
   * Launch an activity plan on a lead or an opportunity (Odoo "Launch plan"): one activity per template, due date = plan date
   * (or the previous activity's due date) + the template delay, all created in one transaction. The activities are the universal
   * record activities of the document (CRM_RECORD), the same ones the chatter and My Activities show.
   */
  async launchPlan(
    tenantId: string,
    companyId: string,
    userId: string,
    recordType: 'LEAD' | 'OPPORTUNITY',
    recordId: string,
    planId: string,
    date?: string,
  ): Promise<RecordActivityDto[]> {
    await this.crm.assertModuleActive(tenantId);
    const record = await this.prisma.crmRecord.findFirst({
      where: { id: recordId, tenantId, companyId, recordType },
      select: { id: true, title: true, ownerId: true, status: true },
    });
    if (!record) throw new NotFoundException(`${recordType === 'LEAD' ? 'Lead' : 'Opportunity'} not found`);
    if (record.status === 'ARCHIVED') throw new BadRequestException('An archived record cannot get new activities');

    const plan = await this.prisma.crmActivityPlan.findFirst({
      where: { id: planId, tenantId, companyId },
      include: { templates: { orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }], include: { activityType: true } } },
    });
    if (!plan) throw new NotFoundException('Activity plan not found');
    if (!plan.isActive) throw new BadRequestException('This activity plan is archived');
    if (plan.templates.length === 0) throw new BadRequestException('This activity plan has no activities to launch');

    const planDate = date ? new Date(`${date.slice(0, 10)}T12:00:00.000Z`) : new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00.000Z`);

    // Resolve every assignee and due date first: a plan that cannot be launched in full launches nothing
    let previous = planDate;
    const planned = plan.templates.map((t) => {
      if (!t.activityType.isActive) throw new BadRequestException(`The activity type "${t.activityType.name}" is archived`);
      const assignee = t.responsibleType === 'OTHER' ? t.responsibleUserId : record.ownerId;
      if (!assignee) {
        throw new BadRequestException(t.responsibleType === 'OTHER'
          ? `The activity "${t.activityType.name}" has no responsible user`
          : 'Assign a salesperson to this record first: the plan gives its activities to the salesperson');
      }
      const base = t.delayFrom === 'PREVIOUS_ACTIVITY' ? previous : planDate;
      const dueDate = addDelay(base, t.delayCount, t.delayUnit);
      previous = dueDate;
      return { t, assignee, dueDate };
    });
    await assertOwned(this.prisma, { tenantId, companyId }, { user: planned.map((p) => p.assignee) });

    const created = await this.prisma.$transaction(async (tx) => {
      const out: string[] = [];
      for (const { t, assignee, dueDate } of planned) {
        const summary = t.summary?.trim() || t.activityType.defaultSummary?.trim() || t.activityType.name;
        const row = await tx.recordActivity.create({
          data: {
            tenantId, companyId,
            documentType: 'CRM_RECORD',
            documentId: record.id,
            documentNumber: record.title.slice(0, 100),
            activityTypeId: t.activityTypeId,
            summary: summary.slice(0, 255),
            note: t.note,
            dueDate,
            assignedToId: assignee,
            createdById: userId,
            status: 'PLANNED',
          },
        });
        await tx.chatterMessage.create({
          data: {
            tenantId, companyId,
            documentType: 'CRM_RECORD',
            documentId: record.id,
            messageType: 'TRACKING',
            body: `Scheduled activity: ${t.activityType.name} "${row.summary}" due on ${dueDate.toISOString().slice(0, 10)} (plan "${plan.name}")`,
            authorId: userId,
          },
        });
        out.push(row.id);
      }
      return out;
    });

    await this.audit.log({
      tenantId, companyId, userId,
      action: 'CRM_ACTIVITY_PLAN_LAUNCHED', entity: 'CrmRecord', entityId: record.id,
      payload: { planId: plan.id, plan: plan.name, activities: created.length, date: planDate.toISOString().slice(0, 10) },
    });

    const rows = await this.prisma.recordActivity.findMany({
      where: { id: { in: created } },
      include: {
        activityType: true,
        assignedTo: { select: { fullName: true } },
        createdBy: { select: { fullName: true } },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const todayStr = new Date().toISOString().slice(0, 10);
    return created.map((rid) => {
      const r = byId.get(rid)!;
      const due = r.dueDate.toISOString().slice(0, 10);
      return {
        id: r.id,
        companyId: r.companyId,
        documentType: r.documentType,
        documentId: r.documentId,
        documentNumber: r.documentNumber,
        activityTypeId: r.activityTypeId,
        activityTypeName: r.activityType.name,
        activityTypeIcon: r.activityType.icon,
        summary: r.summary,
        note: r.note,
        dueDate: due,
        assignedToId: r.assignedToId,
        assignedToName: r.assignedTo.fullName,
        createdById: r.createdById,
        createdByName: r.createdBy.fullName,
        status: 'PLANNED' as const,
        urgency: due < todayStr ? ('OVERDUE' as const) : due === todayStr ? ('TODAY' as const) : ('PLANNED' as const),
        doneAt: null,
        feedback: null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  // -------------------------------------------------------------
  // SETTINGS (only what changes behaviour: see CrmSetting)
  // -------------------------------------------------------------

  async getSettings(tenantId: string, companyId: string): Promise<CrmSettingsDto> {
    await this.crm.assertModuleActive(tenantId);
    const row = await this.prisma.crmSetting.findUnique({ where: { companyId } });
    return this.toSettingsDto(row);
  }

  async updateSettings(tenantId: string, companyId: string, userId: string, dto: UpdateCrmSettingsBodyDto): Promise<CrmSettingsDto> {
    await this.crm.assertModuleActive(tenantId);
    const data = {
      ...(dto.scheduledAssignmentEnabled !== undefined ? { scheduledAssignmentEnabled: dto.scheduledAssignmentEnabled } : {}),
      ...(dto.assignmentWindowDays !== undefined ? { assignmentWindowDays: dto.assignmentWindowDays } : {}),
    };
    const row = await this.prisma.crmSetting.upsert({
      where: { companyId },
      create: { tenantId, companyId, ...data, updatedById: userId },
      update: { ...data, updatedById: userId, version: { increment: 1 } },
    });
    await this.audit.log({ tenantId, companyId, userId, action: 'CRM_SETTINGS_UPDATED', entity: 'CrmSetting', entityId: row.id, payload: { ...data } });
    return this.toSettingsDto(row);
  }

  private toSettingsDto(row: Prisma.CrmSettingGetPayload<object> | null): CrmSettingsDto {
    const interval = Number(process.env.CRM_ASSIGNMENT_INTERVAL_MINUTES ?? 360);
    return {
      scheduledAssignmentEnabled: row?.scheduledAssignmentEnabled ?? true,
      assignmentWindowDays: row?.assignmentWindowDays ?? 30,
      schedulerIntervalMinutes: interval > 0 ? interval : 0,
      version: row?.version ?? 0,
      updatedAt: row ? row.updatedAt.toISOString() : null,
    };
  }
}
