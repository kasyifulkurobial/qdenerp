import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { CrmCustomerItemDto, PaginatedCrmCustomersResponse } from '@nusa-erp/core-manifest';

export interface FindCrmRecordsOptions {
  where: Prisma.CrmRecordWhereInput;
  skip: number;
  take: number;
  orderBy: Prisma.CrmRecordOrderByWithRelationInput;
}

export interface FindCrmActivitiesOptions {
  where: Prisma.CrmActivityWhereInput;
  skip: number;
  take: number;
  orderBy: Prisma.CrmActivityOrderByWithRelationInput;
}

type CustomerStats = { leads: number; opportunities: number; won: number; openRevenue: number; last: Date | null };

@Injectable()
export class CrmRepository {
  constructor(private readonly prisma: PrismaService) {}

  // -------------------------------------------------------------
  // CRM CUSTOMERS (contacts used by CRM records)
  // -------------------------------------------------------------

  /** Per-contact record counts in one grouped query (no N+1) */
  private async customerStats(tenantId: string, companyId: string, contactIds: string[]): Promise<Map<string, CustomerStats>> {
    const groups = await this.prisma.crmRecord.groupBy({
      by: ['contactId', 'recordType', 'status'],
      where: { tenantId, companyId, contactId: { in: contactIds } },
      _count: { _all: true },
      _sum: { expectedRevenue: true },
      _max: { updatedAt: true },
    });
    const stats = new Map<string, CustomerStats>();
    for (const g of groups) {
      if (!g.contactId) continue;
      const s = stats.get(g.contactId) ?? { leads: 0, opportunities: 0, won: 0, openRevenue: 0, last: null };
      const n = g._count._all;
      if (g.recordType === 'LEAD') s.leads += n;
      else {
        s.opportunities += n;
        if (g.status === 'WON') s.won += n;
        if (g.status === 'ACTIVE') s.openRevenue += Number(g._sum.expectedRevenue ?? 0);
      }
      const m = g._max.updatedAt;
      if (m && (!s.last || m > s.last)) s.last = m;
      stats.set(g.contactId, s);
    }
    return stats;
  }

