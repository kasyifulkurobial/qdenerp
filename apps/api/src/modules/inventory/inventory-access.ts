import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { StockOperationType } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { INVENTORY_MODULE_ID, OPERATION_PERMISSIONS, OperationAction } from './inventory.constants';
import type { InventoryActor } from './stock-operations.service';

export type { InventoryActor };

/** Rejects every inventory request while the module is not installed for the tenant. Runs after AuthGuard. */
@Injectable()
export class InventoryActiveGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    if (!user) throw new ForbiddenException('Access denied: authentication required');
    const installation = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId: INVENTORY_MODULE_ID } },
      select: { status: true },
    });
    if (installation?.status !== 'INSTALLED') {
      throw new ForbiddenException('The Inventory module is not installed or is disabled for this tenant.');
    }
    return true;
  }
}

export function toActor(user: AuthenticatedRequestUser): InventoryActor {
  if (!user?.activeCompanyId) {
    throw new BadRequestException('No active company was found in your session.');
  }
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

/** Per-operation-type permission check (the decorator-based guard cannot see the record type). */
export function assertOperationPermission(user: AuthenticatedRequestUser, type: StockOperationType, action: OperationAction): void {
  if (user.roles?.includes('system-admin')) return;
  const required = OPERATION_PERMISSIONS[type][action];
  if (!user.permissions?.includes(required)) {
    throw new ForbiddenException(`Access denied: you do not have the permission [${required}]`);
  }
}

export { CostVisibilityInterceptor, CostVisibility, canSeeInventoryCosts } from '../../common/cost-visibility.interceptor';
