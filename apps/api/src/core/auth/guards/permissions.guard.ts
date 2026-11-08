import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const anyOf = this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // If no specific permissions are decorated, allow authenticated access
    if ((!requiredPermissions || requiredPermissions.length === 0) && (!anyOf || anyOf.length === 0)) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();

    if (!user) {
      throw new ForbiddenException('Access denied: authentication required');
    }

    // System administrators bypass all permission checks
    if (user.roles?.includes('system-admin')) {
      return true;
    }

    const userPermissions: string[] = user.permissions || [];
    const hasAll = (requiredPermissions ?? []).every((perm) =>
      userPermissions.includes(perm),
    );

    if (!hasAll) {
      const missing = (requiredPermissions ?? []).filter((p) => !userPermissions.includes(p));
      throw new ForbiddenException(
        `Access denied: you lack the permission [${missing.join(', ')}]`,
      );
    }

    if (anyOf && anyOf.length > 0 && !anyOf.some((p) => userPermissions.includes(p))) {
      throw new ForbiddenException(
        `Access denied: you need one of the permissions [${anyOf.join(', ')}]`,
      );
    }

    return true;
  }
}
