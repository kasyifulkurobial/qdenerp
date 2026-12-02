import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Company, Prisma } from '@prisma/client';
import { COMPANY_LOGO_MAX_BYTES, CompanyProfileDto, validateTaxIdentity } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, providedFields, changesOf } from '../audit/audit.service';
import { EntitlementsService } from '../licensing/entitlements.service';
import { LOGO_MAX_SIDE, isSafeLogoImage } from '../../common/pdf/safe-logo';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /**
   * List companies available to the user, or all companies if managing
   */
  async findAll(tenantId: string, userId: string, hasManagePermission: boolean) {
    if (hasManagePermission) {
      return this.prisma.company.findMany({
        where: { tenantId },
        include: {
          _count: {
            select: { memberships: true },
          },
        },
        orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
      });
    }

    // Otherwise, restrict strictly to companies where the user has an active membership
    const memberships = await this.prisma.membership.findMany({
      where: {
        tenantId,
        userId,
        isActive: true,
      },
      include: {
        company: {
          include: {
            _count: {
              select: { memberships: true },
            },
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { company: { code: 'asc' } }],
    });

    return memberships.map((m) => m.company);
  }

  /**
   * Find specific company with tenant verification
   */
  async findById(tenantId: string, id: string, userId: string, canReadAll: boolean): Promise<CompanyProfileDto & { _count: { memberships: number } }> {
    const company = await this.prisma.company.findFirst({
      where: { id, tenantId },
      include: {
        _count: {
          select: { memberships: true },
        },
        logo: { select: { updatedAt: true } },
      },
    });

    if (!company || !(canReadAll || (await this.isMember(tenantId, id, userId)))) {
      throw new NotFoundException('Company not found');
    }

    return { ...toProfile(company, company.logo?.updatedAt ?? null), _count: company._count };
  }

  /** Users read the profile of companies they belong to; system administrators and holders of companies.manage read all of the tenant. */
  async isMember(tenantId: string, companyId: string, userId: string): Promise<boolean> {
    const m = await this.prisma.membership.findFirst({ where: { tenantId, companyId, userId, isActive: true }, select: { id: true } });
    return Boolean(m);
  }

  /**
   * Create new company and assign actor as company-admin
   */
  async create(tenantId: string, dto: CreateCompanyDto, actorId: string, actorIsSystemAdmin = false) {
    const codeClean = dto.code.trim().toUpperCase();

    // Check duplicate code
    const existing = await this.prisma.company.findUnique({
      where: {
        tenantId_code: { tenantId, code: codeClean },
      },
    });

    if (existing) {
      throw new ConflictException(`Company code '${codeClean}' is already in use`);
    }

    const companyAdminRole = await this.prisma.role.findFirst({
      where: { tenantId, code: 'company-admin' },
    });
    // A system administrator (in the company they act from) stays one in the company they create: system-admin is held per company
    const systemAdminRole = actorIsSystemAdmin
      ? await this.prisma.role.findFirst({ where: { tenantId, code: 'system-admin' } })
      : null;

    const newCompany = await this.prisma.$transaction(async (tx) => {
      // Licensed company limit, checked under a lock in the same transaction as the insert
      await this.entitlements.assertWithinUsageLimit(tx, 'maxCompanies');
      const company = await tx.company.create({
        data: {
          tenantId,
          code: codeClean,
          name: dto.name.trim(),
          currency: (dto.currency || 'IDR').toUpperCase(),
          country: (dto.country || 'ID').toUpperCase(),
          isDefault: false,
          isActive: true,
        },
      });

      // Automatically enroll actor into the new company
      const membership = await tx.membership.create({
        data: {
          tenantId,
          userId: actorId,
          companyId: company.id,
          isDefault: false,
          isActive: true,
        },
      });

      // Assign company-admin role if role exists
      if (companyAdminRole) {
        await tx.membershipRole.create({
          data: {
            membershipId: membership.id,
            roleId: companyAdminRole.id,
          },
        });
      }
      if (systemAdminRole) {
        await tx.membershipRole.create({ data: { membershipId: membership.id, roleId: systemAdminRole.id } });
      }

      return company;
    });

    await this.auditService.log({
      tenantId,
      companyId: newCompany.id,
      userId: actorId,
      action: 'COMPANY_CREATED',
      entity: 'Company',
      entityId: newCompany.id,
      payload: { code: newCompany.code, name: newCompany.name },
    });

    return newCompany;
  }

  /**
   * Update company details
   */
  async update(tenantId: string, id: string, dto: UpdateCompanyDto, actorId: string) {
    const company = await this.prisma.company.findFirst({
      where: { id, tenantId },
    });

    if (!company) {
      throw new NotFoundException('Company not found');
    }

    const updateData: Prisma.CompanyUpdateInput = {};
    if (dto.name) updateData.name = dto.name.trim();
    if (dto.currency) updateData.currency = dto.currency.toUpperCase();
    if (dto.country) updateData.country = dto.country.toUpperCase();
    if (typeof dto.isActive === 'boolean') updateData.isActive = dto.isActive;
    for (const key of TEXT_FIELDS) {
      if (dto[key] !== undefined) updateData[key] = dto[key]?.trim() || null;
    }
    if (dto.email !== undefined) updateData.email = dto.email?.trim().toLowerCase() || null;
    if (dto.pkpSince !== undefined) updateData.pkpSince = dto.pkpSince ? new Date(dto.pkpSince) : null;

    // Tax identity is validated as a whole; stored values fill in the fields the request leaves out
    if (dto.npwp !== undefined || dto.nitku !== undefined || dto.isPkp !== undefined) {
      const tax = validateTaxIdentity({
        taxIdType: 'NPWP',
        taxIdNumber: dto.npwp !== undefined ? dto.npwp : company.npwp,
        nitku: dto.nitku !== undefined ? dto.nitku : company.nitku,
        isPkp: dto.isPkp ?? company.isPkp,
      });
      if (!tax.ok) throw new BadRequestException(tax.field === 'isPkp' ? 'A PKP company must have an NPWP' : tax.error);
      updateData.npwp = tax.value.taxIdNumber;
      updateData.nitku = tax.value.nitku;
      updateData.isPkp = tax.value.isPkp;
    }

    const reactivating = dto.isActive === true && !company.isActive;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (reactivating) await this.entitlements.assertWithinUsageLimit(tx, 'maxCompanies');
      const saved = await tx.company.update({ where: { id }, data: updateData });
      // The tax identity (NPWP, NITKU, PKP) prints on every tax document: what it was and what it became is kept, in the same transaction
      await this.auditService.logIn(tx, {
        tenantId,
        companyId: id,
        userId: actorId,
        action: 'COMPANY_UPDATED',
        entity: 'Company',
        entityId: id,
        payload: {
          updatedFields: providedFields(dto),
          ...changesOf(company as unknown as Record<string, unknown>, saved as unknown as Record<string, unknown>, ['name', 'currency', 'country', 'isActive', 'npwp', 'nitku', 'isPkp', 'pkpSince', 'email', ...TEXT_FIELDS]),
        },
      });
      return saved;
    });

    const logo = await this.prisma.companyLogo.findUnique({ where: { companyId: id }, select: { updatedAt: true } });
    return toProfile(updated, logo?.updatedAt ?? null);
  }

  // -------------------------------------------------------------
  // LOGO (PNG/JPEG; the type comes from the file signature, never from the client)
  // -------------------------------------------------------------

  async setLogo(tenantId: string, id: string, body: unknown, actorId: string) {
    await this.assertCompany(tenantId, id);
    if (!Buffer.isBuffer(body) || body.length === 0) throw new BadRequestException('Upload the logo as a PNG or JPEG image');
    if (body.length > COMPANY_LOGO_MAX_BYTES) throw new BadRequestException('The logo can be at most 256 KB');
    const mimeType = imageType(body);
    if (!mimeType) throw new BadRequestException('The logo must be a PNG or JPEG image');
    if (!isSafeLogoImage(body)) throw new BadRequestException(`The logo is not a valid image or is larger than ${LOGO_MAX_SIDE} x ${LOGO_MAX_SIDE} pixels`);

    const logo = await this.prisma.companyLogo.upsert({
      where: { companyId: id },
      create: { companyId: id, tenantId, mimeType, data: body },
      update: { mimeType, data: body },
      select: { updatedAt: true },
    });
    await this.auditService.log({
      tenantId,
      companyId: id,
      userId: actorId,
      action: 'COMPANY_LOGO_UPDATED',
      entity: 'Company',
      entityId: id,
      payload: { mimeType, bytes: body.length },
    });
    return { logoUpdatedAt: logo.updatedAt.toISOString() };
  }

  async removeLogo(tenantId: string, id: string, actorId: string) {
    await this.assertCompany(tenantId, id);
    const { count } = await this.prisma.companyLogo.deleteMany({ where: { companyId: id, tenantId } });
    if (count) {
      await this.auditService.log({ tenantId, companyId: id, userId: actorId, action: 'COMPANY_LOGO_REMOVED', entity: 'Company', entityId: id });
    }
    return { logoUpdatedAt: null };
  }

  async getLogo(tenantId: string, id: string, userId: string, canReadAll: boolean) {
    if (!(canReadAll || (await this.isMember(tenantId, id, userId)))) throw new NotFoundException('Logo not found');
    const logo = await this.prisma.companyLogo.findFirst({ where: { companyId: id, tenantId } });
    if (!logo) throw new NotFoundException('Logo not found');
    return logo;
  }

  private async assertCompany(tenantId: string, id: string) {
    const company = await this.prisma.company.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!company) throw new NotFoundException('Company not found');
  }
}

const TEXT_FIELDS = ['legalName', 'street', 'street2', 'city', 'province', 'postalCode', 'phone', 'website', 'receiptHeader', 'receiptFooter'] as const;

/** PNG and JPEG file signatures; anything else (SVG, GIF, HTML…) is rejected. */
function imageType(buf: Buffer): 'image/png' | 'image/jpeg' | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

export function toProfile(c: Company, logoUpdatedAt: Date | null): CompanyProfileDto {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    legalName: c.legalName,
    currency: c.currency,
    country: c.country,
    isActive: c.isActive,
    isDefault: c.isDefault,
    npwp: c.npwp,
    nitku: c.nitku,
    isPkp: c.isPkp,
    pkpSince: c.pkpSince ? c.pkpSince.toISOString().slice(0, 10) : null,
    street: c.street,
    street2: c.street2,
    city: c.city,
    province: c.province,
    postalCode: c.postalCode,
    phone: c.phone,
    email: c.email,
    website: c.website,
    receiptHeader: c.receiptHeader,
    receiptFooter: c.receiptFooter,
    logoUpdatedAt: logoUpdatedAt ? logoUpdatedAt.toISOString() : null,
  };
}
