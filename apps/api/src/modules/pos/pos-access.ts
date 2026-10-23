import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { POS_MODULE_ID } from './pos.constants';

export interface PosActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
  /** Session permissions, for rules that depend on ownership (e.g. selling in another cashier's session). */
  can: (permission: string) => boolean;
}

export function posActor(user: AuthenticatedRequestUser): PosActor {
  if (!user?.activeCompanyId) throw new BadRequestException('Konteks perusahaan aktif tidak ditemukan dalam sesi login Anda.');
  const permissions = new Set(user.permissions ?? []);
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null, can: (p) => permissions.has(p) };
}

/** Rejects every POS request while the module is not installed for the tenant. Runs after AuthGuard. */
@Injectable()
export class PosActiveGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    if (!user) throw new ForbiddenException('Akses ditolak: Autentikasi diperlukan');
    const inst = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId: POS_MODULE_ID } },
      select: { status: true },
    });
    if (inst?.status !== 'INSTALLED') throw new ForbiddenException('Modul Point of Sale belum dipasang atau sedang dinonaktifkan pada tenant ini.');
    return true;
  }
}
