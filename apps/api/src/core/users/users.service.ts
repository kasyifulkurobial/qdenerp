import { changesOf } from '../audit/audit.service';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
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
   * `users.manage` is not enough to hand out or take over the most powerful role: `system-admin` bypasses every permission
   * check. Only a system administrator may grant it, and only a system administrator may change a user who holds it
   * (password, activation, roles); otherwise a company administrator could promote themselves or reset the admin's password.
   */
  private assertMayGrantRoles(roleCodes: string[] | undefined, actorIsSystemAdmin: boolean) {
    if (!actorIsSystemAdmin && roleCodes?.includes('system-admin')) {
      throw new ForbiddenException('Only a system administrator can grant the system-admin role');
    }
  }

  private async assertMayModifyUser(tenantId: string, userId: string, actorIsSystemAdmin: boolean) {
    if (actorIsSystemAdmin) return;
    const holdsAdminRole = await this.prisma.membershipRole.findFirst({
      where: { role: { tenantId, code: 'system-admin' }, membership: { tenantId, userId } },
      select: { membershipId: true },
    });
    if (holdsAdminRole) {
      throw new ForbiddenException('Only a system administrator can change a system administrator');
    }
  }

  /**
   * A company administrator manages the users of the companies they administer, not of the whole tenant: the companies where the actor
   * holds an active membership whose role carries users.manage. A user outside those companies is out of reach, and so is a company
   * the actor does not administer.
   */
  private async administeredCompanyIds(tenantId: string, actorId: string): Promise<Set<string>> {
    const rows = await this.prisma.membership.findMany({
      where: {
        tenantId,
        userId: actorId,
        isActive: true,
        roles: { some: { role: { permissions: { some: { permission: { code: 'users.manage' } } } } } },
      },
      select: { companyId: true },
    });
    return new Set(rows.map((r) => r.companyId));
  }

  private async assertMayManageCompanies(tenantId: string, actorId: string, companyIds: string[], actorIsSystemAdmin: boolean) {
    if (actorIsSystemAdmin) return;
    const mine = await this.administeredCompanyIds(tenantId, actorId);
    if (companyIds.some((id) => !mine.has(id))) throw new ForbiddenException('You can only manage users of the companies you administer');
  }

  /** The target has to belong to a company the actor administers (or to none yet, which only a system administrator may touch) */
  private async assertMayReachUser(tenantId: string, actorId: string, userId: string, actorIsSystemAdmin: boolean) {
    if (actorIsSystemAdmin || actorId === userId) return;
    const mine = await this.administeredCompanyIds(tenantId, actorId);
    const shared = await this.prisma.membership.findFirst({ where: { tenantId, userId, isActive: true, companyId: { in: Array.from(mine) } }, select: { id: true } });
    if (!shared) throw new ForbiddenException('You can only manage users of the companies you administer');
  }

  /**
   * A password and the active flag belong to the person, not to one company: changing them reaches every company the user works in.
   * So they are only changed by an administrator of every company the user has an active membership in (or a system administrator).
   */
  private async assertMayChangeAccount(tenantId: string, actorId: string, userId: string, actorIsSystemAdmin: boolean) {
    if (actorIsSystemAdmin) return;
    const mine = await this.administeredCompanyIds(tenantId, actorId);
    const memberships = await this.prisma.membership.findMany({ where: { tenantId, userId, isActive: true }, select: { companyId: true } });
    if (memberships.some((m) => !mine.has(m.companyId))) {
      throw new ForbiddenException('This user also works in a company you do not administer: only a system administrator can change their password or deactivate them');
    }
  }

  /** The companies the actor is an active member of: a user list shows the people of those companies only */
  private async memberCompanyIds(tenantId: string, actorId: string): Promise<string[]> {
    const rows = await this.prisma.membership.findMany({ where: { tenantId, userId: actorId, isActive: true }, select: { companyId: true } });
    return rows.map((r) => r.companyId);
  }

  /**
   * List all users within the authorized tenant
   */
  async findAll(tenantId: string, viewer?: { actorId: string; isSystemAdmin: boolean }) {
    // A viewer who is not a system administrator sees the people of their own companies, with the memberships in those companies
    const visible = viewer && !viewer.isSystemAdmin ? await this.memberCompanyIds(tenantId, viewer.actorId) : null;
    const users = await this.prisma.user.findMany({
      where: { tenantId, ...(visible ? { memberships: { some: { companyId: { in: visible } } } } : {}) },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          ...(visible ? { where: { companyId: { in: visible } } } : {}),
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
  async findById(tenantId: string, id: string, viewer?: { actorId: string; isSystemAdmin: boolean }) {
    const visible = viewer && !viewer.isSystemAdmin ? await this.memberCompanyIds(tenantId, viewer.actorId) : null;
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId, ...(visible ? { memberships: { some: { companyId: { in: visible } } } } : {}) },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          ...(visible ? { where: { companyId: { in: visible } } } : {}),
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
      throw new NotFoundException('User not found');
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
  async create(tenantId: string, dto: CreateUserDto, actorId: string, actorIsSystemAdmin = false) {
    this.assertMayGrantRoles(dto.roleCodes, actorIsSystemAdmin);
    await this.assertMayManageCompanies(tenantId, actorId, dto.companyIds, actorIsSystemAdmin);
    const emailLower = dto.email.trim().toLowerCase();

    // Check duplicate
    const existing = await this.prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId, email: emailLower },
      },
    });

    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    // Verify companies belong to tenant
    const companies = await this.prisma.company.findMany({
      where: {
        tenantId,
        id: { in: dto.companyIds },
      },
    });

    if (companies.length === 0) {
      throw new BadRequestException('Select at least one valid company');
    }

    // Find requested roles in tenant
    const roles = await this.prisma.role.findMany({
      where: {
        tenantId,
        code: { in: dto.roleCodes },
      },
    });

    if (roles.length === 0) {
      throw new BadRequestException('Select at least one valid role');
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
  async update(tenantId: string, id: string, dto: UpdateUserDto, actorId: string, actorIsSystemAdmin = false) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    await this.assertMayModifyUser(tenantId, id, actorIsSystemAdmin);
    await this.assertMayReachUser(tenantId, actorId, id, actorIsSystemAdmin);
    if (dto.password || typeof dto.isActive === 'boolean') await this.assertMayChangeAccount(tenantId, actorId, id, actorIsSystemAdmin);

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
      const saved = await tx.user.update({ where: { id }, data: updateData });
      // A new password or a deactivation ends every open session of the user: a stolen token must not outlive a reset
      if (dto.password || dto.isActive === false) await tx.session.deleteMany({ where: { tenantId, userId: id } });
      // A deactivation, a reactivation and a password reset are security events: traced in the same transaction, with the old values
      await this.auditService.logIn(tx, {
        tenantId,
        userId: actorId,
        action: 'USER_UPDATED',
        entity: 'User',
        entityId: id,
        payload: {
          ...changesOf({ fullName: user.fullName, isActive: user.isActive }, { fullName: updateData.fullName, isActive: updateData.isActive }, ['fullName', 'isActive']),
          passwordChanged: Boolean(dto.password),
        },
      });
      return saved;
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
    actorIsSystemAdmin = false,
  ) {
    this.assertMayGrantRoles(dto.roleCodes, actorIsSystemAdmin);
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    await this.assertMayModifyUser(tenantId, userId, actorIsSystemAdmin);
    await this.assertMayManageCompanies(tenantId, actorId, [dto.companyId], actorIsSystemAdmin);
    // A user of another company cannot be pulled into an administered one (that would make them reachable for a password reset)
    await this.assertMayReachUser(tenantId, actorId, userId, actorIsSystemAdmin);

    const company = await this.prisma.company.findFirst({
      where: { id: dto.companyId, tenantId },
    });

    if (!company) {
      throw new NotFoundException('Company not found');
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

      // The roles being replaced are kept for the audit row: it must say from what to what
      const previousRoleCodes = (await tx.membershipRole.findMany({ where: { membershipId: membership.id }, select: { role: { select: { code: true } } } })).map((r) => r.role.code).sort();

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

      // In the same transaction as the change: a role grant never commits without its trace
      await this.auditService.logIn(tx, {
        tenantId,
        companyId: dto.companyId,
        userId: actorId,
        action: 'ROLE_ASSIGNED',
        entity: 'Membership',
        entityId: userId,
        payload: { companyId: dto.companyId, roleCodes: dto.roleCodes, previousRoleCodes },
      });
    });

    return this.findById(tenantId, userId);
  }
}
