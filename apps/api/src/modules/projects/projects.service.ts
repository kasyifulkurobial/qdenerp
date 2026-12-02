import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PageResult, ProjectDetailDto, ProjectListItemDto, ProjectTaskDto, TimeEntryDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { assertCompanyUser } from '../../core/modules/company-users';
import { isModuleInstalled, type ModuleActor } from '../../core/modules/module-active.guard';
import { MilestoneDto, MoveTaskDto, ProjectDto, QueryProjectsDto, QueryTasksDto, QueryTimeEntriesDto, TaskDto, TimeEntryDto as TimeEntryInput, TimeEntryStatusDto } from './dto/projects.dto';

const CONCURRENCY = 'The record was changed by another user. Reload and try again.';
const TX = { timeout: 15000, maxWait: 10000 };
const dateOnly = (v: string | null | undefined) => (v ? new Date(`${v.slice(0, 10)}T00:00:00.000Z`) : null);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const taskInclude = { assignee: { select: { fullName: true } }, milestone: { select: { name: true } }, timeEntries: { select: { minutes: true } } } satisfies Prisma.ProjectTaskInclude;

function toTaskDto(t: Prisma.ProjectTaskGetPayload<{ include: typeof taskInclude }>): ProjectTaskDto {
  return {
    id: t.id,
    projectId: t.projectId,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    assigneeId: t.assigneeId,
    assigneeName: t.assignee?.fullName ?? null,
    milestoneId: t.milestoneId,
    milestoneName: t.milestone?.name ?? null,
    dueDate: iso(t.dueDate),
    sortOrder: t.sortOrder,
    completedAt: t.completedAt?.toISOString() ?? null,
    version: t.version,
    loggedMinutes: t.timeEntries.reduce((s, e) => s + e.minutes, 0),
  };
}

