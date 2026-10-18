import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAllRoles(tenantId: string) {
    const roles = await this.prisma.role.findMany({
      where: { tenantId },
      include: {
        permissions: {
          include: {
            permission: true,
          },
        },
        _count: {
          select: { memberships: true },
        },
      },
      orderBy: { code: 'asc' },
    });

    return roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => ({
        id: p.permission.id,
        code: p.permission.code,
        name: p.permission.name,
        category: p.permission.category,
      })),
      memberCount: r._count.memberships,
    }));
  }

  async findAllPermissions(tenantId: string) {
    return this.prisma.permission.findMany({
      where: { tenantId },
      orderBy: [{ category: 'asc' }, { code: 'asc' }],
    });
  }
}