  async findCustomers(
    tenantId: string,
    companyId: string,
    opts: { search?: string; page: number; limit: number; sortBy: 'name' | 'opportunitiesCount' | 'expectedRevenue'; sortOrder: 'asc' | 'desc' },
  ): Promise<PaginatedCrmCustomersResponse> {
    const { search, page, limit, sortBy, sortOrder } = opts;
    const where: Prisma.ContactWhereInput = {
      tenantId,
      companyId,
      crmRecords: { some: { tenantId, companyId } },
    };
    const q = search?.trim();
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { mobile: { contains: q, mode: 'insensitive' } },
      ];
    }
    const select = {
      id: true,
      name: true,
      type: true,
      email: true,
      phone: true,
      mobile: true,
      isActive: true,
      addresses: { select: { city: true }, orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }], take: 1 },
    };

    let contacts: Array<Prisma.ContactGetPayload<{ select: typeof select }>>;
    let stats: Map<string, CustomerStats>;
    const total = await this.prisma.contact.count({ where });

    if (sortBy === 'name') {
      contacts = await this.prisma.contact.findMany({
        where,
        select,
        orderBy: [{ name: sortOrder }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      });
      stats = await this.customerStats(tenantId, companyId, contacts.map((c) => c.id));
    } else {
      // Sorting by an aggregate needs the aggregates of every matching contact (still one grouped query)
      const all = (await this.prisma.contact.findMany({ where, select: { id: true, name: true } })).sort((a, b) => a.name.localeCompare(b.name));
      stats = await this.customerStats(tenantId, companyId, all.map((c) => c.id));
      const dir = sortOrder === 'asc' ? 1 : -1;
      const metric = (id: string) => (sortBy === 'opportunitiesCount' ? stats.get(id)?.opportunities ?? 0 : stats.get(id)?.openRevenue ?? 0);
      const pageIds = all
        .map((c, i) => ({ id: c.id, i }))
        .sort((a, b) => (metric(a.id) - metric(b.id)) * dir || a.i - b.i)
        .slice((page - 1) * limit, page * limit)
        .map((c) => c.id);
      const rows = await this.prisma.contact.findMany({ where: { id: { in: pageIds } }, select });
      const byId = new Map(rows.map((r) => [r.id, r]));
      contacts = pageIds.map((id) => byId.get(id)!).filter(Boolean);
    }

    const data: CrmCustomerItemDto[] = contacts.map((c) => {
      const s = stats.get(c.id);
      return {
        id: c.id,
        name: c.name,
        type: c.type,
        email: c.email,
        phone: c.phone ?? c.mobile ?? null,
        city: c.addresses[0]?.city ?? null,
        leadsCount: s?.leads ?? 0,
        opportunitiesCount: s?.opportunities ?? 0,
        wonCount: s?.won ?? 0,
        openExpectedRevenue: s?.openRevenue ?? 0,
        lastRecordAt: s?.last ? s.last.toISOString() : null,
        isActive: c.isActive,
      };
    });
    return { data, meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  // -------------------------------------------------------------
  // CRM STAGES
  // -------------------------------------------------------------

  async findStages(tenantId: string, companyId: string) {
    return this.prisma.crmStage.findMany({
      where: { tenantId, companyId, isActive: true },
      orderBy: { sequence: 'asc' },
    });
  }

  async findAllStages(tenantId: string, companyId: string) {
    return this.prisma.crmStage.findMany({
      where: { tenantId, companyId },
      orderBy: { sequence: 'asc' },
    });
  }

  async findStageById(tenantId: string, companyId: string, id: string) {
    return this.prisma.crmStage.findFirst({
      where: { id, tenantId, companyId },
    });
  }

  /** The default stage; without one, the first open stage of the pipeline, so a record never ends up without a stage */
  async findDefaultStage(tenantId: string, companyId: string) {
    return (
      (await this.prisma.crmStage.findFirst({ where: { tenantId, companyId, isDefault: true, isActive: true } })) ??
      (await this.prisma.crmStage.findFirst({ where: { tenantId, companyId, isActive: true, isWonStage: false }, orderBy: { sequence: 'asc' } }))
    );
  }

  async findStageByName(companyId: string, name: string, excludeId?: string) {
    return this.prisma.crmStage.findFirst({
      where: {
        companyId,
        name,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
  }

  async createStage(data: Prisma.CrmStageCreateInput) {
    return this.prisma.crmStage.create({ data });
  }

  async updateStage(id: string, data: Prisma.CrmStageUpdateInput) {
    return this.prisma.crmStage.update({ where: { id }, data });
  }

  async deleteStage(id: string) {
    return this.prisma.crmStage.delete({ where: { id } });
  }

  /** Every record that sits in the stage, whatever its type or status: deleting the stage would strip it from them */
  async countStageOpportunities(companyId: string, stageId: string) {
    return this.prisma.crmRecord.count({ where: { companyId, stageId } });
  }

  // -------------------------------------------------------------
  // CRM RECORDS (Leads & Opportunities)
  // -------------------------------------------------------------

  async countRecords(where: Prisma.CrmRecordWhereInput): Promise<number> {
    return this.prisma.crmRecord.count({ where });
  }

  async findRecords(options: FindCrmRecordsOptions) {
    return this.prisma.crmRecord.findMany({
      where: options.where,
      skip: options.skip,
      take: options.take,
      orderBy: options.orderBy,
      include: {
        stage: {
          select: { id: true, name: true, sequence: true },
        },
        owner: {
          select: { id: true, fullName: true, email: true },
        },
        contact: {
          select: { id: true, name: true, email: true, phone: true, type: true },
        },
        team: {
          select: { id: true, name: true },
        },
        lostReasonRef: {
          select: { id: true, name: true },
        },
        utmCampaign: {
          select: { id: true, name: true },
        },
        utmMedium: {
          select: { id: true, name: true },
        },
        utmSource: {
          select: { id: true, name: true },
        },
        tags: {
          select: {
            tag: { select: { id: true, name: true, colorHex: true } },
          },
        },
        _count: {
          select: {
            activities: {
              where: { status: 'PENDING' },
            },
          },
        },
      },
    });
  }

  async findRecordById(tenantId: string, companyId: string, id: string) {
    return this.prisma.crmRecord.findFirst({
      where: { id, tenantId, companyId },
      include: {
        stage: {
          select: { id: true, name: true, sequence: true },
        },
        owner: {
          select: { id: true, fullName: true, email: true },
        },
        contact: {
          select: { id: true, name: true, email: true, phone: true, type: true },
        },
        team: {
          select: { id: true, name: true },
        },
        lostReasonRef: {
          select: { id: true, name: true },
        },
        utmCampaign: {
          select: { id: true, name: true },
        },
        utmMedium: {
          select: { id: true, name: true },
        },
        utmSource: {
          select: { id: true, name: true },
        },
        tags: {
          select: {
            tag: { select: { id: true, name: true, colorHex: true } },
          },
        },
        activities: {
          orderBy: { dueAt: 'asc' },
          include: {
            assignee: {
              select: { id: true, fullName: true, email: true },
            },
          },
        },
      },
    });
  }

  async createRecord(data: Prisma.CrmRecordCreateInput) {
    return this.prisma.crmRecord.create({
      data,
      include: {
        stage: { select: { id: true, name: true } },
        owner: { select: { id: true, fullName: true, email: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        team: { select: { id: true, name: true } },
        lostReasonRef: { select: { id: true, name: true } },
        tags: {
          select: {
            tag: { select: { id: true, name: true, colorHex: true } },
          },
        },
      },
    });
  }

  async updateRecord(id: string, data: Prisma.CrmRecordUpdateInput) {
    return this.prisma.crmRecord.update({
      where: { id },
      data,
      include: {
        stage: { select: { id: true, name: true } },
        owner: { select: { id: true, fullName: true, email: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        team: { select: { id: true, name: true } },
        lostReasonRef: { select: { id: true, name: true } },
        tags: {
          select: {
            tag: { select: { id: true, name: true, colorHex: true } },
          },
        },
      },
    });
  }

  // -------------------------------------------------------------
  // CRM ACTIVITIES
  // -------------------------------------------------------------

  async countActivities(where: Prisma.CrmActivityWhereInput): Promise<number> {
    return this.prisma.crmActivity.count({ where });
  }

  async findActivities(options: FindCrmActivitiesOptions) {
    return this.prisma.crmActivity.findMany({
      where: options.where,
      skip: options.skip,
      take: options.take,
      orderBy: options.orderBy,
      include: {
        crmRecord: {
          select: { id: true, title: true, recordType: true },
        },
        assignee: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
  }

  async findActivityById(tenantId: string, companyId: string, id: string) {
    return this.prisma.crmActivity.findFirst({
      where: { id, tenantId, companyId },
      include: {
        crmRecord: {
          select: { id: true, title: true, recordType: true },
        },
        assignee: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
  }

  async createActivity(data: Prisma.CrmActivityCreateInput) {
    return this.prisma.crmActivity.create({
      data,
      include: {
        crmRecord: { select: { id: true, title: true, recordType: true } },
        assignee: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  async updateActivity(id: string, data: Prisma.CrmActivityUpdateInput) {
    return this.prisma.crmActivity.update({
      where: { id },
      data,
      include: {
        crmRecord: { select: { id: true, title: true, recordType: true } },
        assignee: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  // -------------------------------------------------------------
  // PIPELINE KANBAN BOARD
  // -------------------------------------------------------------

  async getPipelineBoard(
    tenantId: string,
    companyId: string,
    options?: { perStageLimit?: number; teamId?: string; ownerId?: string },
  ) {
    const perStageLimit = options?.perStageLimit || 20;
    const stages = await this.prisma.crmStage.findMany({
      where: { tenantId, companyId, isActive: true },
      orderBy: { sequence: 'asc' },
    });

    const columns = [];
    let totalPipelineRevenue = new Prisma.Decimal(0);
    let totalActiveOpportunities = 0;

    const extraWhere: Prisma.CrmRecordWhereInput = {};
    if (options?.teamId) extraWhere.teamId = options.teamId;
    if (options?.ownerId) extraWhere.ownerId = options.ownerId;

    for (const stage of stages) {
      const stageWhere: Prisma.CrmRecordWhereInput = {
        tenantId,
        companyId,
        recordType: 'OPPORTUNITY',
        status: 'ACTIVE',
        stageId: stage.id,
        ...extraWhere,
      };

      const [opportunities, count, revenueAggregate] = await Promise.all([
        this.prisma.crmRecord.findMany({
          where: stageWhere,
          take: perStageLimit,
          orderBy: [{ priorityStars: 'desc' }, { priority: 'desc' }, { createdAt: 'desc' }],
          include: {
            stage: { select: { id: true, name: true, sequence: true } },
            owner: { select: { id: true, fullName: true, email: true } },
            contact: { select: { id: true, name: true } },
            team: { select: { id: true, name: true } },
            lostReasonRef: { select: { id: true, name: true } },
            tags: {
              select: {
                tag: { select: { id: true, name: true, colorHex: true } },
              },
            },
          },
        }),
        this.prisma.crmRecord.count({
          where: stageWhere,
        }),
        this.prisma.crmRecord.aggregate({
          where: stageWhere,
          _sum: { expectedRevenue: true },
        }),
      ]);

      const stageRevenue = revenueAggregate._sum.expectedRevenue || new Prisma.Decimal(0);
      totalPipelineRevenue = totalPipelineRevenue.add(stageRevenue);
      totalActiveOpportunities += count;

      columns.push({
        stage: {
          id: stage.id,
          companyId: stage.companyId,
          name: stage.name,
          sequence: stage.sequence,
          isActive: stage.isActive,
          isDefault: stage.isDefault,
          isWonStage: stage.isWonStage,
          isFolded: stage.isFolded,
          requirements: stage.requirements,
          opportunityCount: count,
          totalExpectedRevenue: stageRevenue.toFixed(2),
          createdAt: stage.createdAt.toISOString(),
          updatedAt: stage.updatedAt.toISOString(),
        },
        opportunities: opportunities.map((opp) => ({
          id: opp.id,
          companyId: opp.companyId,
          recordType: opp.recordType,
          title: opp.title,
          contactId: opp.contactId,
          contactName: opp.contactName || opp.contact?.name || null,
          contactTitle: opp.contactTitle || null,
          email: opp.email,
          phone: opp.phone,
          website: opp.website || null,
          street: opp.street || null,
          street2: opp.street2 || null,
          city: opp.city || null,
          province: opp.province || null,
          postalCode: opp.postalCode || null,
          source: opp.source,
          stageId: opp.stageId,
          stageName: opp.stage?.name || stage.name,
          ownerId: opp.ownerId,
          ownerName: opp.owner?.fullName || null,
          teamId: opp.teamId || null,
          teamName: opp.team?.name || null,
          expectedRevenue: opp.expectedRevenue.toFixed(2),
          currencyCode: opp.currencyCode,
          probability: opp.probability,
          expectedClosingDate: opp.expectedClosingDate ? opp.expectedClosingDate.toISOString() : null,
          priority: opp.priority,
          priorityStars: opp.priorityStars ?? 0,
          status: opp.status,
          lostReason: opp.lostReason,
          lostReasonId: opp.lostReasonId || null,
          lostReasonName: opp.lostReasonRef?.name || null,
          lostReasonDetail: opp.lostReasonDetail || null,
          convertedAt: opp.convertedAt ? opp.convertedAt.toISOString() : null,
          dateClosed: opp.dateClosed ? opp.dateClosed.toISOString() : null,
          dateStageChange: opp.dateStageChange ? opp.dateStageChange.toISOString() : null,
          tags: (opp.tags || []).map((t: any) => t.tag),
          version: opp.version,
          createdAt: opp.createdAt.toISOString(),
          updatedAt: opp.updatedAt.toISOString(),
        })),
        totalRevenue: stageRevenue.toFixed(2),
        opportunityCount: count,
        hasMore: count > perStageLimit,
      });
    }

    return {
      stages: columns,
      totalPipelineRevenue: totalPipelineRevenue.toFixed(2),
      totalActiveOpportunities,
    };
  }

  async findDuplicates(
    tenantId: string,
    companyId: string,
    criteria: { email?: string; phone?: string; name?: string; excludeRecordId?: string },
  ) {
    const conditions: Prisma.CrmRecordWhereInput[] = [];

    if (criteria.email && criteria.email.trim()) {
      conditions.push({ email: { equals: criteria.email.trim(), mode: 'insensitive' } });
    }

    if (criteria.phone && criteria.phone.trim()) {
      conditions.push({ phone: { contains: criteria.phone.trim() } });
    }

    if (criteria.name && criteria.name.trim().length >= 3) {
      const term = criteria.name.trim();
      conditions.push({ title: { contains: term, mode: 'insensitive' } });
      conditions.push({ contactName: { contains: term, mode: 'insensitive' } });
    }

    if (conditions.length === 0) {
      return [];
    }

    return this.prisma.crmRecord.findMany({
      where: {
        tenantId,
        companyId,
        status: { not: 'ARCHIVED' },
        ...(criteria.excludeRecordId ? { NOT: { id: criteria.excludeRecordId } } : {}),
        OR: conditions,
      },
      take: 10,
      select: {
        id: true,
        title: true,
        contactName: true,
        email: true,
        phone: true,
        recordType: true,
        status: true,
        expectedRevenue: true,
        createdAt: true,
      },
    });
  }

  // -------------------------------------------------------------
  // CRM DASHBOARD REPORTING
  // -------------------------------------------------------------

  async getDashboardMetrics(tenantId: string, companyId: string) {
    const now = new Date();

    const [
      activeLeadsCount,
      activeOpportunitiesCount,
      wonOpportunitiesCount,
      lostOpportunitiesCount,
      revenueAggregate,
      activeOpportunities,
      overdueActivitiesCount,
      stages,
      recentOpportunities,
      upcomingActivities,
    ] = await Promise.all([
      this.prisma.crmRecord.count({
        where: { tenantId, companyId, recordType: 'LEAD', status: 'ACTIVE' },
      }),
      this.prisma.crmRecord.count({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'ACTIVE' },
      }),
      this.prisma.crmRecord.count({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'WON' },
      }),
      this.prisma.crmRecord.count({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'LOST' },
      }),
      this.prisma.crmRecord.aggregate({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'ACTIVE' },
        _sum: { expectedRevenue: true },
      }),
      this.prisma.crmRecord.findMany({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'ACTIVE' },
        select: { expectedRevenue: true, probability: true },
      }),
      this.prisma.crmActivity.count({
        where: {
          tenantId,
          companyId,
          status: 'PENDING',
          dueAt: { lt: now },
        },
      }),
      this.prisma.crmStage.findMany({
        where: { tenantId, companyId, isActive: true },
        orderBy: { sequence: 'asc' },
      }),
      this.prisma.crmRecord.findMany({
        where: { tenantId, companyId, recordType: 'OPPORTUNITY' },
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          stage: { select: { id: true, name: true } },
          owner: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.crmActivity.findMany({
        where: { tenantId, companyId, status: 'PENDING' },
        take: 5,
        orderBy: { dueAt: 'asc' },
        include: {
          crmRecord: { select: { id: true, title: true, recordType: true } },
          assignee: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    const totalRevenue = revenueAggregate._sum.expectedRevenue || new Prisma.Decimal(0);

    // Calculate weighted pipeline: sum of (revenue * probability / 100)
    let weightedRevenue = new Prisma.Decimal(0);
    for (const opp of activeOpportunities) {
      const probRatio = new Prisma.Decimal(opp.probability).dividedBy(100);
      weightedRevenue = weightedRevenue.add(opp.expectedRevenue.mul(probRatio));
    }

    // Conversion rate: Won / (Won + Lost) or 0
    const finishedOppCount = wonOpportunitiesCount + lostOpportunitiesCount;
    const conversionRate = finishedOppCount > 0 ? (wonOpportunitiesCount / finishedOppCount) * 100 : 0;

    // Opportunities by stage
    const opportunitiesByStage = [];
    for (const stage of stages) {
      const [count, sumAgg] = await Promise.all([
        this.prisma.crmRecord.count({
          where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'ACTIVE', stageId: stage.id },
        }),
        this.prisma.crmRecord.aggregate({
          where: { tenantId, companyId, recordType: 'OPPORTUNITY', status: 'ACTIVE', stageId: stage.id },
          _sum: { expectedRevenue: true },
        }),
      ]);
      opportunitiesByStage.push({
        stageId: stage.id,
        stageName: stage.name,
        count,
        totalRevenue: (sumAgg._sum.expectedRevenue || new Prisma.Decimal(0)).toFixed(2),
      });
    }

    return {
      totalActiveLeads: activeLeadsCount,
      totalActiveOpportunities: activeOpportunitiesCount,
      wonOpportunitiesCount,
      lostOpportunitiesCount,
      totalExpectedPipelineRevenue: totalRevenue.toFixed(2),
      weightedPipelineRevenue: weightedRevenue.toFixed(2),
      overdueActivitiesCount,
      conversionRate: Math.round(conversionRate * 10) / 10,
      opportunitiesByStage,
      recentOpportunities: recentOpportunities.map((opp) => ({
        id: opp.id,
        companyId: opp.companyId,
        recordType: opp.recordType,
        title: opp.title,
        contactId: opp.contactId,
        contactName: opp.contactName,
        email: opp.email,
        phone: opp.phone,
        source: opp.source,
        stageId: opp.stageId,
        stageName: opp.stage?.name || null,
        ownerId: opp.ownerId,
        ownerName: opp.owner?.fullName || null,
        expectedRevenue: opp.expectedRevenue.toFixed(2),
        currencyCode: opp.currencyCode,
        probability: opp.probability,
        expectedClosingDate: opp.expectedClosingDate ? opp.expectedClosingDate.toISOString() : null,
        priority: opp.priority,
        status: opp.status,
        lostReason: opp.lostReason,
        convertedAt: opp.convertedAt ? opp.convertedAt.toISOString() : null,
        version: opp.version,
        createdAt: opp.createdAt.toISOString(),
        updatedAt: opp.updatedAt.toISOString(),
      })),
      upcomingActivities: upcomingActivities.map((act) => ({
        id: act.id,
        companyId: act.companyId,
        crmRecordId: act.crmRecordId,
        crmRecordTitle: act.crmRecord.title,
        crmRecordType: act.crmRecord.recordType,
        type: act.type,
        title: act.title,
        description: act.description,
        assignedToId: act.assignedToId,
        assignedToName: act.assignee?.fullName || null,
        dueAt: act.dueAt.toISOString(),
        completedAt: act.completedAt ? act.completedAt.toISOString() : null,
        status: act.status,
        createdById: act.createdById,
        createdAt: act.createdAt.toISOString(),
        updatedAt: act.updatedAt.toISOString(),
        isOverdue: act.dueAt < now,
      })),
    };
  }
}
