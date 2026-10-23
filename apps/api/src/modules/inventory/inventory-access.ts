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

/** Rejects every inventory request while the module is not installed for the tenant. Runs after AuthGuard. */
@Injectable()
export class InventoryActiveGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    if (!user) throw new ForbiddenException('Akses ditolak: Autentikasi diperlukan');
    const installation = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId: INVENTORY_MODULE_ID } },
      select: { status: true },
    });
    if (installation?.status !== 'INSTALLED') {
      throw new ForbiddenException('Modul Inventory belum dipasang atau sedang dinonaktifkan pada tenant ini.');
    }
    return true;
  }
}

export function toActor(user: AuthenticatedRequestUser): InventoryActor {
  if (!user?.activeCompanyId) {
    throw new BadRequestException('Konteks perusahaan aktif tidak ditemukan dalam sesi login Anda.');
  }
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

/** Per-operation-type permission check (the decorator-based guard cannot see the record type). */
export function assertOperationPermission(user: AuthenticatedRequestUser, type: StockOperationType, action: OperationAction): void {
  if (user.roles?.includes('system-admin')) return;
  const required = OPERATION_PERMISSIONS[type][action];
  if (!user.permissions?.includes(required)) {
    throw new ForbiddenException(`Akses ditolak: Anda tidak memiliki izin [${required}]`);
  }
}
