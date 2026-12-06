import { resolveOrderBy } from '../../common/sorting';
import { CRM_SORT } from './crm-sort';
import { assertOwned } from '../../core/commercial/ownership';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Prisma, CrmPriority } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { CrmRepository } from './crm.repository';
import { ContactsService } from '../contacts/contacts.service';
import {
  CreateLeadDto,
  UpdateLeadDto,
  ConvertLeadDto,
  CreateOpportunityDto,
  UpdateOpportunityDto,
  ChangeOpportunityStageDto,
  OpportunityLostDto,
  QueryCrmRecordDto,
  QueryCrmCustomersDto,
  CreateActivityDto,
  UpdateActivityDto,
  QueryActivityDto,
  CreateStageDto,
  UpdateStageDto,
} from './dto/crm.dto';
import {
  CrmRecordListItemDto,
  CrmRecordDetailDto,
  PaginatedCrmRecordsResponse,
  PaginatedCrmActivitiesResponse,
  CrmActivityDto,
  CrmStageDto,
  AutoAssignLeadsResultDto,
  CrmForecastReportDto,
} from '@nusa-erp/core-manifest';

function normalizePriority(
  priority?: CrmPriority,
  priorityStars?: number,
): { priority: CrmPriority; priorityStars: number } {
  if (priorityStars !== undefined && priorityStars !== null) {
    const stars = Math.min(3, Math.max(0, priorityStars));
    const starToPriority: Record<number, CrmPriority> = {
      0: 'LOW',
      1: 'MEDIUM',
      2: 'HIGH',
      3: 'URGENT',
    };
    return { priority: priority || starToPriority[stars] || 'MEDIUM', priorityStars: stars };
  }
  if (priority) {
    const priorityToStar: Record<CrmPriority, number> = {
      LOW: 0,
      MEDIUM: 1,
      HIGH: 2,
      URGENT: 3,
    };
    return { priority, priorityStars: priorityToStar[priority] ?? 1 };
  }
  return { priority: 'MEDIUM', priorityStars: 1 };
}

