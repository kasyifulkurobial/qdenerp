import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../licensing/entitlements.service';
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
  async findById(tenantId: string, id: string) {
    const company = await this.prisma.company.findFirst({
      where: { id, tenantId },
      include: {
        _count: {
          select: { memberships: true },
        },
      },
    });

    if (!company) {
      throw new NotFoundException('Entitas perusahaan tidak ditemukan');
    }

    return company;
  }

  /**
   * Create new company and assign actor as company-admin
   */
  async create(tenantId: string, dto: CreateCompanyDto, actorId: string) {
    const codeClean = dto.code.trim().toUpperCase();

    // Check duplicate code
    const existing = await this.prisma.company.findUnique({
      where: {
        tenantId_code: { tenantId, code: codeClean },
      },
    });

    if (existing) {
      throw new ConflictException(`Kode perusahaan '${codeClean}' sudah digunakan`);
    }

    const companyAdminRole = await this.prisma.role.findFirst({
      where: { tenantId, code: 'company-admin' },
    });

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
      throw new NotFoundException('Entitas perusahaan tidak ditemukan');
    }

    const updateData: any = {};
    if (dto.name) updateData.name = dto.name.trim();
    if (dto.currency) updateData.currency = dto.currency.toUpperCase();
    if (dto.country) updateData.country = dto.country.toUpperCase();
    if (typeof dto.isActive === 'boolean') updateData.isActive = dto.isActive;

    const reactivating = dto.isActive === true && !company.isActive;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (reactivating) await this.entitlements.assertWithinUsageLimit(tx, 'maxCompanies');
      return tx.company.update({ where: { id }, data: updateData });
    });

    await this.auditService.log({
      tenantId,
      companyId: id,
      userId: actorId,
      action: 'COMPANY_UPDATED',
      entity: 'Company',
      entityId: id,
      payload: dto,
    });

    return updated;
  }
}
