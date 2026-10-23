import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { randomBytes, createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../licensing/entitlements.service';
import { PasswordUtil } from './utils/password.util';
import { LoginDto } from './dto/login.dto';
import { AuthSessionResponse } from '@nusa-erp/core-manifest';

interface RateLimitRecord {
  attempts: number;
  blockedUntil?: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // In-memory rate limiter for login protection
  private readonly rateLimits = new Map<string, RateLimitRecord>();
  private static readonly MAX_ATTEMPTS = 5;
  private static readonly BLOCK_DURATION_MS = 60_000; // 1 minute lockout

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  private checkRateLimit(key: string) {
    const now = Date.now();
    const record = this.rateLimits.get(key);

    if (record) {
      if (record.blockedUntil && record.blockedUntil > now) {
        const remainingSec = Math.ceil((record.blockedUntil - now) / 1000);
        throw new BadRequestException(
          `Terlalu banyak percobaan gagal. Silakan coba lagi dalam ${remainingSec} detik.`,
        );
      }

      // Reset block if window passed
      if (record.blockedUntil && record.blockedUntil <= now) {
        this.rateLimits.delete(key);
      }
    }
  }

  private registerFailedAttempt(key: string) {
    const record = this.rateLimits.get(key) || { attempts: 0 };
    record.attempts += 1;

    if (record.attempts >= AuthService.MAX_ATTEMPTS) {
      record.blockedUntil = Date.now() + AuthService.BLOCK_DURATION_MS;
    }

    this.rateLimits.set(key, record);
  }

  private clearRateLimit(key: string) {
    this.rateLimits.delete(key);
  }

  /**
   * Authenticate user with email and password
   */
  async login(
    dto: LoginDto,
    meta: { ipAddress?: string; userAgent?: string },
  ): Promise<{ token: string; session: AuthSessionResponse }> {
    const rateLimitKey = `${meta.ipAddress || 'unknown'}:${dto.email.toLowerCase()}`;
    this.checkRateLimit(rateLimitKey);

    // Find user across all tenants or default tenant
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email.toLowerCase() },
      include: {
        tenant: true,
        memberships: {
          where: { isActive: true },
          include: {
            company: true,
            roles: {
              include: {
                role: {
                  include: {
                    permissions: {
                      include: {
                        permission: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !PasswordUtil.verify(dto.password, user.passwordHash)) {
      this.registerFailedAttempt(rateLimitKey);

      if (user) {
        await this.auditService.log({
          tenantId: user.tenantId,
          userId: user.id,
          action: 'AUTH_LOGIN_FAILED',
          entity: 'User',
          entityId: user.id,
          payload: { email: dto.email, reason: 'Invalid password' },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }

      throw new UnauthorizedException('Email atau password salah');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Akun Anda telah dinonaktifkan. Hubungi administrator.');
    }

    if (!user.tenant.isActive) {
      throw new UnauthorizedException('Tenant sistem sedang dinonaktifkan');
    }

    if (user.memberships.length === 0) {
      throw new UnauthorizedException('Pengguna tidak memiliki akses ke entitas perusahaan manapun');
    }

    this.clearRateLimit(rateLimitKey);

    // Determine initial active company
    const defaultMembership =
      user.memberships.find((m) => m.isDefault) || user.memberships[0]!;
    const activeCompanyId = defaultMembership.companyId;

    // Generate secure random session token
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    // Session duration: 7 days
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    // Save session in database
    await this.prisma.session.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        activeCompanyId,
        tokenHash,
        ipAddress: meta.ipAddress || null,
        userAgent: meta.userAgent || null,
        expiresAt,
      },
    });

    // Update last login
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    // Audit log
    await this.auditService.log({
      tenantId: user.tenantId,
      companyId: activeCompanyId,
      userId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entity: 'Session',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const sessionData = await this.getMe(user.id, activeCompanyId);
    return { token: rawToken, session: sessionData };
  }

  /**
   * Terminate active session
   */
  async logout(sessionToken: string, userId?: string, tenantId?: string): Promise<void> {
    if (!sessionToken) return;

    try {
      const tokenHash = createHash('sha256').update(sessionToken).digest('hex');
      const session = await this.prisma.session.findUnique({
        where: { tokenHash },
      });

      if (session) {
        await this.prisma.session.delete({ where: { id: session.id } });

        await this.auditService.log({
          tenantId: session.tenantId,
          companyId: session.activeCompanyId,
          userId: session.userId,
          action: 'AUTH_LOGOUT',
          entity: 'Session',
          entityId: session.id,
        });
      }
    } catch (err: any) {
      this.logger.warn(`Error during logout: ${err.message}`);
    }
  }

  /**
   * Get authenticated profile, active company context, memberships, and aggregated permissions
   */
  async getMe(userId: string, activeCompanyId?: string): Promise<AuthSessionResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        tenant: true,
        memberships: {
          where: { isActive: true },
          include: {
            company: true,
            roles: {
              include: {
                role: {
                  include: {
                    permissions: {
                      include: {
                        permission: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Pengguna tidak ditemukan atau tidak aktif');
    }

    if (user.memberships.length === 0) {
      throw new ForbiddenException('Pengguna tidak memiliki keanggotaan perusahaan aktif');
    }

    // Resolve active company
    let targetCompanyId = activeCompanyId;
    let targetMembership = user.memberships.find((m) => m.companyId === targetCompanyId);

    if (!targetMembership) {
      targetMembership = user.memberships.find((m) => m.isDefault) || user.memberships[0]!;
      targetCompanyId = targetMembership.companyId;
    }

    // Aggregate roles and permissions for active company
    const activeRoles = new Set<string>();
    const activePermissions = new Set<string>();

    for (const mr of targetMembership.roles) {
      activeRoles.add(mr.role.code);
      for (const rp of mr.role.permissions) {
        activePermissions.add(rp.permission.code);
      }
    }

    // Global system admin check
    const isSystemAdmin = user.memberships.some((m) =>
      m.roles.some((r) => r.role.code === 'system-admin'),
    );
    if (isSystemAdmin) {
      activeRoles.add('system-admin');
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        isActive: user.isActive,
        tenantId: user.tenantId,
        lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      },
      tenant: {
        id: user.tenant.id,
        slug: user.tenant.slug,
        name: user.tenant.name,
        isActive: user.tenant.isActive,
        // Effective edition from the verified license; the tenant column is not an authorization source
        edition: (await this.entitlements.getEffectiveEdition()) === 'ENTERPRISE' ? 'enterprise' : 'community',
      },
      activeCompany: {
        id: targetMembership.company.id,
        tenantId: targetMembership.company.tenantId,
        code: targetMembership.company.code,
        name: targetMembership.company.name,
        currency: targetMembership.company.currency,
        country: targetMembership.company.country,
        isDefault: targetMembership.company.isDefault,
      },
      companies: user.memberships.map((m) => ({
        id: m.id,
        companyId: m.company.id,
        companyName: m.company.name,
        companyCode: m.company.code,
        currency: m.company.currency,
        country: m.company.country,
        isDefault: m.isDefault,
        roles: m.roles.map((r) => ({
          id: r.role.id,
          code: r.role.code,
          name: r.role.name,
        })),
      })),
      roles: Array.from(activeRoles),
      permissions: Array.from(activePermissions),
    };
  }

  /**
   * Switch the active company within the authenticated user's session
   */
  async switchCompany(
    userId: string,
    sessionId: string,
    targetCompanyId: string,
  ): Promise<AuthSessionResponse> {
    // Validate target company membership
    const membership = await this.prisma.membership.findFirst({
      where: {
        userId,
        companyId: targetCompanyId,
        isActive: true,
      },
      include: {
        company: true,
      },
    });

    if (!membership) {
      throw new ForbiddenException('Anda tidak memiliki izin atau keanggotaan di perusahaan ini');
    }

    // Update active company in session
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { activeCompanyId: targetCompanyId },
    });

    await this.auditService.log({
      tenantId: membership.tenantId,
      companyId: targetCompanyId,
      userId,
      action: 'COMPANY_SWITCHED',
      entity: 'Company',
      entityId: targetCompanyId,
      payload: { companyCode: membership.company.code, companyName: membership.company.name },
    });

    return this.getMe(userId, targetCompanyId);
  }
}
