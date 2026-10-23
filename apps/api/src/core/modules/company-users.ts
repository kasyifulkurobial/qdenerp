import { BadRequestException } from '@nestjs/common';
import type { CompanyUserDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';

/** Active users with an active membership in the company: the only users a record of that company may be assigned to. */
export async function companyUsers(prisma: PrismaService, tenantId: string, companyId: string): Promise<CompanyUserDto[]> {
  const rows = await prisma.membership.findMany({
    where: { tenantId, companyId, isActive: true, user: { isActive: true } },
    select: { user: { select: { id: true, fullName: true } } },
    orderBy: { user: { fullName: 'asc' } },
  });
  return rows.map((r) => ({ id: r.user.id, fullName: r.user.fullName }));
}

export async function assertCompanyUser(prisma: PrismaService, tenantId: string, companyId: string, userId: string | null | undefined, label = 'Pengguna'): Promise<void> {
  if (!userId) return;
  const found = await prisma.membership.findFirst({ where: { tenantId, companyId, userId, isActive: true, user: { isActive: true } }, select: { id: true } });
  if (!found) throw new BadRequestException(`${label} harus pengguna aktif di perusahaan ini`);
}