/**
 * Customer projects with milestones, tasks (list/kanban) and timesheets. Related quotations and invoices
 * are read from the linked Sales Order only; nothing is invoiced from time entries.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------
  // PROJECTS
  // -------------------------------------------------------------

  private readonly listInclude = {
    customer: { select: { name: true } },
    owner: { select: { fullName: true } },
    tasks: { select: { status: true } },
  } satisfies Prisma.ProjectInclude;

  private toListItem(p: Prisma.ProjectGetPayload<{ include: ProjectsService['listInclude'] }>): ProjectListItemDto {
    const done = p.tasks.filter((t) => t.status === 'DONE').length;
    return {
      id: p.id,
      number: p.number,
      title: p.title,
      customerId: p.customerId,
      customerName: p.customer.name,
      status: p.status,
      ownerName: p.owner?.fullName ?? null,
      startDate: iso(p.startDate),
      dueDate: iso(p.dueDate),
      taskCount: p.tasks.length,
      doneTaskCount: done,
      progress: p.tasks.length ? Math.round((done / p.tasks.length) * 100) : 0,
    };
  }

  async list(actor: ModuleActor, q: QueryProjectsDto): Promise<PageResult<ProjectListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const term = q.search?.trim();
    const where: Prisma.ProjectWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(term ? { OR: [{ title: { contains: term, mode: 'insensitive' } }, { number: { contains: term, mode: 'insensitive' } }, { customer: { name: { contains: term, mode: 'insensitive' } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.project.count({ where }),
      this.prisma.project.findMany({ where, include: this.listInclude, orderBy: [{ createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map((p) => this.toListItem(p)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async get(actor: ModuleActor, id: string): Promise<ProjectDetailDto> {
    const p = await this.prisma.project.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: {
        ...this.listInclude,
        salesOrder: { select: { documentNumber: true } },
        milestones: { include: { tasks: { select: { status: true } } }, orderBy: [{ sequence: 'asc' }, { dueDate: 'asc' }] },
      },
    });
    if (!p) throw new NotFoundException('Project not found');
    const [logged, approved, invoiceCount] = await Promise.all([
      this.prisma.projectTimeEntry.aggregate({ where: { projectId: id, status: { not: 'REJECTED' } }, _sum: { minutes: true } }),
      this.prisma.projectTimeEntry.aggregate({ where: { projectId: id, status: 'APPROVED' }, _sum: { minutes: true } }),
      // Invoices only through a real document link (the project's Sales Order) and only when Invoicing is installed
      p.salesOrderId && (await isModuleInstalled(this.prisma, actor.tenantId, 'invoicing'))
        ? this.prisma.invoice.count({ where: { companyId: actor.companyId, salesOrderId: p.salesOrderId, status: { not: 'CANCELLED' } } })
        : Promise.resolve(null),
    ]);
    return {
      ...this.toListItem(p),
      description: p.description,
      ownerId: p.ownerId,
      salesOrderId: p.salesOrderId,
      salesOrderNumber: p.salesOrder?.documentNumber ?? null,
      invoiceCount,
      version: p.version,
      loggedMinutes: logged._sum.minutes ?? 0,
      approvedMinutes: approved._sum.minutes ?? 0,
      milestones: p.milestones.map((m) => ({
        id: m.id,
        name: m.name,
        dueDate: iso(m.dueDate),
        completedAt: m.completedAt?.toISOString() ?? null,
        taskCount: m.tasks.length,
        doneTaskCount: m.tasks.filter((t) => t.status === 'DONE').length,
      })),
    };
  }

  async save(actor: ModuleActor, id: string | null, dto: ProjectDto): Promise<ProjectDetailDto> {
    const customer = await this.prisma.contact.findFirst({ where: { id: dto.customerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true } });
    if (!customer) throw new BadRequestException('Customer not found or inactive in this company');
    await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, dto.ownerId, 'Project responsible');
    if (dto.salesOrderId) {
      const so = await this.prisma.salesOrder.findFirst({ where: { id: dto.salesOrderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { customerId: true } });
      if (!so) throw new BadRequestException('Sales order not found in this company');
      if (so.customerId !== dto.customerId) throw new BadRequestException('The sales order must belong to the project customer');
    }
    const startDate = dateOnly(dto.startDate);
    const dueDate = dateOnly(dto.dueDate);
    if (startDate && dueDate && dueDate < startDate) throw new BadRequestException('The due date cannot be before the start date');
    const data = {
      customerId: dto.customerId,
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      status: dto.status ?? 'DRAFT',
      startDate,
      dueDate,
      ownerId: dto.ownerId ?? null,
      salesOrderId: dto.salesOrderId ?? null,
    };
    let projectId: string;
    if (id) {
      const res = await this.prisma.project.updateMany({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId, version: dto.version ?? -1 }, data: { ...data, version: { increment: 1 } } });
      if (res.count === 0) {
        const exists = await this.prisma.project.count({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
        if (!exists) throw new NotFoundException('Project not found');
        throw new ConflictException(CONCURRENCY);
      }
      projectId = id;
    } else {
      projectId = await this.prisma.$transaction(async (tx) => {
        const year = new Date().getFullYear();
        const seq = await tx.$queryRaw<Array<{ lastNumber: number }>>`
          INSERT INTO core_document_sequences (id, "tenantId", "companyId", type, year, "lastNumber", "createdAt", "updatedAt")
          VALUES (gen_random_uuid()::text, ${actor.tenantId}, ${actor.companyId}, 'PROJECT', ${year}, 1, now(), now())
          ON CONFLICT ("companyId", type, year) DO UPDATE SET "lastNumber" = core_document_sequences."lastNumber" + 1, "updatedAt" = now()
          RETURNING "lastNumber"`;
        const row = await tx.project.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId, number: `PRJ/${year}/${String(seq[0]!.lastNumber).padStart(5, '0')}` } });
        return row.id;
      }, TX);
    }
    await this.log(actor, id ? 'project.updated' : 'project.created', projectId, { title: data.title, status: data.status }, 'Project');
    return this.get(actor, projectId);
  }

  // -------------------------------------------------------------
  // MILESTONES
  // -------------------------------------------------------------

  async addMilestone(actor: ModuleActor, projectId: string, dto: MilestoneDto): Promise<ProjectDetailDto> {
    await this.project(actor, projectId);
    const count = await this.prisma.projectMilestone.count({ where: { projectId } });
    await this.prisma.projectMilestone.create({ data: { projectId, name: dto.name.trim(), dueDate: dateOnly(dto.dueDate), sequence: count, completedAt: dto.completed ? new Date() : null } });
    return this.get(actor, projectId);
  }

  async updateMilestone(actor: ModuleActor, milestoneId: string, dto: MilestoneDto): Promise<ProjectDetailDto> {
    const m = await this.prisma.projectMilestone.findFirst({ where: { id: milestoneId, project: { tenantId: actor.tenantId, companyId: actor.companyId } } });
    if (!m) throw new NotFoundException('Milestone not found');
    await this.prisma.projectMilestone.update({
      where: { id: milestoneId },
      data: { name: dto.name.trim(), dueDate: dateOnly(dto.dueDate), completedAt: dto.completed ? (m.completedAt ?? new Date()) : null },
    });
    return this.get(actor, m.projectId);
  }

  // -------------------------------------------------------------
  // TASKS
  // -------------------------------------------------------------

  async tasks(actor: ModuleActor, projectId: string | null, q: QueryTasksDto): Promise<ProjectTaskDto[]> {
    if (projectId) await this.project(actor, projectId);
    const rows = await this.prisma.projectTask.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(projectId ? { projectId } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.assignee === 'me' ? { assigneeId: actor.userId ?? '-' } : {}),
      },
      include: taskInclude,
      orderBy: [{ status: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
    return rows.map(toTaskDto);
  }

  async task(actor: ModuleActor, id: string): Promise<ProjectTaskDto> {
    const t = await this.prisma.projectTask.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: taskInclude });
    if (!t) throw new NotFoundException('Task not found');
    return toTaskDto(t);
  }

  async saveTask(actor: ModuleActor, projectId: string | null, taskId: string | null, dto: TaskDto): Promise<ProjectTaskDto> {
    const existing = taskId ? await this.prisma.projectTask.findFirst({ where: { id: taskId, tenantId: actor.tenantId, companyId: actor.companyId } }) : null;
    if (taskId && !existing) throw new NotFoundException('Task not found');
    const pid = existing?.projectId ?? projectId!;
    const project = await this.project(actor, pid);
    if (project.status === 'CANCELLED' || project.status === 'COMPLETED') throw new BadRequestException('The project is already completed or cancelled');
    // Only users of this company can be assigned; task edits by the assignee need tasks.update, creation needs manage
    await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, dto.assigneeId, 'Task assignee');
    if (dto.milestoneId) {
      const ms = await this.prisma.projectMilestone.count({ where: { id: dto.milestoneId, projectId: pid } });
      if (!ms) throw new BadRequestException('The milestone does not belong to this project');
    }
    if (existing && !actor.can('projects.manage')) {
      // The same rule as moving a task: the assignee edits their own task, and handing it to someone else is a manager's call
      if (existing.assigneeId !== actor.userId) throw new ForbiddenException('Only the task assignee or a project manager can edit this task');
      if ((dto.assigneeId ?? null) !== (existing.assigneeId ?? null)) throw new ForbiddenException('Only a project manager can reassign a task');
    }
    const status = dto.status ?? existing?.status ?? 'TODO';
    const data = {
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      status,
      priority: dto.priority ?? existing?.priority ?? 'MEDIUM',
      assigneeId: dto.assigneeId ?? null,
      milestoneId: dto.milestoneId ?? null,
      dueDate: dateOnly(dto.dueDate),
      completedAt: status === 'DONE' ? (existing?.completedAt ?? new Date()) : null,
    };
    let id: string;
    if (existing) {
      const res = await this.prisma.projectTask.updateMany({ where: { id: existing.id, version: dto.version ?? -1 }, data: { ...data, version: { increment: 1 } } });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
      id = existing.id;
    } else {
      if (!actor.can('projects.manage')) throw new ForbiddenException('Creating tasks requires the manage projects permission');
      const last = await this.prisma.projectTask.aggregate({ where: { projectId: pid, status }, _max: { sortOrder: true } });
      id = (await this.prisma.projectTask.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId, projectId: pid, sortOrder: (last._max.sortOrder ?? -1) + 1 } })).id;
    }
    await this.log(actor, existing ? 'project.task.updated' : 'project.task.created', id, { projectId: pid, status }, 'ProjectTask');
    return this.task(actor, id);
  }

  /** Kanban move (drag-and-drop or the status menu): persisted with a version check. */
  async moveTask(actor: ModuleActor, id: string, dto: MoveTaskDto): Promise<ProjectTaskDto> {
    const t = await this.prisma.projectTask.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: { project: { select: { status: true } } } });
    if (!t) throw new NotFoundException('Task not found');
    if (t.project.status === 'CANCELLED' || t.project.status === 'COMPLETED') throw new BadRequestException('The project is already completed or cancelled');
    if (!actor.can('projects.manage') && t.assigneeId !== actor.userId) throw new ForbiddenException('Only the task assignee or a project manager can move this task');
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.projectTask.updateMany({
        where: { id, version: dto.version },
        data: { status: dto.status, sortOrder: dto.sortOrder, completedAt: dto.status === 'DONE' ? (t.completedAt ?? new Date()) : null, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
      // Keep the target column's order gap-free after the insert
      const column = await tx.projectTask.findMany({ where: { projectId: t.projectId, status: dto.status, id: { not: id } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true } });
      let order = 0;
      for (const c of column) {
        if (order === dto.sortOrder) order++;
        await tx.projectTask.update({ where: { id: c.id }, data: { sortOrder: order++ } });
      }
    }, TX);
    if (t.status !== dto.status) await this.log(actor, 'project.task.moved', id, { from: t.status, to: dto.status }, 'ProjectTask');
    return this.task(actor, id);
  }

  // -------------------------------------------------------------
  // TIME ENTRIES
  // -------------------------------------------------------------

  private readonly entryInclude = { user: { select: { fullName: true } }, approvedBy: { select: { fullName: true } }, task: { select: { title: true } } } satisfies Prisma.ProjectTimeEntryInclude;

  private toEntryDto(e: Prisma.ProjectTimeEntryGetPayload<{ include: ProjectsService['entryInclude'] }>): TimeEntryDto {
    return {
      id: e.id,
      projectId: e.projectId,
      taskId: e.taskId,
      taskTitle: e.task?.title ?? null,
      userId: e.userId,
      userName: e.user.fullName,
      date: e.date.toISOString().slice(0, 10),
      minutes: e.minutes,
      description: e.description,
      billable: e.billable,
      status: e.status,
      approvedByName: e.approvedBy?.fullName ?? null,
      version: e.version,
    };
  }

  async timeEntries(actor: ModuleActor, q: QueryTimeEntriesDto): Promise<PageResult<TimeEntryDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where: Prisma.ProjectTimeEntryWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.status ? { status: q.status } : {}),
      // Without approval rights a user sees only their own entries
      ...(q.user === 'me' || !actor.can('projects.time.approve') ? { userId: actor.userId ?? '-' } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.projectTimeEntry.count({ where }),
      this.prisma.projectTimeEntry.findMany({ where, include: this.entryInclude, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map((e) => this.toEntryDto(e)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async logTime(actor: ModuleActor, projectId: string, dto: TimeEntryInput): Promise<TimeEntryDto> {
    if (!actor.userId) throw new ForbiddenException('Unknown user');
    const replay = await this.prisma.projectTimeEntry.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: dto.idempotencyKey } }, include: this.entryInclude });
    if (replay) {
      if (replay.userId !== actor.userId || replay.projectId !== projectId) throw new ConflictException('This entry key is already in use');
      return this.toEntryDto(replay);
    }
    const project = await this.project(actor, projectId);
    if (project.status !== 'ACTIVE' && project.status !== 'ON_HOLD') throw new BadRequestException('Time can only be logged on active projects');
    if (dto.taskId) {
      const t = await this.prisma.projectTask.count({ where: { id: dto.taskId, projectId } });
      if (!t) throw new BadRequestException('The task does not belong to this project');
    }
    const date = dateOnly(dto.date)!;
    if (date > new Date(Date.now() + 864e5)) throw new BadRequestException('Time cannot be logged for a future date');
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        // Serialize per user and day, so concurrent entries cannot exceed 24 hours together
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`timesheet:${actor.userId}:${dto.date.slice(0, 10)}`}, 0))::text AS locked`;
        const day = await tx.projectTimeEntry.aggregate({ where: { userId: actor.userId!, date, status: { not: 'REJECTED' } }, _sum: { minutes: true } });
        if ((day._sum.minutes ?? 0) + dto.minutes > 1440) throw new BadRequestException('Your total time on this date would exceed 24 hours');
        const row = await tx.projectTimeEntry.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            projectId,
            taskId: dto.taskId ?? null,
            userId: actor.userId!,
            date,
            minutes: dto.minutes,
            description: dto.description.trim(),
            billable: dto.billable,
            idempotencyKey: dto.idempotencyKey,
          },
        });
        return row.id;
      }, TX);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await this.prisma.projectTimeEntry.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: dto.idempotencyKey } }, include: this.entryInclude });
        if (winner) return this.toEntryDto(winner);
      }
      throw err;
    }
    await this.log(actor, 'project.time.logged', id, { projectId, minutes: dto.minutes, billable: dto.billable }, 'ProjectTimeEntry');
    const row = await this.prisma.projectTimeEntry.findUniqueOrThrow({ where: { id }, include: this.entryInclude });
    return this.toEntryDto(row);
  }

  async setTimeStatus(actor: ModuleActor, id: string, dto: TimeEntryStatusDto): Promise<TimeEntryDto> {
    const e = await this.prisma.projectTimeEntry.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!e) throw new NotFoundException('Time entry not found');
    if (e.userId === actor.userId) throw new ForbiddenException('Your own time entries must be approved by someone else');
    if (e.status !== 'SUBMITTED') throw new BadRequestException('Only submitted time entries can be approved or rejected');
    const res = await this.prisma.projectTimeEntry.updateMany({
      where: { id, version: dto.version, status: 'SUBMITTED' },
      data: { status: dto.status, approvedById: actor.userId, approvedAt: new Date(), version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY);
    await this.log(actor, `project.time.${dto.status.toLowerCase()}`, id, { minutes: e.minutes }, 'ProjectTimeEntry');
    const row = await this.prisma.projectTimeEntry.findUniqueOrThrow({ where: { id }, include: this.entryInclude });
    return this.toEntryDto(row);
  }

  /** Smart Button count on a contact. */
  async forContact(actor: ModuleActor, contactId: string): Promise<{ count: number }> {
    return { count: await this.prisma.project.count({ where: { tenantId: actor.tenantId, companyId: actor.companyId, customerId: contactId } }) };
  }

  private async project(actor: ModuleActor, id: string) {
    const p = await this.prisma.project.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!p) throw new NotFoundException('Project not found');
    return p;
  }

  private async log(actor: ModuleActor, action: string, entityId: string, payload: Record<string, unknown>, entity: string): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity, entityId, payload });
  }
}
