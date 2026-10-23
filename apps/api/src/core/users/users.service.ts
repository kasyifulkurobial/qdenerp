import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../licensing/entitlements.service';
import { PasswordUtil } from '../auth/utils/password.util';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AssignMembershipDto } from './dto/assign-membership.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /**
   * List all users within the authorized tenant
   */
  async findAll(tenantId: string) {
    const users = await this.prisma.user.findMany({
      where: { tenantId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          select: {
            id: true,
            isDefault: true,
            isActive: true,
            company: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            roles: {
              select: {
                role: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map((u) => ({
      ...u,
      memberships: u.memberships.map((m) => ({
        id: m.id,
        companyId: m.company.id,
        companyCode: m.company.code,
        companyName: m.company.name,
        isDefault: m.isDefault,
        isActive: m.isActive,
        roles: m.roles.map((r) => r.role),
      })),
    }));
  }

  /**
   * Get specific user detail
   */
  async findById(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          select: {
            id: true,
            isDefault: true,
            isActive: true,
            company: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            roles: {
              select: {
                role: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('Pengguna tidak ditemukan');
    }

    return {
      ...user,
      memberships: user.memberships.map((m) => ({
        id: m.id,
        companyId: m.company.id,
        companyCode: m.company.code,
        companyName: m.company.name,
        isDefault: m.isDefault,
        isActive: m.isActive,
        roles: m.roles.map((r) => r.role),
      })),
    };
  }

  /**
   * Create new user and assign to companies
   */
  async create(tenantId: string, dto: CreateUserDto, actorId: string) {
    const emailLower = dto.email.trim().toLowerCase();

    // Check duplicate
    const existing = await this.prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId, email: emailLower },
      },
    });

    if (existing) {
      throw new ConflictException('Pengguna dengan email ini sudah terdaftar');
    }

    // Verify companies belong to tenant
    const companies = await this.prisma.company.findMany({
      where: {
        tenantId,
        id: { in: dto.companyIds },
      },
    });

    if (companies.length === 0) {
      throw new BadRequestException('Pilih setidaknya satu perusahaan yang valid');
    }

    // Find requested roles in tenant
    const roles = await this.prisma.role.findMany({
      where: {
        tenantId,
        code: { in: dto.roleCodes },
      },
    });

    if (roles.length === 0) {
      throw new BadRequestException('Pilih setidaknya satu role yang valid');
    }

    const passwordHash = PasswordUtil.hash(dto.password);

    // Create user in a single transaction
    const newUser = await this.prisma.$transaction(async (tx) => {
      // Licensed active-user limit, checked under a lock in the same transaction as the insert
      await this.entitlements.assertWithinUsageLimit(tx, 'maxActiveUsers');
      const user = await tx.user.create({
        data: {
          tenantId,
          email: emailLower,
          fullName: dto.fullName.trim(),
          passwordHash,
          avatarUrl: dto.avatarUrl || null,
          isActive: true,
        },
      });

      // Create memberships
      for (let i = 0; i < companies.length; i++) {
        const comp = companies[i]!;
        const membership = await tx.membership.create({
          data: {
            tenantId,
            userId: user.id,
            companyId: comp.id,
            isDefault: i === 0,
            isActive: true,
          },
        });

        // Assign roles to membership
        for (const role of roles) {
          await tx.membershipRole.create({
            data: {
              membershipId: membership.id,
              roleId: role.id,
            },
          });
        }
      }

      return user;
    });

    await this.auditService.log({
      tenantId,
      userId: actorId,
      action: 'USER_CREATED',
      entity: 'User',
      entityId: newUser.id,
      payload: {
        email: newUser.email,
        fullName: newUser.fullName,
        companyIds: dto.companyIds,
        roleCodes: dto.roleCodes,
      },
    });

    return this.findById(tenantId, newUser.id);
  }

  /**
   * Update existing user
   */
  async update(tenantId: string, id: string, dto: UpdateUserDto, actorId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId },
    });

    if (!user) {
      throw new NotFoundException('Pengguna tidak ditemukan');
    }

    const updateData: any = {};
    if (dto.fullName) updateData.fullName = dto.fullName.trim();
    if (typeof dto.isActive === 'boolean') updateData.isActive = dto.isActive;
    if (dto.avatarUrl !== undefined) updateData.avatarUrl = dto.avatarUrl;
    if (dto.password) {
      updateData.passwordHash = PasswordUtil.hash(dto.password);
    }

    const reactivating = dto.isActive === true && !user.isActive;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (reactivating) await this.entitlements.assertWithinUsageLimit(tx, 'maxActiveUsers');
      return tx.user.update({ where: { id }, data: updateData });
    });

    await this.auditService.log({
      tenantId,
      userId: actorId,
      action: 'USER_UPDATED',
      entity: 'User',
      entityId: id,
      payload: {
        fullName: dto.fullName,
        isActive: dto.isActive,
        passwordChanged: Boolean(dto.password),
      },
    });

    return this.findById(tenantId, updated.id);
  }

  /**
   * Assign or update user's membership and roles for a company
   */
  async assignMembership(
    tenantId: string,
    userId: string,
    dto: AssignMembershipDto,
    actorId: string,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
    });

    if (!user) {
      throw new NotFoundException('Pengguna tidak ditemukan');
    }

    const company = await this.prisma.company.findFirst({
      where: { id: dto.companyId, tenantId },
    });

    if (!company) {
      throw new NotFoundException('Perusahaan tidak ditemukan');
    }

    const roles = await this.prisma.role.findMany({
      where: {
        tenantId,
        code: { in: dto.roleCodes },
      },
    });

    await this.prisma.$transaction(async (tx) => {
      // Find or create membership
      let membership = await tx.membership.findUnique({
        where: {
          userId_companyId: { userId, companyId: dto.companyId },
        },
      });

      if (!membership) {
        membership = await tx.membership.create({
          data: {
            tenantId,
            userId,
            companyId: dto.companyId,
            isDefault: false,
            isActive: true,
          },
        });
      }

      // Delete existing role assignments
      await tx.membershipRole.deleteMany({
        where: { membershipId: membership.id },
      });

      // Insert new role assignments
      for (const role of roles) {
        await tx.membershipRole.create({
          data: {
            membershipId: membership.id,
            roleId: role.id,
          },
        });
      }
    });

    await this.auditService.log({
      tenantId,
      companyId: dto.companyId,
      userId: actorId,
      action: 'ROLE_ASSIGNED',
      entity: 'Membership',
      entityId: userId,
      payload: { companyId: dto.companyId, roleCodes: dto.roleCodes },
    });

    return this.findById(tenantId, userId);
  }
}