@Injectable()
export class CrmService {
  private readonly logger = new Logger(CrmService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crmRepo: CrmRepository,
    private readonly contactsService: ContactsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Verify that the CRM module is installed and active for the tenant
   */
  async assertModuleActive(tenantId: string): Promise<void> {
    const installation = await this.prisma.moduleInstallation.findUnique({
      where: {
        tenantId_moduleId: {
          tenantId,
          moduleId: 'crm',
        },
      },
    });

    if (!installation || installation.status !== 'INSTALLED') {
      throw new ForbiddenException(
        'The CRM module is not installed or is disabled for this company',
      );
    }
  }

  /**
   * Verify user membership in company
   */
  private async validateUserInCompany(
    tenantId: string,
    companyId: string,
    userId: string,
  ): Promise<void> {
    const membership = await this.prisma.membership.findFirst({
      where: { tenantId, companyId, userId, isActive: true },
    });
    if (!membership) {
      throw new BadRequestException(
        'The selected user is not an active member of this company',
      );
    }
  }

  // -------------------------------------------------------------
  // 1. LEADS MANAGEMENT
  // -------------------------------------------------------------

  async createLead(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateLeadDto,
  ) {
    await this.assertModuleActive(tenantId);

    if (dto.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    if (dto.teamId) {
      const team = await this.prisma.salesTeam.findFirst({
        where: { id: dto.teamId, tenantId, companyId, isActive: true },
      });
      if (!team) {
        throw new BadRequestException('The selected sales team is invalid or inactive');
      }
    }

    const { priority, priorityStars } = normalizePriority(dto.priority, dto.priorityStars);

    await assertOwned(this.prisma, { tenantId, companyId }, { utmCampaign: [dto.utmCampaignId], utmMedium: [dto.utmMediumId], utmSource: [dto.utmSourceId], tag: dto.tagIds });

    const lead = await this.crmRepo.createRecord({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      recordType: 'LEAD',
      title: dto.title,
      contactName: dto.contactName || null,
      contactTitle: dto.contactTitle || null,
      email: dto.email || null,
      phone: dto.phone || null,
      website: dto.website || null,
      street: dto.street || null,
      street2: dto.street2 || null,
      city: dto.city || null,
      province: dto.province || null,
      postalCode: dto.postalCode || null,
      description: dto.description || null,
      source: dto.source || null,
      expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : new Prisma.Decimal(0),
      probability: dto.probability != null ? dto.probability : 0,
      priority,
      priorityStars,
      status: 'ACTIVE',
      createdById: userId,
      ...(dto.ownerId ? { owner: { connect: { id: dto.ownerId } } } : {}),
      ...(dto.teamId ? { team: { connect: { id: dto.teamId } } } : {}),
      ...(dto.utmCampaignId ? { utmCampaign: { connect: { id: dto.utmCampaignId } } } : {}),
      ...(dto.utmMediumId ? { utmMedium: { connect: { id: dto.utmMediumId } } } : {}),
      ...(dto.utmSourceId ? { utmSource: { connect: { id: dto.utmSourceId } } } : {}),
      ...(dto.tagIds?.length
        ? {
            tags: {
              create: dto.tagIds.map((tagId) => ({ tagId })),
            },
          }
        : {}),
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_LEAD_CREATED',
      entity: 'CrmRecord',
      entityId: lead.id,
      payload: { title: lead.title, source: lead.source, priority: lead.priority },
    });

    return this.findLeadById(tenantId, companyId, lead.id);
  }

  async findCustomers(tenantId: string, companyId: string, query: QueryCrmCustomersDto) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.findCustomers(tenantId, companyId, {
      search: query.search,
      page: query.page ?? 1,
      limit: Math.min(100, query.limit ?? 20),
      sortBy: query.sortBy ?? 'name',
      sortOrder: query.sortOrder ?? 'asc',
    });
  }

  async findLeads(
    tenantId: string,
    companyId: string,
    query: QueryCrmRecordDto,
  ): Promise<PaginatedCrmRecordsResponse> {
    await this.assertModuleActive(tenantId);

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CrmRecordWhereInput = {
      tenantId,
      companyId,
      recordType: 'LEAD',
    };

    if (query.status) {
      where.status = query.status;
    } else {
      where.status = { not: 'ARCHIVED' };
    }

    if (query.priority) where.priority = query.priority;
    if (query.priorityStars !== undefined) where.priorityStars = query.priorityStars;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.teamId) where.teamId = query.teamId;
    if (query.source) where.source = query.source;
    if (query.tagId) {
      where.tags = { some: { tagId: query.tagId } };
    }

    if (query.search && query.search.trim()) {
      const q = query.search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { contactName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, records] = await Promise.all([
      this.crmRepo.countRecords(where),
      this.crmRepo.findRecords({
        where,
        skip,
        take: limit,
        orderBy: resolveOrderBy(query.sortBy, query.sortOrder, CRM_SORT, 'createdAt'),
      }),
    ]);

    const data: CrmRecordListItemDto[] = records.map((r: any) => ({
      id: r.id,
      companyId: r.companyId,
      recordType: r.recordType,
      title: r.title,
      contactId: r.contactId,
      contactName: r.contactName || r.contact?.name || null,
      contactTitle: r.contactTitle || null,
      email: r.email,
      phone: r.phone,
      website: r.website || null,
      street: r.street || null,
      street2: r.street2 || null,
      city: r.city || null,
      province: r.province || null,
      postalCode: r.postalCode || null,
      source: r.source,
      stageId: r.stageId,
      stageName: r.stage?.name || null,
      ownerId: r.ownerId,
      ownerName: r.owner?.fullName || null,
      teamId: r.teamId || null,
      teamName: r.team?.name || null,
      expectedRevenue: r.expectedRevenue.toFixed(2),
      currencyCode: r.currencyCode,
      probability: r.probability,
      expectedClosingDate: r.expectedClosingDate ? r.expectedClosingDate.toISOString() : null,
      priority: r.priority,
      priorityStars: r.priorityStars ?? 0,
      status: r.status,
      lostReason: r.lostReason,
      lostReasonId: r.lostReasonId || null,
      lostReasonName: r.lostReasonRef?.name || null,
      lostReasonDetail: r.lostReasonDetail || null,
      convertedAt: r.convertedAt ? r.convertedAt.toISOString() : null,
      dateClosed: r.dateClosed ? r.dateClosed.toISOString() : null,
      dateStageChange: r.dateStageChange ? r.dateStageChange.toISOString() : null,
      utmCampaignId: r.utmCampaignId || null,
      utmCampaignName: r.utmCampaign?.name || null,
      utmMediumId: r.utmMediumId || null,
      utmMediumName: r.utmMedium?.name || null,
      utmSourceId: r.utmSourceId || null,
      utmSourceName: r.utmSource?.name || null,
      tags: (r.tags || []).map((t: any) => t.tag),
      version: r.version,
      pendingActivitiesCount: r._count?.activities || 0,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findLeadById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<CrmRecordDetailDto> {
    await this.assertModuleActive(tenantId);

    const record = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!record || record.recordType !== 'LEAD') {
      throw new NotFoundException(`Lead "${id}" not found`);
    }

    return this.mapToDetailDto(record);
  }

  async updateLead(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateLeadDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'LEAD') {
      throw new NotFoundException(`Lead "${id}" not found`);
    }

    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new BadRequestException(
        'This lead was updated by another user. Reload the page and try again',
      );
    }

    if (dto.ownerId && dto.ownerId !== existing.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    if (dto.teamId && dto.teamId !== existing.teamId) {
      const team = await this.prisma.salesTeam.findFirst({
        where: { id: dto.teamId, tenantId, companyId, isActive: true },
      });
      if (!team) {
        throw new BadRequestException('The selected sales team is invalid or inactive');
      }
    }

    await assertOwned(this.prisma, { tenantId, companyId }, { utmCampaign: [dto.utmCampaignId], utmMedium: [dto.utmMediumId], utmSource: [dto.utmSourceId], tag: dto.tagIds });

    const updateData: Prisma.CrmRecordUpdateInput = {
      updatedById: userId,
      version: { increment: 1 },
    };

    if (dto.title !== undefined) updateData.title = dto.title;
    if (dto.contactName !== undefined) updateData.contactName = dto.contactName || null;
    if (dto.contactTitle !== undefined) updateData.contactTitle = dto.contactTitle || null;
    if (dto.email !== undefined) updateData.email = dto.email || null;
    if (dto.phone !== undefined) updateData.phone = dto.phone || null;
    if (dto.website !== undefined) updateData.website = dto.website || null;
    if (dto.street !== undefined) updateData.street = dto.street || null;
    if (dto.street2 !== undefined) updateData.street2 = dto.street2 || null;
    if (dto.city !== undefined) updateData.city = dto.city || null;
    if (dto.province !== undefined) updateData.province = dto.province || null;
    if (dto.postalCode !== undefined) updateData.postalCode = dto.postalCode || null;
    if (dto.description !== undefined) updateData.description = dto.description || null;
    if (dto.source !== undefined) updateData.source = dto.source || null;
    if (dto.expectedRevenue !== undefined) {
      updateData.expectedRevenue = new Prisma.Decimal(dto.expectedRevenue);
    }
    if (dto.probability !== undefined) updateData.probability = dto.probability;
    if (dto.priority !== undefined || dto.priorityStars !== undefined) {
      const { priority, priorityStars } = normalizePriority(
        dto.priority || (existing.priority as CrmPriority),
        dto.priorityStars ?? existing.priorityStars,
      );
      updateData.priority = priority;
      updateData.priorityStars = priorityStars;
    }
    this.assertNoDirectStatusChange(dto.status, existing.status);
    if (dto.ownerId !== undefined) {
      updateData.owner = dto.ownerId ? { connect: { id: dto.ownerId } } : { disconnect: true };
    }
    if (dto.teamId !== undefined) {
      updateData.team = dto.teamId ? { connect: { id: dto.teamId } } : { disconnect: true };
    }
    if (dto.utmCampaignId !== undefined) {
      updateData.utmCampaign = dto.utmCampaignId ? { connect: { id: dto.utmCampaignId } } : { disconnect: true };
    }
    if (dto.utmMediumId !== undefined) {
      updateData.utmMedium = dto.utmMediumId ? { connect: { id: dto.utmMediumId } } : { disconnect: true };
    }
    if (dto.utmSourceId !== undefined) {
      updateData.utmSource = dto.utmSourceId ? { connect: { id: dto.utmSourceId } } : { disconnect: true };
    }

    // The tags and the record change together: a failure in between must not leave the record without its tags
    await this.prisma.$transaction(async (tx) => {
      if (dto.tagIds !== undefined) {
        await tx.crmRecordTag.deleteMany({ where: { crmRecordId: id } });
        if (dto.tagIds.length > 0) {
          await tx.crmRecordTag.createMany({
            data: Array.from(new Set(dto.tagIds)).map((tagId) => ({ crmRecordId: id, tagId })),
          });
        }
      }
      await tx.crmRecord.update({ where: { id }, data: updateData });
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_LEAD_UPDATED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: dto.title, priority: dto.priority, status: dto.status },
    });

    return this.findLeadById(tenantId, companyId, id);
  }

  async archiveLead(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'LEAD') {
      throw new NotFoundException(`Lead "${id}" not found`);
    }

    await this.crmRepo.updateRecord(id, {
      status: 'ARCHIVED',
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_LEAD_ARCHIVED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title },
    });

    return { success: true, message: 'Lead archived' };
  }

  // -------------------------------------------------------------
  // 2. LEAD CONVERSION WORKFLOW
  // -------------------------------------------------------------

