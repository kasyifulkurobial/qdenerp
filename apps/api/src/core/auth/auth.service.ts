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
  private static readonly ACCOUNT_MAX_FAILURES = 10;
  /** Failures of one account from any address: far above what one source can reach, so a stranger cannot lock the owner out alone */
  private static readonly ACCOUNT_MAX_FAILURES_ANY_SOURCE = 50;
  private static readonly ACCOUNT_WINDOW_MS = 15 * 60_000;
  private static dummyPasswordHash: string | null = null;

  private static dummyHash(): string {
    return (AuthService.dummyPasswordHash ??= PasswordUtil.hash('not-a-real-password'));
  }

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
          `Too many failed attempts. Try again in ${remainingSec} seconds.`,
        );
      }

      // Reset block if window passed
      if (record.blockedUntil && record.blockedUntil <= now) {
        this.rateLimits.delete(key);
      }
    }
  }

  private registerFailedAttempt(key: string) {
    // Entries of attempts that never reached the limit are never read again: drop expired ones so the map cannot grow forever
    if (this.rateLimits.size > 1000) {
      const now = Date.now();
      for (const [k, r] of this.rateLimits) if (!r.blockedUntil || r.blockedUntil <= now) this.rateLimits.delete(k);
    }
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
          where: { isActive: true, company: { isActive: true } },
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

    // Per-account lockout from the audit trail (shared by every instance, survives a restart). A failure counts against the address
    // it came from (10) and, much higher, against the account as a whole (50): one stranger cannot lock the real owner out, and a
    // distributed attacker is still stopped. Only failures after the last successful sign-in count. The count, the password check
    // and the failure record run under one lock per account, so a burst of parallel attempts cannot all pass the count first.
    let passwordOk = false;
    if (user) {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'login:' + user.id}))`;
        const windowStart = new Date(Math.max(Date.now() - AuthService.ACCOUNT_WINDOW_MS, user.lastLoginAt?.getTime() ?? 0));
        const base = { tenantId: user.tenantId, action: 'AUTH_LOGIN_FAILED', entityId: user.id, timestamp: { gt: windowStart } };
        const [fromHere, anywhere] = await Promise.all([
          // a failure recorded without an address cannot be told apart, so it counts against every address
          tx.auditLog.count({ where: { ...base, OR: [{ ipAddress: meta.ipAddress ?? null }, { ipAddress: null }] } }),
          tx.auditLog.count({ where: base }),
        ]);
        if (fromHere >= AuthService.ACCOUNT_MAX_FAILURES || anywhere >= AuthService.ACCOUNT_MAX_FAILURES_ANY_SOURCE) return 'LOCKED' as const;
        const ok = PasswordUtil.verify(dto.password, user.passwordHash);
        if (!ok) {
          await tx.auditLog.create({
            data: {
              tenantId: user.tenantId,
              userId: user.id,
              action: 'AUTH_LOGIN_FAILED',
              entity: 'User',
              entityId: user.id,
              payload: { email: dto.email, reason: 'Invalid password' },
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
            },
          });
        }
        return ok ? ('OK' as const) : ('BAD' as const);
      }, { timeout: 20000 });
      if (outcome === 'LOCKED') throw new BadRequestException('Too many failed attempts for this account. Try again in a few minutes.');
      passwordOk = outcome === 'OK';
    } else {
      // Verify against a dummy hash when the email is unknown, so the response time does not reveal which emails exist
      PasswordUtil.verify(dto.password, AuthService.dummyHash());
    }

    if (!user || !passwordOk) {
      this.registerFailedAttempt(rateLimitKey);
      throw new UnauthorizedException('Incorrect email or password');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Your account has been deactivated. Contact your administrator.');
    }

    if (!user.tenant.isActive) {
      throw new UnauthorizedException('This tenant is currently deactivated');
    }

    if (user.memberships.length === 0) {
      throw new UnauthorizedException('The user has no access to any company');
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
          where: { isActive: true, company: { isActive: true } },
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
      throw new UnauthorizedException('User not found or inactive');
    }

    if (user.memberships.length === 0) {
      throw new ForbiddenException('The user has no active company membership');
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

    // `system-admin` counts only where it is held (the active company), never from another company's membership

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
        company: { isActive: true },
      },
      include: {
        company: true,
      },
    });

    if (!membership) {
      throw new ForbiddenException('You have no permission or membership in this company');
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
