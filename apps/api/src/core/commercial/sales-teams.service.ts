import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SalesTeam, SalesTeamMember, User } from '@prisma/client';
import type {
  CreateSalesTeamDto,
  SalesTeamDto,
  SalesTeamMemberDto,
  UpdateSalesTeamDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, providedFields } from '../audit/audit.service';
import { assertCompanyUser } from '../modules/company-users';

export interface CommercialActor {
  tenantId: string;
  companyId: string;
  userId: string;
}

type TeamWithRelations = SalesTeam & {
  leader: Pick<User, 'id' | 'fullName'> | null;
  members: Array<SalesTeamMember & { user: Pick<User, 'id' | 'fullName' | 'email'> }>;
};

function toDto(t: TeamWithRelations): SalesTeamDto {
  return {
    id: t.id,
    companyId: t.companyId,
    name: t.name,
    leaderId: t.leaderId,
    leaderName: t.leader?.fullName ?? null,
    invoicingTarget: t.invoicingTarget.toFixed(2),
    currencyCode: t.currencyCode,
    sequence: t.sequence,
    isActive: t.isActive,
    assignmentEnabled: t.assignmentEnabled ?? false,
    assignmentDomain: t.assignmentDomain ?? null,
    assignmentMax: t.assignmentMax ?? 30,
    memberCount: (t.members || []).length,
    members: (t.members || []).map((m) => ({
      id: m.id,
      userId: m.userId,
      userName: m.user.fullName,
      userEmail: m.user.email,
      assignmentMax: m.assignmentMax ?? 30,
      leadsAssignedMonth: m.leadsAssignedMonth ?? 0,
      createdAt: m.createdAt.toISOString(),
    })),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

@Injectable()
export class SalesTeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async ensureDefaults(tenantId: string, companyId: string): Promise<void> {
    const count = await this.prisma.salesTeam.count({ where: { companyId } });
    if (count > 0) return;

    // Pick first active company user as default leader
    const firstUser = await this.prisma.membership.findFirst({
      where: { companyId, isActive: true, user: { isActive: true } },
      select: { userId: true },
      orderBy: { createdAt: 'asc' },
    });

    const team = await this.prisma.salesTeam.create({
      data: {
        tenantId,
        companyId,
        name: 'Sales Team',
        leaderId: firstUser?.userId ?? null,
        invoicingTarget: new Prisma.Decimal('100000000.00'),
        sequence: 10,
      },
    });

    if (firstUser?.userId) {
      await this.prisma.salesTeamMember.create({
        data: {
          tenantId,
          companyId,
          teamId: team.id,
          userId: firstUser.userId,
        },
      });
    }
  }

  async getCompanyUsers(actor: CommercialActor): Promise<Array<{ id: string; fullName: string }>> {
    const memberships = await this.prisma.membership.findMany({
      where: { companyId: actor.companyId, isActive: true, user: { isActive: true } },
      select: {
        user: { select: { id: true, fullName: true } },
      },
      orderBy: { user: { fullName: 'asc' } },
    });
    return memberships.map((m) => ({ id: m.user.id, fullName: m.user.fullName }));
  }

  async list(actor: CommercialActor, includeInactive = false): Promise<SalesTeamDto[]> {
    await this.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.salesTeam.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: {
        leader: { select: { id: true, fullName: true } },
        members: {
          include: { user: { select: { id: true, fullName: true, email: true } } },
        },
      },
      orderBy: [{ sequence: 'asc' }, { name: 'asc' }],
    });

    return rows.map(toDto);
  }

  async get(actor: CommercialActor, id: string): Promise<SalesTeamDto> {
    const row = await this.prisma.salesTeam.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: {
        leader: { select: { id: true, fullName: true } },
        members: {
          include: { user: { select: { id: true, fullName: true, email: true } } },
        },
      },
    });
    if (!row) throw new NotFoundException(`Sales team with id ${id} not found`);
    return toDto(row);
  }

  async create(actor: CommercialActor, dto: CreateSalesTeamDto): Promise<SalesTeamDto> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Sales team name is required');

    if (dto.leaderId) {
      await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, dto.leaderId, 'Leader');
    }

    if (dto.memberIds) {
      for (const uid of dto.memberIds) {
        await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, uid, 'Member');
      }
    }

    const existing = await this.prisma.salesTeam.findFirst({
      where: { companyId: actor.companyId, name },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`Sales team "${name}" already exists`);

    const created = await this.prisma.salesTeam.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        name,
        leaderId: dto.leaderId || null,
        invoicingTarget: new Prisma.Decimal(dto.invoicingTarget || 0),
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive ?? true,
        assignmentEnabled: dto.assignmentEnabled ?? false,
        assignmentDomain: dto.assignmentDomain ?? null,
        assignmentMax: dto.assignmentMax ?? 30,
        createdById: actor.userId,
        members: dto.memberIds?.length
          ? {
              create: dto.memberIds.map((uid) => ({
                tenantId: actor.tenantId,
                companyId: actor.companyId,
                userId: uid,
                // The team limit is the monthly limit of each member (members have no screen of their own for it)
                assignmentMax: dto.assignmentMax ?? 30,
                createdById: actor.userId,
              })),
            }
          : undefined,
      },
      include: {
        leader: { select: { id: true, fullName: true } },
        members: {
          include: { user: { select: { id: true, fullName: true, email: true } } },
        },
      },
    });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'sales-team.created',
      entity: 'SalesTeam',
      entityId: created.id,
      payload: { name: created.name },
    });

    return toDto(created);
  }

  async update(actor: CommercialActor, id: string, dto: UpdateSalesTeamDto): Promise<SalesTeamDto> {
    const team = await this.prisma.salesTeam.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!team) throw new NotFoundException(`Sales team with id ${id} not found`);

    if (dto.name) {
      const name = dto.name.trim();
      const existing = await this.prisma.salesTeam.findFirst({
        where: { companyId: actor.companyId, name, NOT: { id } },
        select: { id: true },
      });
      if (existing) throw new ConflictException(`Sales team "${name}" already exists`);
    }

    if (dto.leaderId) {
      await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, dto.leaderId, 'Leader');
    }

    if (dto.memberIds) {
      for (const uid of dto.memberIds) {
        await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, uid, 'Member');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.memberIds) {
        // Only the members that left are removed and only the new ones are added: the ones that stay keep their own limit
        const wanted = Array.from(new Set(dto.memberIds));
        await tx.salesTeamMember.deleteMany({ where: { teamId: id, userId: { notIn: wanted } } });
        const staying = new Set((await tx.salesTeamMember.findMany({ where: { teamId: id }, select: { userId: true } })).map((m) => m.userId));
        const joining = wanted.filter((uid) => !staying.has(uid));
        if (joining.length > 0) {
          await tx.salesTeamMember.createMany({
            data: joining.map((uid) => ({
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              teamId: id,
              userId: uid,
              assignmentMax: dto.assignmentMax ?? team.assignmentMax,
              createdById: actor.userId,
            })),
          });
        }
      }
      // A new team limit applies to every member of the team
      if (dto.assignmentMax !== undefined) {
        await tx.salesTeamMember.updateMany({ where: { teamId: id }, data: { assignmentMax: dto.assignmentMax } });
      }

      return tx.salesTeam.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.leaderId !== undefined ? { leaderId: dto.leaderId || null } : {}),
          ...(dto.invoicingTarget !== undefined ? { invoicingTarget: new Prisma.Decimal(dto.invoicingTarget) } : {}),
          ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.assignmentEnabled !== undefined ? { assignmentEnabled: dto.assignmentEnabled } : {}),
          ...(dto.assignmentDomain !== undefined ? { assignmentDomain: dto.assignmentDomain } : {}),
          ...(dto.assignmentMax !== undefined ? { assignmentMax: dto.assignmentMax } : {}),
          version: { increment: 1 },
        },
        include: {
          leader: { select: { id: true, fullName: true } },
          members: {
            include: { user: { select: { id: true, fullName: true, email: true } } },
          },
        },
      });
    });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'sales-team.updated',
      entity: 'SalesTeam',
      entityId: updated.id,
      payload: { changes: providedFields(dto) },
    });

    return toDto(updated);
  }

  async delete(actor: CommercialActor, id: string): Promise<void> {
    const team = await this.prisma.salesTeam.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!team) throw new NotFoundException(`Sales team with id ${id} not found`);

    await this.prisma.salesTeam.delete({ where: { id } });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'sales-team.deleted',
      entity: 'SalesTeam',
      entityId: id,
      payload: { name: team.name },
    });
  }
}