  async convertLead(
    tenantId: string,
    companyId: string,
    userId: string,
    leadId: string,
    dto: ConvertLeadDto,
  ) {
    await this.assertModuleActive(tenantId);

    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch & lock lead within company
      const lead = await tx.crmRecord.findFirst({
        where: { id: leadId, tenantId, companyId },
      });

      if (!lead || lead.recordType !== 'LEAD') {
        throw new NotFoundException(`Lead "${leadId}" not found`);
      }

      if (lead.convertedAt || lead.status === 'ARCHIVED') {
        throw new BadRequestException(
          'This lead has already been converted or archived',
        );
      }
      if (lead.status !== 'ACTIVE') {
        throw new BadRequestException('A lost lead cannot be converted: reopen it first');
      }

      let contactId = dto.contactId || lead.contactId;

      // 2. Handle Master Contact creation/linking
      if (dto.createNewContact) {
        // Odoo links the lead to the customer that already has its email instead of creating a second one
        const sameEmail = lead.email
          ? await tx.contact.findFirst({
              where: { tenantId, companyId, isActive: true, email: { equals: lead.email.trim(), mode: 'insensitive' } },
              orderBy: { createdAt: 'asc' },
              select: { id: true },
            })
          : null;
        if (sameEmail) {
          contactId = sameEmail.id;
        } else {
          const contactName = (dto.newContactName || lead.contactName || lead.title).trim();
          const newContact = await tx.contact.create({
            data: {
              tenantId,
              companyId,
              name: contactName,
              email: lead.email,
              phone: lead.phone,
              type: 'PERSON',
              isCustomer: true,
              notes: `Created automatically when the CRM lead was converted: ${lead.title}`,
              createdById: userId,
            },
          });
          contactId = newContact.id;
        }
      } else if (contactId) {
        // Verify existing contact belongs to company
        const existingContact = await tx.contact.findFirst({
          where: { id: contactId, tenantId, companyId },
        });
        if (!existingContact) {
          throw new BadRequestException('The selected contact is not valid for the active company');
        }
      }

      // 3. Determine target pipeline stage
      let stageId = dto.stageId;
      let intoWonStage = false;
      if (stageId) {
        const stage = await tx.crmStage.findFirst({
          where: { id: stageId, tenantId, companyId, isActive: true },
        });
        if (!stage) {
          throw new BadRequestException('The selected stage is invalid or inactive');
        }
        intoWonStage = stage.isWonStage;
      } else {
        const defaultStage =
          (await tx.crmStage.findFirst({ where: { tenantId, companyId, isDefault: true, isActive: true } })) ??
          (await tx.crmStage.findFirst({ where: { tenantId, companyId, isActive: true, isWonStage: false }, orderBy: { sequence: 'asc' } }));
        stageId = defaultStage?.id || undefined;
      }

      // 4. Update Lead to OPPORTUNITY
      const convertedOpp = await tx.crmRecord.update({
        where: { id: leadId },
        data: {
          recordType: 'OPPORTUNITY',
          stageId,
          contactId,
          contactName: dto.newContactName || lead.contactName,
          convertedAt: new Date(),
          // Converting straight into a won stage wins the opportunity, as moving an opportunity there does
          status: intoWonStage ? 'WON' : 'ACTIVE',
          ...(intoWonStage ? { dateClosed: new Date() } : {}),
          expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : lead.expectedRevenue,
          probability: intoWonStage ? 100 : dto.probability != null ? dto.probability : (lead.probability > 0 ? lead.probability : 20),
          expectedClosingDate: dto.expectedClosingDate ? new Date(dto.expectedClosingDate) : lead.expectedClosingDate,
          updatedById: userId,
          version: { increment: 1 },
        },
        include: {
          stage: { select: { id: true, name: true, sequence: true } },
          owner: { select: { id: true, fullName: true, email: true } },
          contact: { select: { id: true, name: true, email: true, phone: true, type: true } },
          activities: {
            orderBy: { dueAt: 'asc' },
            include: { assignee: { select: { id: true, fullName: true, email: true } } },
          },
        },
      });

      // 5. Audit Log
      await this.audit.log({
        tenantId,
        companyId,
        userId,
        action: 'CRM_LEAD_CONVERTED',
        entity: 'CrmRecord',
        entityId: leadId,
        payload: {
          title: convertedOpp.title,
          stageId,
          contactId,
          expectedRevenue: convertedOpp.expectedRevenue.toString(),
        },
      });

      return this.mapToDetailDto(convertedOpp);
    });
  }

  // -------------------------------------------------------------
  // 3. OPPORTUNITIES MANAGEMENT
  // -------------------------------------------------------------

  async createOpportunity(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateOpportunityDto,
  ) {
    await this.assertModuleActive(tenantId);

    if (dto.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    if (dto.teamId) {
      const team = await this.prisma.salesTeam.findFirst({
        where: { id: dto.teamId, tenantId, companyId, isActive: true },
      });
      if (!team) {
        throw new BadRequestException('The selected sales team is invalid or inactive');
      }
    }

    if (dto.contactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: dto.contactId, tenantId, companyId },
      });
      if (!contact) {
        throw new BadRequestException('The selected contact is not valid for the active company');
      }
    }

    await assertOwned(this.prisma, { tenantId, companyId }, { utmCampaign: [dto.utmCampaignId], utmMedium: [dto.utmMediumId], utmSource: [dto.utmSourceId], tag: dto.tagIds });

    let stageId = dto.stageId;
    let targetStage: any = null;
    if (stageId) {
      targetStage = await this.crmRepo.findStageById(tenantId, companyId, stageId);
      if (!targetStage || !targetStage.isActive) {
        throw new BadRequestException('The selected stage is invalid or inactive');
      }
    } else {
      const defaultStage = await this.crmRepo.findDefaultStage(tenantId, companyId);
      stageId = defaultStage?.id || undefined;
      targetStage = defaultStage;
    }

    const { priority, priorityStars } = normalizePriority(dto.priority, dto.priorityStars);

    const isWon = targetStage?.isWonStage === true;
    const now = new Date();

    const opp = await this.crmRepo.createRecord({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      recordType: 'OPPORTUNITY',
      title: dto.title,
      contactName: dto.contactName || null,
      contactTitle: dto.contactTitle || null,
      email: dto.email || null,
      phone: dto.phone || null,
      website: dto.website || null,
      street: dto.street || null,
      street2: dto.street2 || null,
      city: dto.city || null,
      province: dto.province || null,
      postalCode: dto.postalCode || null,
      description: dto.description || null,
      source: dto.source || null,
      expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : new Prisma.Decimal(0),
      probability: isWon ? 100 : (dto.probability != null ? dto.probability : 20),
      expectedClosingDate: dto.expectedClosingDate ? new Date(dto.expectedClosingDate) : null,
      priority,
      priorityStars,
      status: isWon ? 'WON' : 'ACTIVE',
      dateClosed: isWon ? now : null,
      dateStageChange: now,
      createdById: userId,
      ...(stageId ? { stage: { connect: { id: stageId } } } : {}),
      ...(dto.contactId ? { contact: { connect: { id: dto.contactId } } } : {}),
      ...(dto.ownerId ? { owner: { connect: { id: dto.ownerId } } } : {}),
      ...(dto.teamId ? { team: { connect: { id: dto.teamId } } } : {}),
      ...(dto.utmCampaignId ? { utmCampaign: { connect: { id: dto.utmCampaignId } } } : {}),
      ...(dto.utmMediumId ? { utmMedium: { connect: { id: dto.utmMediumId } } } : {}),
      ...(dto.utmSourceId ? { utmSource: { connect: { id: dto.utmSourceId } } } : {}),
      ...(dto.tagIds?.length
        ? {
            tags: {
              create: dto.tagIds.map((tagId) => ({ tagId })),
            },
          }
        : {}),
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_CREATED',
      entity: 'CrmRecord',
      entityId: opp.id,
      payload: { title: opp.title, stageId, expectedRevenue: opp.expectedRevenue.toString() },
    });

    return this.findOpportunityById(tenantId, companyId, opp.id);
  }

  async findOpportunities(
    tenantId: string,
    companyId: string,
    query: QueryCrmRecordDto,
  ): Promise<PaginatedCrmRecordsResponse> {
    await this.assertModuleActive(tenantId);

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CrmRecordWhereInput = {
      tenantId,
      companyId,
      recordType: 'OPPORTUNITY',
    };

    if (query.status) {
      where.status = query.status;
    } else {
      where.status = { not: 'ARCHIVED' };
    }

    if (query.stageId) where.stageId = query.stageId;
    if (query.priority) where.priority = query.priority;
    if (query.priorityStars !== undefined) where.priorityStars = query.priorityStars;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.teamId) where.teamId = query.teamId;
    if (query.source) where.source = query.source;
    if (query.tagId) {
      where.tags = { some: { tagId: query.tagId } };
    }

    if (query.search && query.search.trim()) {
      const q = query.search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { contactName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, records] = await Promise.all([
      this.crmRepo.countRecords(where),
      this.crmRepo.findRecords({
        where,
        skip,
        take: limit,
        orderBy: resolveOrderBy(query.sortBy, query.sortOrder, CRM_SORT, 'createdAt'),
      }),
    ]);

    const data: CrmRecordListItemDto[] = records.map((r: any) => ({
      id: r.id,
      companyId: r.companyId,
      recordType: r.recordType,
      title: r.title,
      contactId: r.contactId,
      contactName: r.contactName || r.contact?.name || null,
      contactTitle: r.contactTitle || null,
      email: r.email,
      phone: r.phone,
      website: r.website || null,
      street: r.street || null,
      street2: r.street2 || null,
      city: r.city || null,
      province: r.province || null,
      postalCode: r.postalCode || null,
      source: r.source,
      stageId: r.stageId,
      stageName: r.stage?.name || null,
      ownerId: r.ownerId,
      ownerName: r.owner?.fullName || null,
      teamId: r.teamId || null,
      teamName: r.team?.name || null,
      expectedRevenue: r.expectedRevenue.toFixed(2),
      currencyCode: r.currencyCode,
      probability: r.probability,
      expectedClosingDate: r.expectedClosingDate ? r.expectedClosingDate.toISOString() : null,
      priority: r.priority,
      priorityStars: r.priorityStars ?? 0,
      status: r.status,
      lostReason: r.lostReason,
      lostReasonId: r.lostReasonId || null,
      lostReasonName: r.lostReasonRef?.name || null,
      lostReasonDetail: r.lostReasonDetail || null,
      convertedAt: r.convertedAt ? r.convertedAt.toISOString() : null,
      dateClosed: r.dateClosed ? r.dateClosed.toISOString() : null,
      dateStageChange: r.dateStageChange ? r.dateStageChange.toISOString() : null,
      utmCampaignId: r.utmCampaignId || null,
      utmCampaignName: r.utmCampaign?.name || null,
      utmMediumId: r.utmMediumId || null,
      utmMediumName: r.utmMedium?.name || null,
      utmSourceId: r.utmSourceId || null,
      utmSourceName: r.utmSource?.name || null,
      tags: (r.tags || []).map((t: any) => t.tag),
      version: r.version,
      pendingActivitiesCount: r._count?.activities || 0,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findOpportunityById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<CrmRecordDetailDto> {
    await this.assertModuleActive(tenantId);

    const record = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!record || record.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Opportunity "${id}" not found`);
    }

    return this.mapToDetailDto(record);
  }

  async updateOpportunity(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateOpportunityDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Opportunity "${id}" not found`);
    }

    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new BadRequestException(
        'This opportunity was updated by another user. Reload the page and try again',
      );
    }

    if (dto.ownerId && dto.ownerId !== existing.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    if (dto.teamId && dto.teamId !== existing.teamId) {
      const team = await this.prisma.salesTeam.findFirst({
        where: { id: dto.teamId, tenantId, companyId, isActive: true },
      });
      if (!team) {
        throw new BadRequestException('The selected sales team is invalid or inactive');
      }
    }

    await assertOwned(
      this.prisma,
      { tenantId, companyId },
      { contact: [dto.contactId], crmLostReason: [dto.lostReasonId], crmStage: [dto.stageId], utmCampaign: [dto.utmCampaignId], utmMedium: [dto.utmMediumId], utmSource: [dto.utmSourceId], tag: dto.tagIds },
    );

    if (dto.stageId === null) {
      throw new BadRequestException('An opportunity always has a stage');
    }
    let isAutoWon = false;
    if (dto.stageId && dto.stageId !== existing.stageId) {
      if (existing.status !== 'ACTIVE') {
        throw new BadRequestException(
          'A won, lost or archived opportunity cannot change stage. Reopen the opportunity first',
        );
      }
      const stage = await this.crmRepo.findStageById(tenantId, companyId, dto.stageId);
      if (!stage || !stage.isActive) {
        throw new BadRequestException('The stage is invalid or inactive');
      }
      if (stage.isWonStage) {
        isAutoWon = true;
      }
    }

    const updateData: Prisma.CrmRecordUpdateInput = {
      updatedById: userId,
      version: { increment: 1 },
    };

    if (dto.title !== undefined) updateData.title = dto.title;
    if (dto.contactId !== undefined) {
      updateData.contact = dto.contactId ? { connect: { id: dto.contactId } } : { disconnect: true };
    }
    if (dto.contactName !== undefined) updateData.contactName = dto.contactName || null;
    if (dto.contactTitle !== undefined) updateData.contactTitle = dto.contactTitle || null;
    if (dto.email !== undefined) updateData.email = dto.email || null;
    if (dto.phone !== undefined) updateData.phone = dto.phone || null;
    if (dto.website !== undefined) updateData.website = dto.website || null;
    if (dto.street !== undefined) updateData.street = dto.street || null;
    if (dto.street2 !== undefined) updateData.street2 = dto.street2 || null;
    if (dto.city !== undefined) updateData.city = dto.city || null;
    if (dto.province !== undefined) updateData.province = dto.province || null;
    if (dto.postalCode !== undefined) updateData.postalCode = dto.postalCode || null;
    if (dto.description !== undefined) updateData.description = dto.description || null;
    if (dto.source !== undefined) updateData.source = dto.source || null;
    if (dto.expectedRevenue !== undefined) {
      updateData.expectedRevenue = new Prisma.Decimal(dto.expectedRevenue);
    }
    if (dto.probability !== undefined) updateData.probability = dto.probability;
    if (dto.expectedClosingDate !== undefined) {
      updateData.expectedClosingDate = dto.expectedClosingDate ? new Date(dto.expectedClosingDate) : null;
    }
    if (dto.priority !== undefined || dto.priorityStars !== undefined) {
      const { priority, priorityStars } = normalizePriority(
        dto.priority || (existing.priority as CrmPriority),
        dto.priorityStars ?? existing.priorityStars,
      );
      updateData.priority = priority;
      updateData.priorityStars = priorityStars;
    }
    this.assertNoDirectStatusChange(dto.status, existing.status);
    if (dto.lostReason !== undefined) updateData.lostReason = dto.lostReason || null;
    if (dto.lostReasonId !== undefined) {
      updateData.lostReasonRef = dto.lostReasonId ? { connect: { id: dto.lostReasonId } } : { disconnect: true };
    }
    if (dto.lostReasonDetail !== undefined) updateData.lostReasonDetail = dto.lostReasonDetail || null;
    if (dto.stageId && dto.stageId !== existing.stageId) {
      updateData.stage = { connect: { id: dto.stageId } };
      updateData.dateStageChange = new Date();
      if (isAutoWon) {
        updateData.status = 'WON';
        updateData.probability = 100;
        updateData.dateClosed = new Date();
      }
    }
    if (dto.ownerId !== undefined) {
      updateData.owner = dto.ownerId ? { connect: { id: dto.ownerId } } : { disconnect: true };
    }
    if (dto.teamId !== undefined) {
      updateData.team = dto.teamId ? { connect: { id: dto.teamId } } : { disconnect: true };
    }
    if (dto.utmCampaignId !== undefined) {
      updateData.utmCampaign = dto.utmCampaignId ? { connect: { id: dto.utmCampaignId } } : { disconnect: true };
    }
    if (dto.utmMediumId !== undefined) {
      updateData.utmMedium = dto.utmMediumId ? { connect: { id: dto.utmMediumId } } : { disconnect: true };
    }
    if (dto.utmSourceId !== undefined) {
      updateData.utmSource = dto.utmSourceId ? { connect: { id: dto.utmSourceId } } : { disconnect: true };
    }

    // The tags and the record change together: a failure in between must not leave the record without its tags
    await this.prisma.$transaction(async (tx) => {
      if (dto.tagIds !== undefined) {
        await tx.crmRecordTag.deleteMany({ where: { crmRecordId: id } });
        if (dto.tagIds.length > 0) {
          await tx.crmRecordTag.createMany({
            data: Array.from(new Set(dto.tagIds)).map((tagId) => ({ crmRecordId: id, tagId })),
          });
        }
      }
      await tx.crmRecord.update({ where: { id }, data: updateData });
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_UPDATED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: dto.title, stageId: dto.stageId, status: dto.status },
    });

    return this.findOpportunityById(tenantId, companyId, id);
  }

  async changeOpportunityStage(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: ChangeOpportunityStageDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Opportunity "${id}" not found`);
    }

    if (existing.status === 'WON' || existing.status === 'LOST') {
      throw new BadRequestException(
        'A won or lost opportunity cannot change stage. Reopen the opportunity first',
      );
    }

    const stage = await this.crmRepo.findStageById(tenantId, companyId, dto.stageId);
    if (!stage || !stage.isActive) {
      throw new BadRequestException('The target stage is invalid or inactive');
    }

    const now = new Date();
    const isWonStage = stage.isWonStage === true;

    await this.crmRepo.updateRecord(id, {
      stage: { connect: { id: dto.stageId } },
      dateStageChange: now,
      ...(isWonStage
        ? {
            status: 'WON',
            probability: 100,
            dateClosed: now,
          }
        : {}),
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: isWonStage ? 'CRM_OPPORTUNITY_WON' : 'CRM_STAGE_CHANGED',
      entity: 'CrmRecord',
      entityId: id,
      payload: {
        fromStageId: existing.stageId,
        toStageId: dto.stageId,
        stageName: stage.name,
        autoWon: isWonStage,
      },
    });

    return this.findOpportunityById(tenantId, companyId, id);
  }

  /**
   * The status moves only through the actions that carry its side effects (won: probability and close date, lost: a reason,
   * reopen, archive). Writing it through an update used to leave a "won" opportunity at its old probability.
   */
  private assertNoDirectStatusChange(requested: string | undefined, current: string): void {
    if (requested !== undefined && requested !== current) {
      throw new BadRequestException('The status cannot be edited directly: use Mark won, Mark lost, Reopen or Archive');
    }
  }

  async markWon(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Opportunity "${id}" not found`);
    }

    if (existing.status !== 'ACTIVE') {
      throw new BadRequestException(
        existing.status === 'WON' ? 'This opportunity is already won' : `A ${existing.status.toLowerCase()} opportunity cannot be won: reopen it first`,
      );
    }

    const now = new Date();

    // Check if there is a stage flagged with isWonStage
    const wonStage = await this.prisma.crmStage.findFirst({
      where: { tenantId, companyId, isWonStage: true, isActive: true },
    });

    await this.crmRepo.updateRecord(id, {
      status: 'WON',
      probability: 100,
      dateClosed: now,
      dateStageChange: now,
      ...(wonStage && existing.stageId !== wonStage.id
        ? { stage: { connect: { id: wonStage.id } } }
        : {}),
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_WON',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title, expectedRevenue: existing.expectedRevenue.toString() },
    });

    return this.findOpportunityById(tenantId, companyId, id);
  }

  async markLost(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: OpportunityLostDto,
    type: 'LEAD' | 'OPPORTUNITY' = 'OPPORTUNITY',
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== type) {
      throw new NotFoundException(`${type === 'LEAD' ? 'Lead' : 'Opportunity'} "${id}" not found`);
    }

    if (existing.status !== 'ACTIVE') {
      throw new BadRequestException(
        existing.status === 'LOST' ? 'This record is already lost' : `A ${existing.status.toLowerCase()} record cannot be marked lost: reopen it first`,
      );
    }

    let lostReasonText = dto.lostReason;
    if (dto.lostReasonId) {
      const reason = await this.prisma.crmLostReason.findFirst({
        where: { id: dto.lostReasonId, tenantId, companyId },
      });
      // The id is connected below: it must be a lost reason of this company
      if (!reason) throw new BadRequestException('The selected lost reason was not found in the active company');
      if (!lostReasonText) {
        lostReasonText = reason.name;
      }
    }

    if (!lostReasonText) {
      lostReasonText = 'Lost';
    }

    const now = new Date();

    await this.crmRepo.updateRecord(id, {
      status: 'LOST',
      lostReason: lostReasonText,
      lostReasonDetail: dto.lostReasonDetail || null,
      ...(dto.lostReasonId
        ? { lostReasonRef: { connect: { id: dto.lostReasonId } } }
        : { lostReasonRef: { disconnect: true } }),
      probability: 0,
      dateClosed: now,
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: type === 'LEAD' ? 'CRM_LEAD_LOST' : 'CRM_OPPORTUNITY_LOST',
      entity: 'CrmRecord',
      entityId: id,
      payload: {
        title: existing.title,
        lostReason: lostReasonText,
        lostReasonId: dto.lostReasonId,
      },
    });

    return type === 'LEAD' ? this.findLeadById(tenantId, companyId, id) : this.findOpportunityById(tenantId, companyId, id);
  }

  async reopen(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    type: 'LEAD' | 'OPPORTUNITY' = 'OPPORTUNITY',
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== type) {
      throw new NotFoundException(`${type === 'LEAD' ? 'Lead' : 'Opportunity'} "${id}" not found`);
    }

    if (existing.status === 'ACTIVE') throw new BadRequestException('This record is already open');

    // Restoring an archived opportunity gives it back as it was; a won or lost one starts again
    await this.crmRepo.updateRecord(id, existing.status === 'ARCHIVED'
      ? { status: 'ACTIVE', updatedById: userId, version: { increment: 1 } }
      : {
          status: 'ACTIVE',
          lostReason: null,
          lostReasonRef: { disconnect: true },
          lostReasonDetail: null,
          dateClosed: null,
          probability: type === 'LEAD' ? 0 : 20,
          updatedById: userId,
          version: { increment: 1 },
        });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: type === 'LEAD' ? 'CRM_LEAD_REOPENED' : 'CRM_OPPORTUNITY_REOPENED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title },
    });

    return type === 'LEAD' ? this.findLeadById(tenantId, companyId, id) : this.findOpportunityById(tenantId, companyId, id);
  }

  async archiveOpportunity(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Opportunity "${id}" not found`);
    }

    await this.crmRepo.updateRecord(id, {
      status: 'ARCHIVED',
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_ARCHIVED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title },
    });

    return { success: true, message: 'Opportunity archived' };
  }

  // -------------------------------------------------------------
  // 4. SALES PIPELINE (KANBAN)
  // -------------------------------------------------------------

  async getPipeline(
    tenantId: string,
    companyId: string,
    options?: { teamId?: string; ownerId?: string },
  ) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.getPipelineBoard(tenantId, companyId, options);
  }

  // -------------------------------------------------------------
  // 5. CRM ACTIVITIES
  // -------------------------------------------------------------

  async createActivity(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateActivityDto,
  ) {
    await this.assertModuleActive(tenantId);

    const record = await this.crmRepo.findRecordById(tenantId, companyId, dto.crmRecordId);
    if (!record) {
      throw new NotFoundException('The related CRM record was not found in the active company');
    }

    if (dto.assignedToId) {
      await this.validateUserInCompany(tenantId, companyId, dto.assignedToId);
    }

    const activity = await this.crmRepo.createActivity({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      crmRecord: { connect: { id: dto.crmRecordId } },
      type: dto.type,
      title: dto.title,
      description: dto.description || null,
      dueAt: new Date(dto.dueAt),
      status: 'PENDING',
      createdById: userId,
      ...(dto.assignedToId ? { assignee: { connect: { id: dto.assignedToId } } } : {}),
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_ACTIVITY_CREATED',
      entity: 'CrmActivity',
      entityId: activity.id,
      payload: { title: activity.title, type: activity.type, dueAt: activity.dueAt.toISOString() },
    });

    return this.findActivityById(tenantId, companyId, activity.id);
  }

  async findActivities(
    tenantId: string,
    companyId: string,
    query: QueryActivityDto,
  ): Promise<PaginatedCrmActivitiesResponse> {
    await this.assertModuleActive(tenantId);

    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CrmActivityWhereInput = {
      tenantId,
      companyId,
    };

    if (query.crmRecordId) where.crmRecordId = query.crmRecordId;
    if (query.type) where.type = query.type;
    if (query.status) where.status = query.status;
    if (query.assignedToId) where.assignedToId = query.assignedToId;

    if (query.isOverdue) {
      where.status = 'PENDING';
      where.dueAt = { lt: new Date() };
    }

    const [total, activities] = await Promise.all([
      this.crmRepo.countActivities(where),
      this.crmRepo.findActivities({
        where,
        skip,
        take: limit,
        orderBy: { dueAt: 'asc' },
      }),
    ]);

    const now = new Date();
    const data: CrmActivityDto[] = activities.map((act) => ({
      id: act.id,
      companyId: act.companyId,
      crmRecordId: act.crmRecordId,
      crmRecordTitle: act.crmRecord?.title || undefined,
      crmRecordType: act.crmRecord?.recordType || undefined,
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
      isOverdue: act.status === 'PENDING' && act.dueAt < now,
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findActivityById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<CrmActivityDto> {
    await this.assertModuleActive(tenantId);

    const act = await this.crmRepo.findActivityById(tenantId, companyId, id);
    if (!act) {
      throw new NotFoundException(`Activity "${id}" not found`);
    }

    const now = new Date();
    return {
      id: act.id,
      companyId: act.companyId,
      crmRecordId: act.crmRecordId,
      crmRecordTitle: act.crmRecord?.title || undefined,
      crmRecordType: act.crmRecord?.recordType || undefined,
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
      isOverdue: act.status === 'PENDING' && act.dueAt < now,
    };
  }

  async updateActivity(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateActivityDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findActivityById(tenantId, companyId, id);
    if (!existing) {
      throw new NotFoundException(`Activity "${id}" not found`);
    }

    if (dto.assignedToId && dto.assignedToId !== existing.assignedToId) {
      await this.validateUserInCompany(tenantId, companyId, dto.assignedToId);
    }

    const updateData: Prisma.CrmActivityUpdateInput = {
      updatedById: userId,
    };

    if (dto.type !== undefined) updateData.type = dto.type;
    if (dto.title !== undefined) updateData.title = dto.title;
    if (dto.description !== undefined) updateData.description = dto.description || null;
    if (dto.dueAt !== undefined) updateData.dueAt = new Date(dto.dueAt);
    if (dto.status !== undefined) {
      updateData.status = dto.status;
      if (dto.status === 'COMPLETED' && !existing.completedAt) {
        updateData.completedAt = new Date();
      } else if (dto.status === 'PENDING') {
        updateData.completedAt = null;
      }
    }
    if (dto.completedAt !== undefined) {
      updateData.completedAt = dto.completedAt ? new Date(dto.completedAt) : null;
    }
    if (dto.assignedToId !== undefined) {
      updateData.assignee = dto.assignedToId ? { connect: { id: dto.assignedToId } } : { disconnect: true };
    }

    await this.crmRepo.updateActivity(id, updateData);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: dto.status === 'COMPLETED' ? 'CRM_ACTIVITY_COMPLETED' : 'CRM_ACTIVITY_UPDATED',
      entity: 'CrmActivity',
      entityId: id,
      payload: { title: existing.title, status: dto.status },
    });

    return this.findActivityById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // 6. PIPELINE STAGES CONFIGURATION
  // -------------------------------------------------------------

  async findStages(tenantId: string, companyId: string): Promise<CrmStageDto[]> {
    await this.assertModuleActive(tenantId);

    const stages = await this.crmRepo.findAllStages(tenantId, companyId);
    return stages.map((s) => ({
      id: s.id,
      companyId: s.companyId,
      name: s.name,
      sequence: s.sequence,
      isActive: s.isActive,
      isDefault: s.isDefault,
      isWonStage: s.isWonStage,
      isFolded: s.isFolded,
      requirements: s.requirements,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));
  }

  async createStage(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateStageDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existingName = await this.crmRepo.findStageByName(companyId, dto.name.trim());
    if (existingName) {
      throw new BadRequestException(`A stage named "${dto.name}" already exists`);
    }

    if (dto.isDefault) {
      // Unset previous default
      await this.prisma.crmStage.updateMany({
        where: { tenantId, companyId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const stage = await this.crmRepo.createStage({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      name: dto.name.trim(),
      sequence: dto.sequence !== undefined ? dto.sequence : 10,
      isDefault: dto.isDefault || false,
      isWonStage: dto.isWonStage || false,
      isFolded: dto.isFolded || false,
      requirements: dto.requirements?.trim() || null,
      isActive: true,
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_STAGE_CREATED',
      entity: 'CrmStage',
      entityId: stage.id,
      payload: { name: stage.name, sequence: stage.sequence },
    });

    return stage;
  }

  async updateStage(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateStageDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findStageById(tenantId, companyId, id);
    if (!existing) {
      throw new NotFoundException(`Stage "${id}" not found`);
    }

    if (dto.name && dto.name.trim() !== existing.name) {
      const existingName = await this.crmRepo.findStageByName(companyId, dto.name.trim(), id);
      if (existingName) {
        throw new BadRequestException(`A stage named "${dto.name}" already exists`);
      }
    }

    // Without a default stage new opportunities and conversions would have no stage and vanish from the pipeline
    if (existing.isDefault && dto.isDefault === false) {
      throw new BadRequestException('The default stage cannot stop being the default: set another stage as the default instead');
    }
    if (existing.isDefault && dto.isActive === false) {
      throw new BadRequestException('The default stage cannot be deactivated: set another stage as the default first');
    }

    if (dto.isDefault) {
      await this.prisma.crmStage.updateMany({
        where: { tenantId, companyId, isDefault: true, NOT: { id } },
        data: { isDefault: false },
      });
    }

    const stage = await this.crmRepo.updateStage(id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      ...(dto.isWonStage !== undefined ? { isWonStage: dto.isWonStage } : {}),
      ...(dto.isFolded !== undefined ? { isFolded: dto.isFolded } : {}),
      ...(dto.requirements !== undefined ? { requirements: dto.requirements?.trim() || null } : {}),
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_STAGE_UPDATED',
      entity: 'CrmStage',
      entityId: id,
      payload: { name: stage.name, sequence: stage.sequence, isActive: stage.isActive },
    });

    return stage;
  }

  async deleteStage(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);

    const stage = await this.crmRepo.findStageById(tenantId, companyId, id);
    if (!stage) {
      throw new NotFoundException(`Stage "${id}" not found`);
    }

    if (stage.isDefault) {
      throw new BadRequestException(
        'The default stage cannot be deleted. Set another stage as default first',
      );
    }

    const inUse = await this.crmRepo.countStageOpportunities(companyId, id);
    if (inUse > 0) {
      throw new BadRequestException(
        `This stage cannot be deleted because ${inUse} opportunities (open, won, lost or archived) still use it. Deactivate it instead`,
      );
    }

    await this.crmRepo.deleteStage(id);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_STAGE_DELETED',
      entity: 'CrmStage',
      entityId: id,
      payload: { name: stage.name },
    });

    return { success: true, message: 'Stage deleted' };
  }

  // -------------------------------------------------------------
  // 7. CRM REPORTING & DASHBOARD
  // -------------------------------------------------------------

  async getDashboard(tenantId: string, companyId: string) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.getDashboardMetrics(tenantId, companyId);
  }

  // -------------------------------------------------------------
  // 8. DUPLICATE CHECKING
  // -------------------------------------------------------------

  async checkDuplicates(
    tenantId: string,
    companyId: string,
    dto: { email?: string; phone?: string; name?: string; excludeRecordId?: string },
  ) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.findDuplicates(tenantId, companyId, dto);
  }

  // -------------------------------------------------------------
  // HELPER: DETAIL MAPPER
  // -------------------------------------------------------------

  private mapToDetailDto(record: any): CrmRecordDetailDto {
    const now = new Date();
    return {
      id: record.id,
      companyId: record.companyId,
      recordType: record.recordType,
      title: record.title,
      contactId: record.contactId,
      contactName: record.contactName || record.contact?.name || null,
      contactTitle: record.contactTitle || null,
      email: record.email,
      phone: record.phone,
      website: record.website || null,
      street: record.street || null,
      street2: record.street2 || null,
      city: record.city || null,
      province: record.province || null,
      postalCode: record.postalCode || null,
      description: record.description,
      source: record.source,
      stageId: record.stageId,
      stageName: record.stage?.name || null,
      ownerId: record.ownerId,
      ownerName: record.owner?.fullName || null,
      teamId: record.teamId || null,
      teamName: record.team?.name || null,
      expectedRevenue: record.expectedRevenue.toFixed(2),
      currencyCode: record.currencyCode,
      probability: record.probability,
      expectedClosingDate: record.expectedClosingDate ? record.expectedClosingDate.toISOString() : null,
      priority: record.priority,
      priorityStars: record.priorityStars ?? 0,
      status: record.status,
      lostReason: record.lostReason,
      lostReasonId: record.lostReasonId || null,
      lostReasonName: record.lostReasonRef?.name || null,
      lostReasonDetail: record.lostReasonDetail || null,
      convertedAt: record.convertedAt ? record.convertedAt.toISOString() : null,
      dateClosed: record.dateClosed ? record.dateClosed.toISOString() : null,
      dateStageChange: record.dateStageChange ? record.dateStageChange.toISOString() : null,
      utmCampaignId: record.utmCampaignId || null,
      utmCampaignName: record.utmCampaign?.name || null,
      utmMediumId: record.utmMediumId || null,
      utmMediumName: record.utmMedium?.name || null,
      utmSourceId: record.utmSourceId || null,
      utmSourceName: record.utmSource?.name || null,
      tags: (record.tags || []).map((t: any) => t.tag),
      version: record.version,
      autoAssigned: record.autoAssigned ?? false,
      assignedAt: record.assignedAt ? record.assignedAt.toISOString() : null,
      createdById: record.createdById,
      updatedById: record.updatedById,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      contact: record.contact
        ? {
            id: record.contact.id,
            name: record.contact.name,
            email: record.contact.email,
            phone: record.contact.phone,
            type: record.contact.type,
          }
        : null,
      owner: record.owner
        ? {
            id: record.owner.id,
            fullName: record.owner.fullName,
            email: record.owner.email,
          }
        : null,
      activities: (record.activities || []).map((act: any) => ({
        id: act.id,
        companyId: act.companyId,
        crmRecordId: act.crmRecordId,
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
        isOverdue: act.status === 'PENDING' && act.dueAt < now,
      })),
    };
  }

  // -------------------------------------------------------------
  // 9. RULE-BASED LEAD ASSIGNMENT (Odoo 19 crm_assignment parity)
  // -------------------------------------------------------------

  async autoAssignLeads(
    tenantId: string,
    companyId: string,
    leadIds?: string[],
  ): Promise<AutoAssignLeadsResultDto> {
    await this.assertModuleActive(tenantId);

    // 1. Fetch active teams with assignmentEnabled: true and their members
    const teams = await this.prisma.salesTeam.findMany({
      where: { tenantId, companyId, isActive: true, assignmentEnabled: true },
      include: {
        members: {
          include: { user: { select: { id: true, fullName: true, isActive: true } } },
        },
      },
      orderBy: { sequence: 'asc' },
    });

    if (teams.length === 0) {
      return {
        totalProcessed: 0,
        totalAssigned: 0,
        skippedCount: 0,
        assignments: [],
      };
    }

    // 2. Fetch unassigned active leads
    const whereClause: Prisma.CrmRecordWhereInput = {
      tenantId,
      companyId,
      recordType: 'LEAD', // an opportunity without an owner is not a lead waiting for assignment
      status: 'ACTIVE',
      ownerId: null,
    };
    if (leadIds && leadIds.length > 0) {
      whereClause.id = { in: leadIds };
    }

    const unassignedLeads = await this.prisma.crmRecord.findMany({
      where: whereClause,
      include: { tags: { include: { tag: true } } },
      orderBy: { createdAt: 'asc' },
    });

    const assignments: Array<{
      leadId: string;
      leadTitle: string;
      teamId: string;
      teamName: string;
      salespersonId: string;
      salespersonName: string;
    }> = [];

    let skippedCount = 0;

    // The monthly load of a member is what was really assigned to them in the last 30 days. The stored counter was never
    // reset, so assignment stopped for good once a member reached the limit.
    const memberIds = Array.from(new Set(teams.flatMap((t) => t.members.map((m) => m.userId))));
    const setting = await this.prisma.crmSetting.findUnique({ where: { companyId }, select: { assignmentWindowDays: true } });
    const since = new Date(Date.now() - (setting?.assignmentWindowDays ?? 30) * 86_400_000);
    const recent = memberIds.length
      ? await this.prisma.crmRecord.groupBy({
          by: ['ownerId'],
          where: { tenantId, companyId, autoAssigned: true, assignedAt: { gte: since }, ownerId: { in: memberIds } },
          _count: { _all: true },
        })
      : [];
    const load = new Map<string, number>(recent.map((r) => [r.ownerId as string, r._count._all]));

    for (const lead of unassignedLeads) {
      // Find matching team based on assignmentDomain (if any)
      const matchedTeam = teams.find((t) => {
        if (!t.assignmentDomain) return true;
        try {
          const domain = JSON.parse(t.assignmentDomain);
          // A rule on the city or the source is not met by a lead that does not say (Odoo: the domain must hold)
          if (domain.city && !(lead.city && lead.city.toLowerCase().includes(domain.city.toLowerCase()))) {
            return false;
          }
          if (domain.source && lead.source !== domain.source) {
            return false;
          }
          if (domain.tagId) {
            const hasTag = (lead.tags || []).some((lt) => lt.tagId === domain.tagId);
            if (!hasTag) return false;
          }
          return true;
        } catch {
          // A plain text rule is a city name
          return Boolean(lead.city && lead.city.toLowerCase().includes(t.assignmentDomain.toLowerCase()));
        }
      });

      // No team whose rule fits: the lead stays unassigned (Odoo does not hand it to the first team)
      if (!matchedTeam || !matchedTeam.members.length) {
        skippedCount++;
        continue;
      }

      const loadOf = (userId: string) => load.get(userId) ?? 0;
      const eligibleMembers = matchedTeam.members
        .filter((m) => m.user.isActive && loadOf(m.userId) < (m.assignmentMax || 30))
        .sort((a, b) => loadOf(a.userId) - loadOf(b.userId));

      if (eligibleMembers.length === 0) {
        skippedCount++;
        continue;
      }

      const assignedMember = eligibleMembers[0];

      // The owner is set only while the lead still has none: two runs at once cannot give one lead to two people
      const assigned = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.crmRecord.updateMany({
          where: { id: lead.id, tenantId, companyId, recordType: 'LEAD', ownerId: null },
          data: { teamId: matchedTeam.id, ownerId: assignedMember.userId, autoAssigned: true, assignedAt: new Date() },
        });
        if (claimed.count === 0) return false;
        await tx.salesTeamMember.update({
          where: { id: assignedMember.id },
          data: { leadsAssignedMonth: loadOf(assignedMember.userId) + 1 },
        });
        return true;
      });
      if (!assigned) {
        skippedCount++;
        continue;
      }
      load.set(assignedMember.userId, loadOf(assignedMember.userId) + 1);

      assignments.push({
        leadId: lead.id,
        leadTitle: lead.title,
        teamId: matchedTeam.id,
        teamName: matchedTeam.name,
        salespersonId: assignedMember.userId,
        salespersonName: assignedMember.user.fullName,
      });
    }

    return {
      totalProcessed: unassignedLeads.length,
      totalAssigned: assignments.length,
      skippedCount,
      assignments,
    };
  }

  // -------------------------------------------------------------
  // 10. SALES FORECAST & PROBABILITY REPORTING
  // -------------------------------------------------------------

  async getSalesForecast(
    tenantId: string,
    companyId: string,
  ): Promise<CrmForecastReportDto> {
    await this.assertModuleActive(tenantId);

    const [opps, stages] = await Promise.all([
      this.prisma.crmRecord.findMany({
        where: {
          tenantId,
          companyId,
          recordType: 'OPPORTUNITY',
          status: 'ACTIVE',
        },
        include: {
          stage: true,
        },
      }),
      this.prisma.crmStage.findMany({
        where: { tenantId, companyId, isActive: true },
        orderBy: { sequence: 'asc' },
      }),
    ]);

    let totalPipelineRevenue = 0;
    let weightedForecastRevenue = 0;
    let totalProbabilitySum = 0;

    const monthlyMap = new Map<string, { unweighted: number; weighted: number; count: number }>();
    const stageMap = new Map<string, { stageId: string; stageName: string; probability: number; count: number; totalRevenue: number; weightedRevenue: number }>();

    for (const stage of stages) {
      stageMap.set(stage.id, {
        stageId: stage.id,
        stageName: stage.name,
        probability: stage.isWonStage ? 100 : Math.min(100, Math.max(10, stage.sequence * 20)),
        count: 0,
        totalRevenue: 0,
        weightedRevenue: 0,
      });
    }

    for (const opp of opps) {
      const revenue = Number(opp.expectedRevenue) || 0;
      // The probability of the record is the probability: an explicit 0% is not replaced by a guess from the stage
      const prob = opp.probability;
      const weighted = Math.round(revenue * (prob / 100));

      totalPipelineRevenue += revenue;
      weightedForecastRevenue += weighted;
      totalProbabilitySum += prob;

      const date = opp.expectedClosingDate || opp.createdAt;
      const period = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const mEntry = monthlyMap.get(period) ?? { unweighted: 0, weighted: 0, count: 0 };
      mEntry.unweighted += revenue;
      mEntry.weighted += weighted;
      mEntry.count += 1;
      monthlyMap.set(period, mEntry);

      if (opp.stageId) {
        const sEntry = stageMap.get(opp.stageId);
        if (sEntry) {
          sEntry.count += 1;
          sEntry.totalRevenue += revenue;
          sEntry.weightedRevenue += weighted;
          stageMap.set(opp.stageId, sEntry);
        }
      }
    }

    const trajectory = Array.from(monthlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, d]) => ({
        period,
        unweightedRevenue: d.unweighted,
        weightedRevenue: d.weighted,
        dealCount: d.count,
      }));

    const stageBreakdown = Array.from(stageMap.values())
      .filter((s) => s.count > 0 || stages.length <= 6);

    const avgWinProbability = opps.length > 0 ? Math.round(totalProbabilitySum / opps.length) : 0;

    return {
      kpis: {
        totalPipelineRevenue,
        weightedForecastRevenue,
        totalOpenOpportunities: opps.length,
        avgWinProbability,
      },
      trajectory,
      stageBreakdown,
    };
  }
}
