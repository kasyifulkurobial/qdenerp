import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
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
} from '@nusa-erp/core-manifest';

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
        'Modul CRM belum dipasang atau sedang dinonaktifkan pada perusahaan ini.',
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
        'Pengguna yang dipilih tidak terdaftar sebagai anggota aktif dalam perusahaan ini.',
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

    const lead = await this.crmRepo.createRecord({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      recordType: 'LEAD',
      title: dto.title,
      contactName: dto.contactName || null,
      email: dto.email || null,
      phone: dto.phone || null,
      description: dto.description || null,
      source: dto.source || null,
      expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : new Prisma.Decimal(0),
      probability: dto.probability != null ? dto.probability : 0,
      priority: dto.priority || 'MEDIUM',
      status: 'ACTIVE',
      createdById: userId,
      ...(dto.ownerId ? { owner: { connect: { id: dto.ownerId } } } : {}),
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
      // Default: exclude archived
      where.status = { not: 'ARCHIVED' };
    }

    if (query.priority) where.priority = query.priority;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.source) where.source = query.source;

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
        orderBy: {
          [query.sortBy || 'createdAt']: query.sortOrder || 'desc',
        },
      }),
    ]);

    const data: CrmRecordListItemDto[] = records.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      recordType: r.recordType,
      title: r.title,
      contactId: r.contactId,
      contactName: r.contactName || r.contact?.name || null,
      email: r.email,
      phone: r.phone,
      source: r.source,
      stageId: r.stageId,
      stageName: r.stage?.name || null,
      ownerId: r.ownerId,
      ownerName: r.owner?.fullName || null,
      expectedRevenue: r.expectedRevenue.toFixed(2),
      currencyCode: r.currencyCode,
      probability: r.probability,
      expectedClosingDate: r.expectedClosingDate ? r.expectedClosingDate.toISOString() : null,
      priority: r.priority,
      status: r.status,
      lostReason: r.lostReason,
      convertedAt: r.convertedAt ? r.convertedAt.toISOString() : null,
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
      throw new NotFoundException(`Data prospek dengan ID "${id}" tidak ditemukan.`);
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
      throw new NotFoundException(`Data prospek dengan ID "${id}" tidak ditemukan.`);
    }

    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new BadRequestException(
        'Data prospek telah diperbarui oleh pengguna lain. Harap muat ulang halaman terlebih dahulu.',
      );
    }

    if (dto.ownerId && dto.ownerId !== existing.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    const updateData: Prisma.CrmRecordUpdateInput = {
      updatedById: userId,
      version: { increment: 1 },
    };

    if (dto.title !== undefined) updateData.title = dto.title;
    if (dto.contactName !== undefined) updateData.contactName = dto.contactName || null;
    if (dto.email !== undefined) updateData.email = dto.email || null;
    if (dto.phone !== undefined) updateData.phone = dto.phone || null;
    if (dto.description !== undefined) updateData.description = dto.description || null;
    if (dto.source !== undefined) updateData.source = dto.source || null;
    if (dto.expectedRevenue !== undefined) {
      updateData.expectedRevenue = new Prisma.Decimal(dto.expectedRevenue);
    }
    if (dto.probability !== undefined) updateData.probability = dto.probability;
    if (dto.priority !== undefined) updateData.priority = dto.priority;
    if (dto.status !== undefined) updateData.status = dto.status;
    if (dto.ownerId !== undefined) {
      updateData.owner = dto.ownerId ? { connect: { id: dto.ownerId } } : { disconnect: true };
    }

    await this.crmRepo.updateRecord(id, updateData);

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
      throw new NotFoundException(`Data prospek dengan ID "${id}" tidak ditemukan.`);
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

    return { success: true, message: 'Prospek berhasil diarsipkan.' };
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
        throw new NotFoundException(`Data prospek dengan ID "${leadId}" tidak ditemukan.`);
      }

      if (lead.convertedAt || lead.status === 'ARCHIVED') {
        throw new BadRequestException(
          'Prospek ini telah dikonversi sebelumnya atau telah diarsipkan.',
        );
      }

      let contactId = dto.contactId || lead.contactId;

      // 2. Handle Master Contact creation/linking
      if (dto.createNewContact) {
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
            notes: `Dibuat secara otomatis melalui konversi prospek CRM: ${lead.title}`,
            createdById: userId,
          },
        });
        contactId = newContact.id;
      } else if (contactId) {
        // Verify existing contact belongs to company
        const existingContact = await tx.contact.findFirst({
          where: { id: contactId, tenantId, companyId },
        });
        if (!existingContact) {
          throw new BadRequestException('Kontak yang dipilih tidak valid dalam lingkup perusahaan aktif.');
        }
      }

      // 3. Determine target pipeline stage
      let stageId = dto.stageId;
      if (stageId) {
        const stage = await tx.crmStage.findFirst({
          where: { id: stageId, tenantId, companyId, isActive: true },
        });
        if (!stage) {
          throw new BadRequestException('Tahapan pipeline yang dipilih tidak valid atau tidak aktif.');
        }
      } else {
        const defaultStage = await tx.crmStage.findFirst({
          where: { tenantId, companyId, isDefault: true, isActive: true },
        });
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
          status: 'ACTIVE',
          expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : lead.expectedRevenue,
          probability: dto.probability != null ? dto.probability : (lead.probability > 0 ? lead.probability : 20),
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

    if (dto.contactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: dto.contactId, tenantId, companyId },
      });
      if (!contact) {
        throw new BadRequestException('Kontak yang dipilih tidak valid dalam lingkup perusahaan aktif.');
      }
    }

    let stageId = dto.stageId;
    if (stageId) {
      const stage = await this.crmRepo.findStageById(tenantId, companyId, stageId);
      if (!stage || !stage.isActive) {
        throw new BadRequestException('Tahapan pipeline yang dipilih tidak valid atau tidak aktif.');
      }
    } else {
      const defaultStage = await this.crmRepo.findDefaultStage(tenantId, companyId);
      stageId = defaultStage?.id || undefined;
    }

    const opp = await this.crmRepo.createRecord({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      recordType: 'OPPORTUNITY',
      title: dto.title,
      contactName: dto.contactName || null,
      email: dto.email || null,
      phone: dto.phone || null,
      description: dto.description || null,
      source: dto.source || null,
      expectedRevenue: dto.expectedRevenue != null ? new Prisma.Decimal(dto.expectedRevenue) : new Prisma.Decimal(0),
      probability: dto.probability != null ? dto.probability : 20,
      expectedClosingDate: dto.expectedClosingDate ? new Date(dto.expectedClosingDate) : null,
      priority: dto.priority || 'MEDIUM',
      status: 'ACTIVE',
      createdById: userId,
      ...(stageId ? { stage: { connect: { id: stageId } } } : {}),
      ...(dto.contactId ? { contact: { connect: { id: dto.contactId } } } : {}),
      ...(dto.ownerId ? { owner: { connect: { id: dto.ownerId } } } : {}),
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
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.source) where.source = query.source;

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
        orderBy: {
          [query.sortBy || 'createdAt']: query.sortOrder || 'desc',
        },
      }),
    ]);

    const data: CrmRecordListItemDto[] = records.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      recordType: r.recordType,
      title: r.title,
      contactId: r.contactId,
      contactName: r.contactName || r.contact?.name || null,
      email: r.email,
      phone: r.phone,
      source: r.source,
      stageId: r.stageId,
      stageName: r.stage?.name || null,
      ownerId: r.ownerId,
      ownerName: r.owner?.fullName || null,
      expectedRevenue: r.expectedRevenue.toFixed(2),
      currencyCode: r.currencyCode,
      probability: r.probability,
      expectedClosingDate: r.expectedClosingDate ? r.expectedClosingDate.toISOString() : null,
      priority: r.priority,
      status: r.status,
      lostReason: r.lostReason,
      convertedAt: r.convertedAt ? r.convertedAt.toISOString() : null,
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
      throw new NotFoundException(`Data peluang (opportunity) dengan ID "${id}" tidak ditemukan.`);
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
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
    }

    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new BadRequestException(
        'Data peluang telah diperbarui oleh pengguna lain. Harap muat ulang halaman terlebih dahulu.',
      );
    }

    if (dto.ownerId && dto.ownerId !== existing.ownerId) {
      await this.validateUserInCompany(tenantId, companyId, dto.ownerId);
    }

    if (dto.stageId && dto.stageId !== existing.stageId) {
      if (existing.status === 'WON' || existing.status === 'LOST') {
        throw new BadRequestException(
          'Peluang dengan status Menang (Won) atau Kalah (Lost) tidak dapat berpindah tahapan secara langsung. Silakan aktifkan kembali peluang terlebih dahulu.',
        );
      }
      const stage = await this.crmRepo.findStageById(tenantId, companyId, dto.stageId);
      if (!stage || !stage.isActive) {
        throw new BadRequestException('Tahapan pipeline tidak valid atau tidak aktif.');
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
    if (dto.email !== undefined) updateData.email = dto.email || null;
    if (dto.phone !== undefined) updateData.phone = dto.phone || null;
    if (dto.description !== undefined) updateData.description = dto.description || null;
    if (dto.source !== undefined) updateData.source = dto.source || null;
    if (dto.expectedRevenue !== undefined) {
      updateData.expectedRevenue = new Prisma.Decimal(dto.expectedRevenue);
    }
    if (dto.probability !== undefined) updateData.probability = dto.probability;
    if (dto.expectedClosingDate !== undefined) {
      updateData.expectedClosingDate = dto.expectedClosingDate ? new Date(dto.expectedClosingDate) : null;
    }
    if (dto.priority !== undefined) updateData.priority = dto.priority;
    if (dto.status !== undefined) updateData.status = dto.status;
    if (dto.lostReason !== undefined) updateData.lostReason = dto.lostReason || null;
    if (dto.stageId !== undefined) {
      updateData.stage = dto.stageId ? { connect: { id: dto.stageId } } : { disconnect: true };
    }
    if (dto.ownerId !== undefined) {
      updateData.owner = dto.ownerId ? { connect: { id: dto.ownerId } } : { disconnect: true };
    }

    await this.crmRepo.updateRecord(id, updateData);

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
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
    }

    if (existing.status === 'WON' || existing.status === 'LOST') {
      throw new BadRequestException(
        'Peluang dengan status Menang atau Kalah tidak dapat dipindahkan tahapannya. Silakan buka kembali peluang terlebih dahulu.',
      );
    }

    const stage = await this.crmRepo.findStageById(tenantId, companyId, dto.stageId);
    if (!stage || !stage.isActive) {
      throw new BadRequestException('Tahapan pipeline tujuan tidak valid atau tidak aktif.');
    }

    await this.crmRepo.updateRecord(id, {
      stage: { connect: { id: dto.stageId } },
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_STAGE_CHANGED',
      entity: 'CrmRecord',
      entityId: id,
      payload: {
        fromStageId: existing.stageId,
        toStageId: dto.stageId,
        stageName: stage.name,
      },
    });

    return this.findOpportunityById(tenantId, companyId, id);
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
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
    }

    await this.crmRepo.updateRecord(id, {
      status: 'WON',
      probability: 100,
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
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
    }

    await this.crmRepo.updateRecord(id, {
      status: 'LOST',
      lostReason: dto.lostReason,
      probability: 0,
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_LOST',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title, lostReason: dto.lostReason },
    });

    return this.findOpportunityById(tenantId, companyId, id);
  }

  async reopen(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.crmRepo.findRecordById(tenantId, companyId, id);
    if (!existing || existing.recordType !== 'OPPORTUNITY') {
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
    }

    await this.crmRepo.updateRecord(id, {
      status: 'ACTIVE',
      lostReason: null,
      probability: 20,
      updatedById: userId,
      version: { increment: 1 },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CRM_OPPORTUNITY_REOPENED',
      entity: 'CrmRecord',
      entityId: id,
      payload: { title: existing.title },
    });

    return this.findOpportunityById(tenantId, companyId, id);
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
      throw new NotFoundException(`Data peluang dengan ID "${id}" tidak ditemukan.`);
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

    return { success: true, message: 'Peluang berhasil diarsipkan.' };
  }

  // -------------------------------------------------------------
  // 4. SALES PIPELINE (KANBAN)
  // -------------------------------------------------------------

  async getPipeline(tenantId: string, companyId: string) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.getPipelineBoard(tenantId, companyId);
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
      throw new NotFoundException('Record CRM terkait tidak ditemukan dalam lingkup perusahaan aktif.');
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
      throw new NotFoundException(`Aktivitas dengan ID "${id}" tidak ditemukan.`);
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
      throw new NotFoundException(`Aktivitas dengan ID "${id}" tidak ditemukan.`);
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
      throw new BadRequestException(`Tahapan dengan nama "${dto.name}" sudah ada.`);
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
      throw new NotFoundException(`Tahapan pipeline dengan ID "${id}" tidak ditemukan.`);
    }

    if (dto.name && dto.name.trim() !== existing.name) {
      const existingName = await this.crmRepo.findStageByName(companyId, dto.name.trim(), id);
      if (existingName) {
        throw new BadRequestException(`Tahapan dengan nama "${dto.name}" sudah ada.`);
      }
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
      throw new NotFoundException(`Tahapan pipeline dengan ID "${id}" tidak ditemukan.`);
    }

    if (stage.isDefault) {
      throw new BadRequestException(
        'Tahapan pipeline default tidak dapat dihapus. Silakan tentukan tahapan default lain terlebih dahulu.',
      );
    }

    const activeCount = await this.crmRepo.countStageOpportunities(companyId, id);
    if (activeCount > 0) {
      throw new BadRequestException(
        `Tahapan pipeline ini tidak dapat dihapus karena masih digunakan oleh ${activeCount} peluang aktif.`,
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

    return { success: true, message: 'Tahapan pipeline berhasil dihapus.' };
  }

  // -------------------------------------------------------------
  // 7. CRM REPORTING & DASHBOARD
  // -------------------------------------------------------------

  async getDashboard(tenantId: string, companyId: string) {
    await this.assertModuleActive(tenantId);
    return this.crmRepo.getDashboardMetrics(tenantId, companyId);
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
      email: record.email,
      phone: record.phone,
      description: record.description,
      source: record.source,
      stageId: record.stageId,
      stageName: record.stage?.name || null,
      ownerId: record.ownerId,
      ownerName: record.owner?.fullName || null,
      expectedRevenue: record.expectedRevenue.toFixed(2),
      currencyCode: record.currencyCode,
      probability: record.probability,
      expectedClosingDate: record.expectedClosingDate ? record.expectedClosingDate.toISOString() : null,
      priority: record.priority,
      status: record.status,
      lostReason: record.lostReason,
      convertedAt: record.convertedAt ? record.convertedAt.toISOString() : null,
      version: record.version,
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
}
