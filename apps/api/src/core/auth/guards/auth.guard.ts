import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

export const SESSION_COOKIE_NAME = 'nusa_session';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();

    // 1. Extract token from HttpOnly cookie or Authorization Bearer header
    let token: string | undefined = request.cookies?.[SESSION_COOKIE_NAME];
    if (!token && request.headers.authorization) {
      const parts = request.headers.authorization.split(' ');
      if (parts.length === 2 && /^Bearer$/i.test(parts[0])) {
        token = parts[1];
      }
    }

    if (!token) {
      throw new UnauthorizedException('Session not found or expired');
    }

    // 2. Hash token for constant-time lookup
    const tokenHash = createHash('sha256').update(token).digest('hex');

    // 3. Find active session
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              // a deactivated company is out of reach for its members, like a deactivated membership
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
        },
        tenant: true,
      },
    });

    if (!session || !session.user || !session.user.isActive || !session.tenant.isActive) {
      throw new UnauthorizedException('Invalid session');
    }

    // Check expiration
    if (session.expiresAt <= new Date()) {
      try {
        await this.prisma.session.delete({ where: { id: session.id } });
      } catch {}
      throw new UnauthorizedException('Your session has expired, please sign in again');
    }

    const user = session.user;

    // Determine active company
    let activeCompanyId = session.activeCompanyId;
    let activeMembership = user.memberships.find((m) => m.companyId === activeCompanyId);

    if (!activeMembership && user.memberships.length > 0) {
      activeMembership = user.memberships.find((m) => m.isDefault) || user.memberships[0]!;
      activeCompanyId = activeMembership.companyId;

      // Update session with valid active company
      await this.prisma.session.update({
        where: { id: session.id },
        data: { activeCompanyId },
      });
    }

    // Extract roles and permissions for active company
    const roleCodes = new Set<string>();
    const permissionCodes = new Set<string>();

    if (activeMembership) {
      for (const mr of activeMembership.roles) {
        roleCodes.add(mr.role.code);
        for (const rp of mr.role.permissions) {
          permissionCodes.add(rp.permission.code);
        }
      }
    }

    // Roles are those of the ACTIVE company only. `system-admin` bypasses every permission check, so holding it in one
    // company must not carry into another company where the user is an ordinary employee.

    // Attach to request
    request.user = {
      id: user.id,
      // Controllers consume the TenantContext contract, which names the actor `userId`
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      isActive: user.isActive,
      tenantId: user.tenantId,
      activeCompanyId: activeCompanyId || '',
      roles: Array.from(roleCodes),
      permissions: Array.from(permissionCodes),
    };
    request.tenantId = user.tenantId;
    request.companyId = activeCompanyId;
    request.sessionToken = token;
    request.sessionId = session.id;

    return true;
  }
}
