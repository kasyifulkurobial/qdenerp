import { resolveOrderBy } from '../../common/sorting';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { assertOwned } from '../../core/commercial/ownership';
import { AuditService, providedFields } from '../../core/audit/audit.service';
import { ContactsRepository } from './contacts.repository';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { QueryContactsDto } from './dto/query-contacts.dto';
import { ContactListItemDto, TaxIdentity, TaxIdentityInput, validateTaxIdentity } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

const CONTACT_SORT: Record<string, string> = { name: 'name', type: 'type', createdAt: 'createdAt', updatedAt: 'updatedAt' };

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
        'The Contacts module is not installed or is disabled for this company.',
      );
    }
  }

  private checkTaxIdentity(input: TaxIdentityInput): TaxIdentity {
    const r = validateTaxIdentity(input);
    if (!r.ok) throw new BadRequestException(r.error);
    return r.value;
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
      throw new BadRequestException('A contact cannot be its own parent.');
    }

    const parent = await this.contactsRepo.findParentCandidate(tenantId, companyId, parentContactId);
    if (!parent) {
      throw new BadRequestException(
        'The parent contact was not found in this company.',
      );
    }

    // Traverse upwards to prevent circular ancestor chains (A -> B -> C -> A)
    if (currentContactId) {
      let ancestorId: string | null = parent.parentContactId;
      const visited = new Set<string>([currentContactId, parentContactId]);

      while (ancestorId) {
        if (ancestorId === currentContactId) {
          throw new BadRequestException(
            'Circular parent relationship: this contact is already a parent of the selected parent.',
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
      tagId,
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

    if (tagId) {
      where.tags = { some: { tagId } };
    }

    if (search && search.trim() !== '') {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { mobile: { contains: q, mode: 'insensitive' } },
      ];
      // Tax numbers are stored as digits; "01.234.567.8-901.000" finds them too
      const taxDigits = q.replace(/[\s.\-/]/g, '');
      if (taxDigits.length >= 3) where.OR.push({ taxIdNumber: { contains: taxDigits } });
    }

    const orderBy = resolveOrderBy<Prisma.ContactOrderByWithRelationInput>(sortBy, sortOrder, CONTACT_SORT, 'createdAt');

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
      tags: c.tags.map((t) => t.tag),
      taxIdType: c.taxIdType,
      taxIdNumber: c.taxIdNumber,
      nitku: c.nitku,
      isPkp: c.isPkp,
      creditLimit: c.creditLimit ? c.creditLimit.toFixed(2) : '0.00',
      bankAccounts: c.bankAccounts.map((b) => ({
        id: b.id,
        bankName: b.bankName,
        accountNumber: b.accountNumber,
        accountHolder: b.accountHolder,
        branch: b.branch,
        isPrimary: b.isPrimary,
      })),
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
      throw new NotFoundException(`Contact "${id}" was not found in the active company.`);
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
      tags: contact.tags.map((t) => t.tag),
      bankAccounts: contact.bankAccounts.map((b) => ({
        id: b.id,
        bankName: b.bankName,
        accountNumber: b.accountNumber,
        accountHolder: b.accountHolder,
        branch: b.branch,
        isPrimary: b.isPrimary,
      })),
      subContacts: contact.subContacts,
      taxIdType: contact.taxIdType,
      taxIdNumber: contact.taxIdNumber,
      nitku: contact.nitku,
      isPkp: contact.isPkp,
      creditLimit: contact.creditLimit ? contact.creditLimit.toFixed(2) : '0.00',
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
    await assertOwned(this.prisma, { tenantId, companyId }, { tag: dto.tagIds });
    const tax = this.checkTaxIdentity(dto);

    const contact = await this.contactsRepo.createWithAddress(
      tenantId,
      companyId,
      userId,
      dto,
      tax,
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
      throw new NotFoundException(`Contact "${id}" was not found in the active company.`);
    }

    if (dto.parentContactId !== undefined && dto.parentContactId !== null && dto.parentContactId !== existing.parentContactId) {
      await this.validateParentContact(tenantId, companyId, dto.parentContactId, id);
    }

    await assertOwned(this.prisma, { tenantId, companyId }, { tag: dto.tagIds });

    // Tax identity is validated as a whole; stored values fill in the fields the request leaves out
    const taxTouched = dto.taxIdType !== undefined || dto.taxIdNumber !== undefined || dto.nitku !== undefined || dto.isPkp !== undefined;
    const tax = taxTouched
      ? this.checkTaxIdentity({
          taxIdType: dto.taxIdType !== undefined ? dto.taxIdType : existing.taxIdType,
          taxIdNumber: dto.taxIdNumber !== undefined ? dto.taxIdNumber : existing.taxIdNumber,
          nitku: dto.nitku !== undefined ? dto.nitku : existing.nitku,
          isPkp: dto.isPkp ?? existing.isPkp,
        })
      : undefined;

    // A credit limit belongs to a customer: a contact that is not one (any more) has none
    if (!(dto.isCustomer ?? existing.isCustomer) && (dto.creditLimit !== undefined || existing.creditLimit.gt(0))) dto.creditLimit = 0;

    await this.contactsRepo.updateWithAddress(tenantId, companyId, id, userId, dto, tax);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_UPDATED',
      entity: 'Contact',
      entityId: id,
      payload: { updatedFields: providedFields(dto) },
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
      throw new NotFoundException(`Contact "${id}" was not found in the active company.`);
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
      message: `Contact "${contact.name}" archived.`,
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
      throw new NotFoundException(`Contact "${id}" was not found in the active company.`);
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
      message: `Contact "${contact.name}" restored.`,
      isActive: true,
    };
  }
}
