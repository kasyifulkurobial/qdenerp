import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable, Type } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EntitlementsService } from '../licensing/entitlements.service';
import type { AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';

/** Request scope of a module action: always taken from the session, never from the client. */
export interface ModuleActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
  can: (permission: string) => boolean;
}

export function moduleActor(user: AuthenticatedRequestUser): ModuleActor {
  if (!user?.activeCompanyId) throw new BadRequestException('Konteks perusahaan aktif tidak ditemukan dalam sesi login Anda.');
  const permissions = new Set(user.permissions ?? []);
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null, can: (p) => permissions.has(p) };
}

/**
 * Guard class that rejects requests while `moduleId` is not installed for the tenant, or (enterprise modules) while
 * the verified license does not entitle it (runs after AuthGuard). An installed module that loses its entitlement
 * keeps its data; only access stops. One factory instead of a copy per module; Phase 10–13 modules keep their own
 * equivalent installation guards (all community edition).
 */
export function ModuleActiveGuard(moduleId: string, label: string): Type<CanActivate> {
  @Injectable()
  class Guard implements CanActivate {
    constructor(
      readonly prisma: PrismaService,
      readonly entitlements: EntitlementsService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
      const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
      if (!user) throw new ForbiddenException('Akses ditolak: Autentikasi diperlukan');
      const inst = await this.prisma.moduleInstallation.findUnique({
        where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId } },
        select: { status: true },
      });
      if (inst?.status !== 'INSTALLED') throw new ForbiddenException(`Modul ${label} belum dipasang atau sedang dinonaktifkan pada tenant ini.`);
      await this.entitlements.assertModuleEntitlement(moduleId);
      return true;
    }
  }
  Object.defineProperty(Guard, 'name', { value: `${label.replace(/\W/g, '')}ActiveGuard` });
  return Guard;
}

/** Whether a module is installed for a tenant (for optional cross-module features). */
export async function isModuleInstalled(prisma: { moduleInstallation: PrismaService['moduleInstallation'] }, tenantId: string, moduleId: string): Promise<boolean> {
  const inst = await prisma.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId, moduleId } }, select: { status: true } });
  return inst?.status === 'INSTALLED';
}
