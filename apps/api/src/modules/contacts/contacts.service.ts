import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { ContactsRepository } from './contacts.repository';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { QueryContactsDto } from './dto/query-contacts.dto';
import { ContactListItemDto } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

@Injectable()
export class ContactsService {
  private readonly logger = new Logger(ContactsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly contactsRepo: ContactsRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * Verify that the Contacts module is installed and active for the tenant
   */
  async assertModuleActive(tenantId: string): Promise<void> {
    const installation = await this.prisma.moduleInstallation.findUnique({
      where: {
        tenantId_moduleId: {
          tenantId,
          moduleId: 'contacts',
        },
      },
    });

    if (!installation || installation.status !== 'INSTALLED') {
      throw new ForbiddenException(
        'Modul Contacts belum dipasang atau sedang dinonaktifkan pada perusahaan ini.',
      );
    }
  }

  /**
   * Validate parent contact relationship and prevent cycles
   */
  private async validateParentContact(
    tenantId: string,
    companyId: string,
    parentContactId: string,
    currentContactId?: string,
  ): Promise<void> {
    if (currentContactId && parentContactId === currentContactId) {
      throw new BadRequestException('Kontak tidak dapat menjadi induk bagi dirinya sendiri.');
    }

    const parent = await this.contactsRepo.findParentCandidate(tenantId, companyId, parentContactId);
    if (!parent) {
      throw new BadRequestException(
        'Kontak induk tidak ditemukan dalam lingkup perusahaan yang sama.',
      );
    }

    // Traverse upwards to prevent circular ancestor chains (A -> B -> C -> A)
    if (currentContactId) {
      let ancestorId: string | null = parent.parentContactId;
      const visited = new Set<string>([currentContactId, parentContactId]);

      while (ancestorId) {
        if (ancestorId === currentContactId) {
          throw new BadRequestException(
            'Hubungan induk sirkular terdeteksi: Kontak ini sudah menjadi induk dari calon entitas induk.',
          );
        }
        if (visited.has(ancestorId)) break;
        visited.add(ancestorId);

        const ancestor = await this.contactsRepo.findAncestor(ancestorId);
        ancestorId = ancestor?.parentContactId || null;
      }
    }
  }

  /**
   * List contacts with filtering, search, sorting, and pagination
   */
  async findAll(
    tenantId: string,
    companyId: string,
    query: QueryContactsDto,
  ) {
    await this.assertModuleActive(tenantId);

    const {
      search,
      type,
      isCustomer,
      isVendor,
      isActive = true,
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;

    const skip = (Math.max(1, page) - 1) * Math.min(100, Math.max(1, limit));
    const take = Math.min(100, Math.max(1, limit));

    const where: Prisma.ContactWhereInput = {
      tenantId,
      companyId,
    };

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    if (type) {
      where.type = type;
    }

    if (isCustomer !== undefined) {
      where.isCustomer = isCustomer;
    }

    if (isVendor !== undefined) {
      where.isVendor = isVendor;
    }

    if (search && search.trim() !== '') {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { mobile: { contains: q, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.ContactOrderByWithRelationInput = {
      [sortBy]: sortOrder,
    };

    const [total, contacts] = await Promise.all([
      this.contactsRepo.count(where),
      this.contactsRepo.findMany({
        tenantId,
        companyId,
        skip,
        take,
        where,
        orderBy,
      }),
    ]);

    const data: ContactListItemDto[] = contacts.map((c) => ({
      id: c.id,
      companyId: c.companyId,
      type: c.type,
      name: c.name,
      email: c.email,
      phone: c.phone,
      mobile: c.mobile,
      website: c.website,
      parentContactId: c.parentContactId,
      parentContactName: c.parentContact?.name || null,
      isCustomer: c.isCustomer,
      isVendor: c.isVendor,
      notes: c.notes,
      isActive: c.isActive,
      primaryCity: c.addresses[0]?.city || null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));

    return {
      data,
      total,
      page,
      limit: take,
      totalPages: Math.ceil(total / take) || 1,
    };
  }

  /**
   * Get single contact detail with addresses, parent company, and sub-contacts
   */
  async findOne(tenantId: string, companyId: string, id: string) {
    await this.assertModuleActive(tenantId);

    const contact = await this.contactsRepo.findById(tenantId, companyId, id);
    if (!contact) {
      throw new NotFoundException(`Kontak dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`);
    }

    return {
      id: contact.id,
      companyId: contact.companyId,
      type: contact.type,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      mobile: contact.mobile,
      website: contact.website,
      parentContactId: contact.parentContactId,
      parentContactName: contact.parentContact?.name || null,
      parentContact: contact.parentContact,
      isCustomer: contact.isCustomer,
      isVendor: contact.isVendor,
      notes: contact.notes,
      isActive: contact.isActive,
      addresses: contact.addresses,
      subContacts: contact.subContacts,
      createdAt: contact.createdAt.toISOString(),
      updatedAt: contact.updatedAt.toISOString(),
    };
  }

  /**
   * Create a new contact within active company scope
   */
  async create(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateContactDto,
  ) {
    await this.assertModuleActive(tenantId);

    if (dto.parentContactId) {
      await this.validateParentContact(tenantId, companyId, dto.parentContactId);
    }

    const contact = await this.contactsRepo.createWithAddress(
      tenantId,
      companyId,
      userId,
      dto,
    );

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_CREATED',
      entity: 'Contact',
      entityId: contact.id,
      payload: { name: contact.name, type: contact.type, isCustomer: contact.isCustomer, isVendor: contact.isVendor },
    });

    return this.findOne(tenantId, companyId, contact.id);
  }

  /**
   * Update existing contact within company scope
   */
  async update(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateContactDto,
  ) {
    await this.assertModuleActive(tenantId);

    const existing = await this.contactsRepo.findById(tenantId, companyId, id);
    if (!existing) {
      throw new NotFoundException(`Kontak dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`);
    }

    if (dto.parentContactId !== undefined && dto.parentContactId !== null && dto.parentContactId !== existing.parentContactId) {
      await this.validateParentContact(tenantId, companyId, dto.parentContactId, id);
    }

    await this.contactsRepo.updateWithAddress(tenantId, companyId, id, userId, dto);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_UPDATED',
      entity: 'Contact',
      entityId: id,
      payload: { updatedFields: Object.keys(dto) },
    });

    return this.findOne(tenantId, companyId, id);
  }

  /**
   * Archive contact safely (soft-delete)
   */
  async archive(tenantId: string, companyId: string, userId: string, id: string) {
    await this.assertModuleActive(tenantId);

    const contact = await this.contactsRepo.findById(tenantId, companyId, id);
    if (!contact) {
      throw new NotFoundException(`Kontak dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`);
    }

    await this.contactsRepo.setActiveState(id, false, userId);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_ARCHIVED',
      entity: 'Contact',
      entityId: id,
      payload: { name: contact.name },
    });

    return {
      success: true,
      message: `Kontak "${contact.name}" berhasil diarsipkan.`,
      isActive: false,
    };
  }

  /**
   * Restore archived contact
   */
  async restore(tenantId: string, companyId: string, userId: string, id: string) {
    await this.assertModuleActive(tenantId);

    const contact = await this.contactsRepo.findById(tenantId, companyId, id);
    if (!contact) {
      throw new NotFoundException(`Kontak dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`);
    }

    await this.contactsRepo.setActiveState(id, true, userId);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_RESTORED',
      entity: 'Contact',
      entityId: id,
      payload: { name: contact.name },
    });

    return {
      success: true,
      message: `Kontak "${contact.name}" berhasil dipulihkan kembali ke status aktif.`,
      isActive: true,
    };
  }
}
