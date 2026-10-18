import { Injectable, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordUtil } from '../auth/utils/password.util';
import { CORE_PERMISSIONS } from '@nusa-erp/core-manifest';

@Injectable()
export class BootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BootstrapService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    try {
      await this.bootstrapDevelopmentTenant();
    } catch (err: any) {
      this.logger.error(`Bootstrap failed: ${err.message}`, err.stack);
    }
  }

  async bootstrapDevelopmentTenant() {
    this.logger.log('Checking development tenant bootstrap status...');

    // 1. Ensure Default Tenant
    let tenant = await this.prisma.tenant.findUnique({
      where: { slug: 'nusa-dev' },
    });

    if (!tenant) {
      tenant = await this.prisma.tenant.create({
        data: {
          slug: 'nusa-dev',
          name: 'PT Nusa Teknologi Mandiri',
          edition: 'community',
          isActive: true,
        },
      });
      this.logger.log(`Created default tenant: ${tenant.name} (${tenant.id})`);
    }

    const tenantId = tenant.id;

    // 2. Ensure Permissions
    const initialPermissions = [
      {
        code: CORE_PERMISSIONS.USERS_READ,
        name: 'Lihat Pengguna',
        category: 'Keamanan',
        description: 'Melihat daftar dan profil pengguna',
      },
      {
        code: CORE_PERMISSIONS.USERS_MANAGE,
        name: 'Kelola Pengguna',
        category: 'Keamanan',
        description: 'Membuat, mengubah, dan menonaktifkan pengguna',
      },
      {
        code: CORE_PERMISSIONS.COMPANIES_READ,
        name: 'Lihat Perusahaan',
        category: 'Organisasi',
        description: 'Melihat daftar entitas perusahaan',
      },
      {
        code: CORE_PERMISSIONS.COMPANIES_MANAGE,
        name: 'Kelola Perusahaan',
        category: 'Organisasi',
        description: 'Membuat dan mengonfigurasi entitas bisnis',
      },
      {
        code: CORE_PERMISSIONS.ROLES_READ,
        name: 'Lihat Role',
        category: 'Keamanan',
        description: 'Melihat struktur role dan izin akses',
      },
      {
        code: CORE_PERMISSIONS.ROLES_MANAGE,
        name: 'Kelola Role',
        category: 'Keamanan',
        description: 'Menugaskan dan mengatur hak akses role',
      },
    ];

    const permissionMap = new Map<string, string>();
    for (const p of initialPermissions) {
      const perm = await this.prisma.permission.upsert({
        where: { tenantId_code: { tenantId, code: p.code } },
        update: { name: p.name, description: p.description, category: p.category },
        create: {
          tenantId,
          code: p.code,
          name: p.name,
          category: p.category,
          description: p.description,
        },
      });
      permissionMap.set(p.code, perm.id);
    }

    // 3. Ensure Roles
    const rolesConfig = [
      {
        code: 'system-admin',
        name: 'System Administrator',
        description: 'Akses penuh ke seluruh sistem, konfigurasi, dan entitas tenant',
        permissions: Object.values(CORE_PERMISSIONS),
      },
      {
        code: 'company-admin',
        name: 'Company Administrator',
        description: 'Administrator operasional perusahaan dan manajemen staf',
        permissions: [
          CORE_PERMISSIONS.USERS_READ,
          CORE_PERMISSIONS.USERS_MANAGE,
          CORE_PERMISSIONS.COMPANIES_READ,
          CORE_PERMISSIONS.ROLES_READ,
        ],
      },
      {
        code: 'employee',
        name: 'Employee',
        description: 'Staf standar dengan akses operasional harian',
        permissions: [CORE_PERMISSIONS.COMPANIES_READ],
      },
    ];

    const roleMap = new Map<string, string>();
    for (const r of rolesConfig) {
      const role = await this.prisma.role.upsert({
        where: { tenantId_code: { tenantId, code: r.code } },
        update: { name: r.name, description: r.description },
        create: {
          tenantId,
          code: r.code,
          name: r.name,
          description: r.description,
          isSystem: true,
        },
      });
      roleMap.set(r.code, role.id);

      // Bind permissions to role
      for (const pCode of r.permissions) {
        const pId = permissionMap.get(pCode);
        if (pId) {
          await this.prisma.rolePermission.upsert({
            where: {
              roleId_permissionId: { roleId: role.id, permissionId: pId },
            },
            update: {},
            create: { roleId: role.id, permissionId: pId },
          });
        }
      }
    }

    // 4. Ensure Default Companies
    const hqCompany = await this.prisma.company.upsert({
      where: { tenantId_code: { tenantId, code: 'HQ' } },
      update: { name: 'PT Nusa Teknologi Mandiri (Pusat)', isDefault: true },
      create: {
        tenantId,
        code: 'HQ',
        name: 'PT Nusa Teknologi Mandiri (Pusat)',
        currency: 'IDR',
        country: 'ID',
        isDefault: true,
        isActive: true,
      },
    });

    const branchCompany = await this.prisma.company.upsert({
      where: { tenantId_code: { tenantId, code: 'JKT01' } },
      update: { name: 'Cabang Jakarta Barat' },
      create: {
        tenantId,
        code: 'JKT01',
        name: 'Cabang Jakarta Barat',
        currency: 'IDR',
        country: 'ID',
        isDefault: false,
        isActive: true,
      },
    });

    // 5. Ensure Initial Administrator Account (admin@nusa.erp / Admin123!)
    const adminEmail = 'admin@nusa.erp';
    let adminUser = await this.prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: adminEmail } },
    });

    const adminRoleId = roleMap.get('system-admin')!;
    if (!adminUser) {
      adminUser = await this.prisma.user.create({
        data: {
          tenantId,
          email: adminEmail,
          fullName: 'Budi Pratama (Super Admin)',
          passwordHash: PasswordUtil.hash('Admin123!'),
          isActive: true,
        },
      });
      this.logger.log(`Created bootstrap administrator: ${adminEmail}`);
    }

    // Assign admin to HQ and JKT01
    for (const comp of [hqCompany, branchCompany]) {
      const membership = await this.prisma.membership.upsert({
        where: {
          userId_companyId: { userId: adminUser.id, companyId: comp.id },
        },
        update: { isActive: true },
        create: {
          tenantId,
          userId: adminUser.id,
          companyId: comp.id,
          isDefault: comp.code === 'HQ',
          isActive: true,
        },
      });

      await this.prisma.membershipRole.upsert({
        where: {
          membershipId_roleId: {
            membershipId: membership.id,
            roleId: adminRoleId,
          },
        },
        update: {},
        create: {
          membershipId: membership.id,
          roleId: adminRoleId,
        },
      });
    }

    // 6. Ensure Standard Staff Account (staff@nusa.erp / Staff123!)
    const staffEmail = 'staff@nusa.erp';
    let staffUser = await this.prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: staffEmail } },
    });

    const employeeRoleId = roleMap.get('employee')!;
    if (!staffUser) {
      staffUser = await this.prisma.user.create({
        data: {
          tenantId,
          email: staffEmail,
          fullName: 'Siti Rahma (Staff Operasional)',
          passwordHash: PasswordUtil.hash('Staff123!'),
          isActive: true,
        },
      });
      this.logger.log(`Created bootstrap staff: ${staffEmail}`);
    }

    // Assign staff ONLY to JKT01 with employee role
    const staffMembership = await this.prisma.membership.upsert({
      where: {
        userId_companyId: { userId: staffUser.id, companyId: branchCompany.id },
      },
      update: { isActive: true },
      create: {
        tenantId,
        userId: staffUser.id,
        companyId: branchCompany.id,
        isDefault: true,
        isActive: true,
      },
    });

    await this.prisma.membershipRole.upsert({
      where: {
        membershipId_roleId: {
          membershipId: staffMembership.id,
          roleId: employeeRoleId,
        },
      },
      update: {},
      create: {
        membershipId: staffMembership.id,
        roleId: employeeRoleId,
      },
    });

    this.logger.log('Development bootstrap ready: admin@nusa.erp and staff@nusa.erp seeded successfully.');
  }
}
