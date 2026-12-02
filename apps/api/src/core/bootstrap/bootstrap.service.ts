import { Injectable, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordUtil } from '../auth/utils/password.util';
import { CORE_PERMISSIONS } from '@nusa-erp/core-manifest';
import { inventoryManifest } from '../modules/manifests/inventory.manifest';
import { invoicingManifest } from '../modules/manifests/invoicing.manifest';
import { accountingManifest } from '../modules/manifests/accounting.manifest';
import { posManifest } from '../modules/manifests/pos.manifest';
import { analyticsManifest } from '../modules/manifests/analytics.manifest';
import { manufacturingManifest } from '../modules/manifests/manufacturing.manifest';
import { garmentManifest, restaurantManifest, retailManifest, serviceProjectsManifest } from '../modules/manifests/umkm.manifests';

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

    // Sample customers, products, CRM records and sales documents are for development. A production tenant starts empty
    // (units of measure, roles, permissions and pipeline stages are still created); BOOTSTRAP_SEED_DEMO=true opts in.
    const seedDemo = process.env.NODE_ENV !== 'production' || process.env.BOOTSTRAP_SEED_DEMO === 'true';
    if (!seedDemo) this.logger.log('Production: sample data is not seeded (set BOOTSTRAP_SEED_DEMO=true to seed it).');
    // In production the seed only CREATES what is missing: a restart or a deploy never overwrites what an administrator edited
    // (company names on printed documents, unit rounding, pipeline stages) nor restores a role that was taken away.
    const seedOnlyCreates = process.env.NODE_ENV === 'production';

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
      {
        code: CORE_PERMISSIONS.MODULES_READ,
        name: 'Lihat Modul Aplikasi',
        category: 'Modul',
        description: 'Melihat katalog aplikasi ERP dan status modul',
      },
      {
        code: CORE_PERMISSIONS.MODULES_MANAGE,
        name: 'Kelola Modul Aplikasi',
        category: 'Modul',
        description: 'Memasang, mengaktifkan, dan menonaktifkan modul ERP',
      },
      {
        code: CORE_PERMISSIONS.LICENSING_READ,
        name: 'Lihat Lisensi',
        category: 'Lisensi',
        description: 'Melihat edisi, status lisensi, batas penggunaan, dan riwayat lisensi instalasi',
      },
      {
        code: CORE_PERMISSIONS.LICENSING_MANAGE,
        name: 'Kelola Lisensi',
        category: 'Lisensi',
        description: 'Mengaktifkan dan memperpanjang lisensi Enterprise instalasi ini',
      },
      {
        code: CORE_PERMISSIONS.CONTACTS_READ,
        name: 'Lihat Kontak',
        category: 'Kontak',
        description: 'Melihat direktori dan profil kontak mitra bisnis',
      },
      {
        code: CORE_PERMISSIONS.CONTACTS_CREATE,
        name: 'Tambah Kontak',
        category: 'Kontak',
        description: 'Membuat kontak baru (Personal atau Perusahaan)',
      },
      {
        code: CORE_PERMISSIONS.CONTACTS_UPDATE,
        name: 'Ubah Kontak',
        category: 'Kontak',
        description: 'Mengubah profil, alamat, dan data kontak mitra bisnis',
      },
      {
        code: CORE_PERMISSIONS.CONTACTS_ARCHIVE,
        name: 'Arsipkan Kontak',
        category: 'Kontak',
        description: 'Menonaktifkan dan memulihkan kontak mitra bisnis',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_READ,
        name: 'Lihat Produk',
        category: 'Produk',
        description: 'Melihat katalog dan informasi detail master produk',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_CREATE,
        name: 'Tambah Produk',
        category: 'Produk',
        description: 'Membuat master data produk baru (Barang atau Jasa)',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_UPDATE,
        name: 'Ubah Produk',
        category: 'Produk',
        description: 'Memperbarui informasi produk, harga acuan, dan satuan ukuran',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_ARCHIVE,
        name: 'Arsipkan Produk',
        category: 'Produk',
        description: 'Menonaktifkan dan memulihkan produk dari status arsip',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_CATEGORIES_MANAGE,
        name: 'Kelola Kategori Produk',
        category: 'Produk',
        description: 'Membuat dan mengatur hierarki struktur kategori produk',
      },
      {
        code: CORE_PERMISSIONS.PRODUCTS_UOM_MANAGE,
        name: 'Kelola Satuan Ukuran (UoM)',
        category: 'Produk',
        description: 'Mengatur kategori satuan ukuran, satuan dasar, dan rasio konversi',
      },
      {
        code: CORE_PERMISSIONS.CRM_READ,
        name: 'Lihat CRM',
        category: 'CRM',
        description: 'Melihat prospek, peluang, aktivitas, dan pipeline CRM',
      },
      {
        code: CORE_PERMISSIONS.CRM_CREATE,
        name: 'Tambah CRM',
        category: 'CRM',
        description: 'Membuat prospek baru, peluang, dan aktivitas penjualan',
      },
      {
        code: CORE_PERMISSIONS.CRM_UPDATE,
        name: 'Ubah CRM',
        category: 'CRM',
        description: 'Mengubah prospek, tahapan peluang, dan konversi prospek',
      },
      {
        code: CORE_PERMISSIONS.CRM_ARCHIVE,
        name: 'Arsipkan CRM',
        category: 'CRM',
        description: 'Mengarsipkan atau menandai kalah (lost) prospek dan peluang',
      },
      {
        code: CORE_PERMISSIONS.CRM_MANAGE,
        name: 'Kelola Penuh CRM',
        category: 'CRM',
        description: 'Akses penuh seluruh modul CRM',
      },
      {
        code: CORE_PERMISSIONS.CRM_STAGES_MANAGE,
        name: 'Kelola Tahapan Pipeline',
        category: 'CRM',
        description: 'Mengatur tahapan pipeline penjualan dan urutan tahapan',
      },
      {
        code: CORE_PERMISSIONS.CRM_ACTIVITIES_MANAGE,
        name: 'Kelola Aktivitas CRM',
        category: 'CRM',
        description: 'Menugaskan, menjadwalkan, dan menyelesaikan aktivitas follow-up',
      },
      {
        code: CORE_PERMISSIONS.CRM_REPORTS_READ,
        name: 'Lihat Laporan CRM',
        category: 'CRM',
        description: 'Melihat metrik konversi dan analitik penjualan',
      },
      {
        code: CORE_PERMISSIONS.SALES_READ,
        name: 'Lihat Penjualan',
        category: 'Penjualan',
        description: 'Melihat dokumen penawaran harga dan pesanan penjualan',
      },
      {
        code: CORE_PERMISSIONS.SALES_CREATE,
        name: 'Buat Penjualan',
        category: 'Penjualan',
        description: 'Membuat penawaran harga dan pesanan baru',
      },
      {
        code: CORE_PERMISSIONS.SALES_UPDATE,
        name: 'Ubah Penjualan',
        category: 'Penjualan',
        description: 'Memperbarui rincian penawaran harga',
      },
      {
        code: CORE_PERMISSIONS.SALES_CONFIRM,
        name: 'Konfirmasi Pesanan',
        category: 'Penjualan',
        description: 'Mengonfirmasi penawaran menjadi sales order resmi',
      },
      {
        code: CORE_PERMISSIONS.SALES_CANCEL,
        name: 'Batalkan Pesanan',
        category: 'Penjualan',
        description: 'Membatalkan penawaran atau pesanan penjualan',
      },
      {
        code: CORE_PERMISSIONS.SALES_MANAGE,
        name: 'Kelola Penjualan Lengkap',
        category: 'Penjualan',
        description: 'Akses administratif penuh terhadap operasional penjualan',
      },
      {
        code: CORE_PERMISSIONS.SALES_REPORTS_READ,
        name: 'Lihat Laporan Penjualan',
        category: 'Penjualan',
        description: 'Melihat ringkasan kinerja dan analitik penjualan',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_READ,
        name: 'Lihat Pengadaan',
        category: 'Pengadaan',
        description: 'Melihat dokumen RFQ, pesanan pembelian, dan daftar harga vendor',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_CREATE,
        name: 'Buat Pengadaan',
        category: 'Pengadaan',
        description: 'Membuat dokumen RFQ dan alternatif penawaran vendor baru',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_UPDATE,
        name: 'Ubah Pengadaan',
        category: 'Pengadaan',
        description: 'Memperbarui draft RFQ dan detail item pengadaan',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_CONFIRM,
        name: 'Konfirmasi Pesanan Pembelian',
        category: 'Pengadaan',
        description: 'Menyetujui dan mengonfirmasi pesanan resmi pembelian (PO)',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_CANCEL,
        name: 'Batalkan Pengadaan',
        category: 'Pengadaan',
        description: 'Membatalkan dokumen RFQ atau pesanan pembelian',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_MANAGE,
        name: 'Kelola Penuh Pengadaan',
        category: 'Pengadaan',
        description: 'Akses administratif penuh terhadap operasional pengadaan',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_PRICELISTS_MANAGE,
        name: 'Kelola Harga Acuan Vendor',
        category: 'Pengadaan',
        description: 'Mengelola daftar harga acuan, tier kuantitas, dan lead time vendor',
      },
      {
        code: CORE_PERMISSIONS.PURCHASE_REPORTS_READ,
        name: 'Lihat Laporan Pengadaan',
        category: 'Pengadaan',
        description: 'Melihat metrik pengadaan dan perbandingan harga vendor',
      },
      ...[...inventoryManifest.permissions, ...invoicingManifest.permissions, ...accountingManifest.permissions, ...posManifest.permissions, ...[retailManifest, restaurantManifest, garmentManifest, serviceProjectsManifest, analyticsManifest, manufacturingManifest].flatMap((m) => m.permissions)].map((p) => ({
        code: p.code,
        name: p.name,
        category: p.category || 'Inventori',
        description: p.description,
      })),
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
        description: 'Full access to the whole system, configuration and companies of the tenant',
        permissions: Object.values(CORE_PERMISSIONS),
      },
      {
        code: 'company-admin',
        name: 'Company Administrator',
        description: 'Runs company operations and manages staff',
        permissions: [
          CORE_PERMISSIONS.USERS_READ,
          CORE_PERMISSIONS.USERS_MANAGE,
          CORE_PERMISSIONS.COMPANIES_READ,
          CORE_PERMISSIONS.ROLES_READ,
          CORE_PERMISSIONS.MODULES_READ,
          CORE_PERMISSIONS.MODULES_MANAGE,
          CORE_PERMISSIONS.CONTACTS_READ,
          CORE_PERMISSIONS.CONTACTS_CREATE,
          CORE_PERMISSIONS.CONTACTS_UPDATE,
          CORE_PERMISSIONS.CONTACTS_ARCHIVE,
          CORE_PERMISSIONS.PRODUCTS_READ,
          CORE_PERMISSIONS.PRODUCTS_CREATE,
          CORE_PERMISSIONS.PRODUCTS_UPDATE,
          CORE_PERMISSIONS.PRODUCTS_ARCHIVE,
          CORE_PERMISSIONS.PRODUCTS_CATEGORIES_MANAGE,
          CORE_PERMISSIONS.PRODUCTS_UOM_MANAGE,
          CORE_PERMISSIONS.CRM_READ,
          CORE_PERMISSIONS.CRM_CREATE,
          CORE_PERMISSIONS.CRM_UPDATE,
          CORE_PERMISSIONS.CRM_ARCHIVE,
          CORE_PERMISSIONS.CRM_MANAGE,
          CORE_PERMISSIONS.CRM_STAGES_MANAGE,
          CORE_PERMISSIONS.CRM_ACTIVITIES_MANAGE,
          CORE_PERMISSIONS.CRM_REPORTS_READ,
          CORE_PERMISSIONS.SALES_READ,
          CORE_PERMISSIONS.SALES_CREATE,
          CORE_PERMISSIONS.SALES_UPDATE,
          CORE_PERMISSIONS.SALES_CONFIRM,
          CORE_PERMISSIONS.SALES_CANCEL,
          CORE_PERMISSIONS.SALES_MANAGE,
          CORE_PERMISSIONS.SALES_REPORTS_READ,
          CORE_PERMISSIONS.PURCHASE_READ,
          CORE_PERMISSIONS.PURCHASE_CREATE,
          CORE_PERMISSIONS.PURCHASE_UPDATE,
          CORE_PERMISSIONS.PURCHASE_CONFIRM,
          CORE_PERMISSIONS.PURCHASE_CANCEL,
          CORE_PERMISSIONS.PURCHASE_MANAGE,
          CORE_PERMISSIONS.PURCHASE_PRICELISTS_MANAGE,
          CORE_PERMISSIONS.PURCHASE_REPORTS_READ,
          CORE_PERMISSIONS.INVENTORY_READ,
          CORE_PERMISSIONS.INVENTORY_MANAGE,
          CORE_PERMISSIONS.INVENTORY_RECEIPTS_CREATE,
          CORE_PERMISSIONS.INVENTORY_DELIVERIES_CREATE,
          CORE_PERMISSIONS.INVENTORY_TRANSFERS_CREATE,
          CORE_PERMISSIONS.INVENTORY_TRANSFERS_VALIDATE,
          CORE_PERMISSIONS.INVENTORY_ADJUSTMENTS_MANAGE,
          CORE_PERMISSIONS.INVENTORY_WAREHOUSES_MANAGE,
          CORE_PERMISSIONS.INVENTORY_REPORTS_READ,
          CORE_PERMISSIONS.INVOICING_READ,
          CORE_PERMISSIONS.INVOICING_CREATE,
          CORE_PERMISSIONS.INVOICING_UPDATE,
          CORE_PERMISSIONS.INVOICING_POST,
          CORE_PERMISSIONS.INVOICING_CANCEL,
          CORE_PERMISSIONS.INVOICING_MANAGE,
          CORE_PERMISSIONS.INVOICING_PAYMENTS_REGISTER,
          CORE_PERMISSIONS.INVOICING_PAYMENTS_READ,
          CORE_PERMISSIONS.INVOICING_REPORTS_READ,
          CORE_PERMISSIONS.ACCOUNTING_READ,
          CORE_PERMISSIONS.ACCOUNTING_ENTRIES_CREATE,
          CORE_PERMISSIONS.ACCOUNTING_ENTRIES_POST,
          CORE_PERMISSIONS.ACCOUNTING_ENTRIES_REVERSE,
          CORE_PERMISSIONS.ACCOUNTING_ACCOUNTS_MANAGE,
          CORE_PERMISSIONS.ACCOUNTING_JOURNALS_MANAGE,
          CORE_PERMISSIONS.ACCOUNTING_RECONCILE,
          CORE_PERMISSIONS.ACCOUNTING_PERIODS_MANAGE,
          CORE_PERMISSIONS.ACCOUNTING_REPORTS_READ,
          CORE_PERMISSIONS.POS_READ,
          CORE_PERMISSIONS.POS_SELL,
          CORE_PERMISSIONS.POS_PAYMENTS_VERIFY,
          CORE_PERMISSIONS.POS_ORDERS_REFUND,
          CORE_PERMISSIONS.POS_SESSIONS_OPEN,
          CORE_PERMISSIONS.POS_SESSIONS_CLOSE,
          CORE_PERMISSIONS.POS_SESSIONS_MANAGE,
          CORE_PERMISSIONS.POS_CONFIG_MANAGE,
          CORE_PERMISSIONS.POS_REPORTS_READ,
          CORE_PERMISSIONS.RETAIL_READ,
          CORE_PERMISSIONS.RETAIL_PRICELISTS_MANAGE,
          CORE_PERMISSIONS.RESTAURANT_READ,
          CORE_PERMISSIONS.RESTAURANT_ORDERS_MANAGE,
          CORE_PERMISSIONS.RESTAURANT_KITCHEN,
          CORE_PERMISSIONS.RESTAURANT_CONFIG_MANAGE,
          CORE_PERMISSIONS.MANUFACTURING_READ,
          CORE_PERMISSIONS.MANUFACTURING_BOMS_MANAGE,
          CORE_PERMISSIONS.MANUFACTURING_ORDERS_MANAGE,
          CORE_PERMISSIONS.MANUFACTURING_CONFIG_MANAGE,
          CORE_PERMISSIONS.GARMENT_READ,
          CORE_PERMISSIONS.GARMENT_MODELS_MANAGE,
          CORE_PERMISSIONS.GARMENT_ORDERS_CREATE,
          CORE_PERMISSIONS.GARMENT_PRODUCTION_MANAGE,
          CORE_PERMISSIONS.PROJECTS_READ,
          CORE_PERMISSIONS.PROJECTS_MANAGE,
          CORE_PERMISSIONS.PROJECTS_TASKS_UPDATE,
          CORE_PERMISSIONS.PROJECTS_TIME_LOG,
          CORE_PERMISSIONS.PROJECTS_TIME_APPROVE,
        ],
      },
      {
        code: 'employee',
        name: 'Employee',
        description: 'Standard staff with day-to-day operational access',
        permissions: [
          CORE_PERMISSIONS.MODULES_READ,
          CORE_PERMISSIONS.CONTACTS_READ,
          CORE_PERMISSIONS.CONTACTS_CREATE,
          CORE_PERMISSIONS.CONTACTS_UPDATE,
          CORE_PERMISSIONS.PRODUCTS_READ,
          CORE_PERMISSIONS.PRODUCTS_CREATE,
          CORE_PERMISSIONS.PRODUCTS_UPDATE,
          CORE_PERMISSIONS.CRM_READ,
          CORE_PERMISSIONS.CRM_CREATE,
          CORE_PERMISSIONS.CRM_UPDATE,
          CORE_PERMISSIONS.CRM_ACTIVITIES_MANAGE,
          CORE_PERMISSIONS.SALES_READ,
          CORE_PERMISSIONS.SALES_CREATE,
          CORE_PERMISSIONS.SALES_UPDATE,
          CORE_PERMISSIONS.PURCHASE_READ,
          CORE_PERMISSIONS.PURCHASE_CREATE,
          CORE_PERMISSIONS.PURCHASE_UPDATE,
          CORE_PERMISSIONS.INVENTORY_READ,
          CORE_PERMISSIONS.INVENTORY_RECEIPTS_CREATE,
          CORE_PERMISSIONS.INVENTORY_DELIVERIES_CREATE,
          CORE_PERMISSIONS.INVENTORY_TRANSFERS_CREATE,
          CORE_PERMISSIONS.INVOICING_READ,
          CORE_PERMISSIONS.INVOICING_CREATE,
          CORE_PERMISSIONS.INVOICING_UPDATE,
          CORE_PERMISSIONS.INVOICING_PAYMENTS_READ,
          CORE_PERMISSIONS.ACCOUNTING_READ,
          CORE_PERMISSIONS.ACCOUNTING_ENTRIES_CREATE,
          // Cashier: sell, confirm non-cash payments, open/close own session; no refunds, config or reports
          CORE_PERMISSIONS.POS_READ,
          CORE_PERMISSIONS.POS_SELL,
          CORE_PERMISSIONS.POS_PAYMENTS_VERIFY,
          CORE_PERMISSIONS.POS_SESSIONS_OPEN,
          CORE_PERMISSIONS.POS_SESSIONS_CLOSE,
          // UMKM apps (when installed): operate, but no configuration, price lists or approvals
          CORE_PERMISSIONS.RETAIL_READ,
          CORE_PERMISSIONS.RESTAURANT_READ,
          CORE_PERMISSIONS.RESTAURANT_ORDERS_MANAGE,
          CORE_PERMISSIONS.RESTAURANT_KITCHEN,
          CORE_PERMISSIONS.GARMENT_READ,
          CORE_PERMISSIONS.MANUFACTURING_READ,
          CORE_PERMISSIONS.PROJECTS_READ,
          CORE_PERMISSIONS.PROJECTS_TASKS_UPDATE,
          CORE_PERMISSIONS.PROJECTS_TIME_LOG,
        ],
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
      update: seedOnlyCreates ? {} : { name: 'PT Nusa Teknologi Mandiri (Pusat)', isDefault: true },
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
      update: seedOnlyCreates ? {} : { name: 'Cabang Jakarta Barat' },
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

    // 5. Ensure Initial Administrator Account.
    // Development: admin@nusa.erp / Admin123! (the documented dev login).
    // Production (NODE_ENV=production): a known password is never seeded. The first administrator comes from
    // BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD (at least 12 characters), an administrator that already exists is
    // reused, and a restart never re-activates or resets it.
    const isProduction = process.env.NODE_ENV === 'production';
    const adminEmail = isProduction
      ? process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || 'admin@nusa.erp'
      : 'admin@nusa.erp';
    const adminRoleId = roleMap.get('system-admin')!;
    let adminUser = await this.prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: adminEmail } },
    });
    let adminCreatedNow = false;
    if (!adminUser && isProduction) {
      const existingAdmin = await this.prisma.membershipRole.findFirst({
        where: { roleId: adminRoleId },
        select: { membership: { select: { user: true } } },
      });
      adminUser = existingAdmin?.membership.user ?? null;
    }

    if (!adminUser) {
      const initialPassword = isProduction ? process.env.BOOTSTRAP_ADMIN_PASSWORD : 'Admin123!';
      if (!initialPassword || (isProduction && initialPassword.length < 12)) {
        this.logger.error(
          'Production bootstrap stopped: no administrator exists. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (at least 12 characters) and restart.',
        );
        return;
      }
      adminUser = await this.prisma.user.create({
        data: {
          tenantId,
          email: adminEmail,
          fullName: 'Budi Pratama (Super Admin)',
          passwordHash: PasswordUtil.hash(initialPassword),
          isActive: true,
        },
      });
      adminCreatedNow = true;
      this.logger.log(`Created bootstrap administrator: ${adminEmail}`);
    } else if (isProduction) {
      this.warnIfDefaultPassword(adminUser.email, adminUser.passwordHash, 'Admin123!');
    }

    // Assign admin to HQ and JKT01
    for (const comp of [hqCompany, branchCompany]) {
      const membership = await this.prisma.membership.upsert({
        where: {
          userId_companyId: { userId: adminUser.id, companyId: comp.id },
        },
        // A restart re-activates the development admin only; in production an administrator who was deactivated stays so
        update: isProduction ? {} : { isActive: true },
        create: {
          tenantId,
          userId: adminUser.id,
          companyId: comp.id,
          isDefault: comp.code === 'HQ',
          isActive: true,
        },
      });

      // Production: the administrator role is granted when the account is created, or to a company nobody administers yet; an
      // administrator that was demoted on purpose does not get it back on the next restart.
      if (isProduction && !adminCreatedNow) {
        const administered = await this.prisma.membershipRole.count({ where: { roleId: adminRoleId, membership: { companyId: comp.id } } });
        if (administered > 0) continue;
      }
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

    // 6. Standard Staff Account (staff@nusa.erp / Staff123!): development only, never seeded in production
    if (isProduction) {
      const staff = await this.prisma.user.findUnique({
        where: { tenantId_email: { tenantId, email: 'staff@nusa.erp' } },
      });
      if (staff) this.warnIfDefaultPassword(staff.email, staff.passwordHash, 'Staff123!');
    } else {
      await this.seedDevelopmentStaff(tenantId, roleMap.get('employee')!, branchCompany.id);
    }

    // 6. Ensure Base Core Modules Installed
    const baseModules = [
      { moduleId: 'contacts', version: '1.0.0' },
      { moduleId: 'products', version: '1.0.0' },
      { moduleId: 'crm', version: '1.0.0' },
      { moduleId: 'sales', version: '1.0.0' },
      { moduleId: 'purchase', version: '1.0.0' },
      { moduleId: 'inventory', version: '1.0.0' },
      { moduleId: 'invoicing', version: '1.0.0' },
      { moduleId: 'accounting', version: '1.0.0' },
      { moduleId: 'pos', version: '1.0.0' },
    ];
    for (const bm of baseModules) {
      await this.prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId, moduleId: bm.moduleId } },
        update: {},
        create: {
          tenantId,
          moduleId: bm.moduleId,
          installedVersion: bm.version,
          status: 'INSTALLED',
        },
      });
    }

    // 7. Seed Sample Contacts for Development Environment (HQ Company)
    const existingContactsCount = await this.prisma.contact.count({
      where: { tenantId, companyId: hqCompany.id },
    });

    if (seedDemo && existingContactsCount === 0) {
      // 1. PT Maju Bersama (Company, Customer & Vendor)
      const majuBersama = await this.prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          type: 'COMPANY',
          name: 'PT Maju Bersama',
          email: 'kontak@majubersama.id',
          phone: '+62 21 555-0101',
          website: 'https://majubersama.id',
          isCustomer: true,
          isVendor: true,
          notes: 'Mitra strategis pengadaan dan distribusi produk',
          createdById: adminUser.id,
          addresses: {
            create: {
              tenantId,
              label: 'Kantor Pusat',
              street: 'Jl. Jend. Sudirman Kav. 52-53',
              street2: 'Gedung Menara Mandiri Lt. 12',
              city: 'Jakarta Selatan',
              province: 'DKI Jakarta',
              postalCode: '12190',
              countryCode: 'ID',
              isPrimary: true,
            },
          },
        },
      });

      // 2. CV Sinar Abadi (Company, Vendor)
      await this.prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          type: 'COMPANY',
          name: 'CV Sinar Abadi',
          email: 'procurement@sinarabadi.co.id',
          phone: '+62 31 840-2211',
          isCustomer: false,
          isVendor: true,
          notes: 'Pemasok bahan baku operasional utama',
          createdById: adminUser.id,
          addresses: {
            create: {
              tenantId,
              label: 'Gudang Utama',
              street: 'Jl. Rungkut Industri III No. 45',
              city: 'Surabaya',
              province: 'Jawa Timur',
              postalCode: '60293',
              countryCode: 'ID',
              isPrimary: true,
            },
          },
        },
      });

      // 3. PT Sentosa Digital (Company, Customer)
      await this.prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          type: 'COMPANY',
          name: 'PT Sentosa Digital',
          email: 'info@sentosadigital.com',
          phone: '+62 22 720-3344',
          isCustomer: true,
          isVendor: false,
          notes: 'Klien implementasi sistem enterprise',
          createdById: adminUser.id,
          addresses: {
            create: {
              tenantId,
              label: 'Kantor Operasional',
              street: 'Jl. Asia Afrika No. 133',
              city: 'Bandung',
              province: 'Jawa Barat',
              postalCode: '40112',
              countryCode: 'ID',
              isPrimary: true,
            },
          },
        },
      });

      // 4. Rina Putri (Person, Customer, parent: PT Maju Bersama)
      await this.prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          type: 'PERSON',
          name: 'Rina Putri',
          email: 'rina.putri@majubersama.id',
          mobile: '+62 812-9876-5432',
          parentContactId: majuBersama.id,
          isCustomer: true,
          isVendor: false,
          notes: 'Head of Procurement di PT Maju Bersama',
          createdById: adminUser.id,
          addresses: {
            create: {
              tenantId,
              label: 'Alamat Kantor',
              street: 'Jl. Jend. Sudirman Kav. 52-53',
              city: 'Jakarta Selatan',
              province: 'DKI Jakarta',
              postalCode: '12190',
              countryCode: 'ID',
              isPrimary: true,
            },
          },
        },
      });

      // 5. Budi Santoso (Person, Customer)
      await this.prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          type: 'PERSON',
          name: 'Budi Santoso',
          email: 'budi.santoso@gmail.com',
          mobile: '+62 813-1122-3344',
          isCustomer: true,
          isVendor: false,
          notes: 'Pelanggan retail perorangan',
          createdById: adminUser.id,
          addresses: {
            create: {
              tenantId,
              label: 'Rumah',
              street: 'Jl. Boulevard Raya Blok M No. 8',
              city: 'Tangerang',
              province: 'Banten',
              postalCode: '15810',
              countryCode: 'ID',
              isPrimary: true,
            },
          },
        },
      });

      this.logger.log('Sample contacts seeded successfully for HQ company.');
    }

    // 8. Seed Categories, Units of Measure (UoM), and Sample Products
    // 8a. Categories for HQ Company
    const categoriesData = seedDemo
      ? [
          { name: 'Furniture', code: 'FURN' },
          { name: 'Electronics', code: 'ELEC' },
          { name: 'Uniform', code: 'UNIF' },
          { name: 'Services', code: 'SERV' },
        ]
      : [];
    const categoryMap = new Map<string, string>();
    for (const cat of categoriesData) {
      const c = await this.prisma.productCategory.upsert({
        where: { companyId_name: { companyId: hqCompany.id, name: cat.name } },
        update: { code: cat.code, isActive: true },
        create: {
          tenantId,
          companyId: hqCompany.id,
          name: cat.name,
          code: cat.code,
          isActive: true,
        },
      });
      categoryMap.set(cat.name, c.id);
    }

    // 8b. UoM Categories & Standard Units
    const uomCategoriesConfig = [
      {
        name: 'Quantity',
        units: [
          { name: 'Pieces', symbol: 'pcs', coretax: 'UM.0021', factor: 1.0, isBaseUnit: true, precision: 1.0 },
          { name: 'Dozen', symbol: 'dozen', coretax: 'UM.0017', factor: 12.0, isBaseUnit: false, precision: 1.0 },
        ],
      },
      {
        name: 'Weight',
        units: [
          { name: 'Kilogram', symbol: 'kg', coretax: 'UM.0003', factor: 1.0, isBaseUnit: true, precision: 0.001 },
          { name: 'Gram', symbol: 'g', coretax: 'UM.0004', factor: 0.001, isBaseUnit: false, precision: 0.1 },
        ],
      },
      {
        name: 'Length',
        units: [
          { name: 'Meter', symbol: 'm', coretax: 'UM.0013', factor: 1.0, isBaseUnit: true, precision: 0.01 },
          { name: 'Centimeter', symbol: 'cm', coretax: 'UM.0015', factor: 0.01, isBaseUnit: false, precision: 0.1 },
        ],
      },
      {
        name: 'Volume',
        units: [
          { name: 'Liter', symbol: 'L', coretax: 'UM.0007', factor: 1.0, isBaseUnit: true, precision: 0.001 },
          { name: 'Milliliter', symbol: 'mL', coretax: 'UM.0011', factor: 0.001, isBaseUnit: false, precision: 0.1 },
        ],
      },
      {
        name: 'Time',
        units: [
          { name: 'Hour', symbol: 'hour', coretax: 'UM.0027', factor: 1.0, isBaseUnit: true, precision: 0.5 },
        ],
      },
      {
        name: 'Service',
        units: [
          { name: 'Service', symbol: 'service', coretax: 'UM.0030', factor: 1.0, isBaseUnit: true, precision: 1.0 },
        ],
      },
    ];

    const uomMap = new Map<string, string>();
    for (const catConfig of uomCategoriesConfig) {
      const uomCat = await this.prisma.uomCategory.upsert({
        where: { tenantId_name: { tenantId, name: catConfig.name } },
        update: seedOnlyCreates ? {} : { isActive: true },
        create: {
          tenantId,
          name: catConfig.name,
          isActive: true,
        },
      });

      for (const u of catConfig.units) {
        const createdUom = await this.prisma.uom.upsert({
          where: {
            tenantId_categoryId_symbol: {
              tenantId,
              categoryId: uomCat.id,
              symbol: u.symbol,
            },
          },
          update: seedOnlyCreates
            ? {}
            : {
                name: u.name,
                conversionFactor: u.factor,
                roundingPrecision: u.precision,
                isBaseUnit: u.isBaseUnit,
                isActive: true,
              },
          create: {
            tenantId,
            categoryId: uomCat.id,
            name: u.name,
            symbol: u.symbol,
            conversionFactor: u.factor,
            roundingPrecision: u.precision,
            isBaseUnit: u.isBaseUnit,
            isActive: true,
            coretaxUnitCode: u.coretax,
          },
        });
        // e-Faktur unit code (Phase 17.3) for units seeded before it existed; a user's choice is kept
        if (!createdUom.coretaxUnitCode) await this.prisma.uom.update({ where: { id: createdUom.id }, data: { coretaxUnitCode: u.coretax } });
        uomMap.set(u.symbol, createdUom.id);
      }
    }

    // 8c. Sample Products for HQ Company
    const productsCount = await this.prisma.product.count({
      where: { tenantId, companyId: hqCompany.id },
    });

    if (seedDemo && productsCount === 0) {
      const sampleProducts = [
        {
          name: 'Kursi Kantor Ergonomis',
          internalReference: 'PRD-FURN-001',
          barcode: '899100100001',
          description: 'Kursi kerja ergonomis dengan penopang lumbal adjustable dan sandaran jaring breathable.',
          productType: 'GOODS' as const,
          categoryName: 'Furniture',
          baseUomSymbol: 'pcs',
          purchaseUomSymbol: 'pcs',
          salePrice: 1250000.0,
          purchasePrice: 850000.0,
          canBeSold: true,
          canBePurchased: true,
        },
        {
          name: 'Meja Kantor Minimalis',
          internalReference: 'PRD-FURN-002',
          barcode: '899100100002',
          description: 'Meja kerja rangka baja kokoh dengan top panel motif kayu jati dan cable grommet.',
          productType: 'GOODS' as const,
          categoryName: 'Furniture',
          baseUomSymbol: 'pcs',
          purchaseUomSymbol: 'pcs',
          salePrice: 2100000.0,
          purchasePrice: 1450000.0,
          canBeSold: true,
          canBePurchased: true,
        },
        {
          name: 'Kabel HDMI 2 Meter',
          internalReference: 'PRD-ELEC-001',
          barcode: '899200200001',
          description: 'Kabel HDMI High-Speed 4K@60Hz dengan konektor berlapis emas dan pelindung anyaman nilon.',
          productType: 'GOODS' as const,
          categoryName: 'Electronics',
          baseUomSymbol: 'pcs',
          purchaseUomSymbol: 'pcs',
          salePrice: 85000.0,
          purchasePrice: 45000.0,
          canBeSold: true,
          canBePurchased: true,
        },
        {
          name: 'Kemeja Seragam',
          internalReference: 'PRD-UNIF-001',
          barcode: '899300300001',
          description: 'Kemeja seragam kerja katun oxford premium dengan bordir identitas perusahaan.',
          productType: 'GOODS' as const,
          categoryName: 'Uniform',
          baseUomSymbol: 'pcs',
          purchaseUomSymbol: 'dozen',
          salePrice: 175000.0,
          purchasePrice: 1500000.0,
          canBeSold: true,
          canBePurchased: true,
        },
        {
          name: 'Jasa Instalasi Perangkat',
          internalReference: 'SRV-IT-001',
          barcode: null,
          description: 'Layanan jasa konfigurasi perangkat keras, pemasangan kabel jaringan, dan uji fungsionalitas di lokasi.',
          productType: 'SERVICE' as const,
          categoryName: 'Services',
          baseUomSymbol: 'service',
          purchaseUomSymbol: null,
          salePrice: 350000.0,
          purchasePrice: 0.0,
          canBeSold: true,
          canBePurchased: false,
        },
      ];

      for (const sp of sampleProducts) {
        await this.prisma.product.create({
          data: {
            tenantId,
            companyId: hqCompany.id,
            name: sp.name,
            internalReference: sp.internalReference,
            barcode: sp.barcode,
            description: sp.description,
            productType: sp.productType,
            categoryId: categoryMap.get(sp.categoryName) || null,
            baseUomId: uomMap.get(sp.baseUomSymbol)!,
            purchaseUomId: sp.purchaseUomSymbol ? uomMap.get(sp.purchaseUomSymbol) : null,
            salePrice: sp.salePrice,
            purchasePrice: sp.purchasePrice,
            currencyCode: 'IDR',
            canBeSold: sp.canBeSold,
            canBePurchased: sp.canBePurchased,
            isActive: true,
            createdById: adminUser.id,
          },
        });
      }
      this.logger.log('Sample products seeded successfully for HQ company.');
    }

    // 9. Seed Default CRM Pipeline Stages and Sample Records for HQ Company
    const defaultStages = [
      { name: 'New', sequence: 10, isDefault: true },
      { name: 'Qualified', sequence: 20, isDefault: false },
      { name: 'Proposition', sequence: 30, isDefault: false },
      { name: 'Negotiation', sequence: 40, isDefault: false },
    ];

    const stageMap = new Map<string, string>();
    for (const comp of [hqCompany, branchCompany]) {
      for (const st of defaultStages) {
        const stage = await this.prisma.crmStage.upsert({
          where: {
            companyId_name: { companyId: comp.id, name: st.name },
          },
          update: seedOnlyCreates ? {} : { sequence: st.sequence, isDefault: st.isDefault },
          create: {
            tenantId,
            companyId: comp.id,
            name: st.name,
            sequence: st.sequence,
            isActive: true,
            isDefault: st.isDefault,
          },
        });
        if (comp.id === hqCompany.id) {
          stageMap.set(st.name, stage.id);
        }
      }
    }

    const existingCrmCount = await this.prisma.crmRecord.count({
      where: { tenantId, companyId: hqCompany.id },
    });

    if (seedDemo && existingCrmCount === 0) {
      // Find PT Maju Bersama contact
      const majuBersamaContact = await this.prisma.contact.findFirst({
        where: { tenantId, companyId: hqCompany.id, name: 'PT Maju Bersama' },
      });

      // Sample Leads
      const sampleLeads = [
        {
          title: 'Inquiry Pembuatan Portal B2B & Katalog Digital',
          contactName: 'Bambang Wijaya',
          email: 'bambang.wijaya@sentosa-abadi.co.id',
          phone: '+62 811-2233-4455',
          description: 'Kebutuhan integrasi katalog produk B2B dengan sistem pemesanan distributor.',
          source: 'Website',
          priority: 'HIGH' as const,
          expectedRevenue: 45000000,
          probability: 40,
        },
        {
          title: 'Pengadaan Meja Kursi Kantor & Workstation 20 Pax',
          contactName: 'Dewi Lestari',
          email: 'dewi.lestari@cakrawala-solusindo.com',
          phone: '+62 812-9876-5432',
          description: 'Renovasi lantai 3 kantor pusat cabang BSD Tangerang.',
          source: 'Referral',
          priority: 'MEDIUM' as const,
          expectedRevenue: 85000000,
          probability: 50,
        },
        {
          title: 'Pemesanan Seragam Lapangan & Rompi Safety UMKM',
          contactName: 'Hendra Gunawan',
          email: 'hendra@surya-logistik.co.id',
          phone: '+62 813-1122-3344',
          description: 'Pengadaan 150 stel seragam teknisi gudang dan rompi reflector.',
          source: 'Exhibition',
          priority: 'LOW' as const,
          expectedRevenue: 28000000,
          probability: 20,
        },
        {
          title: 'Instalasi Jaringan & CCTV Kantor Baru',
          contactName: 'Ratna Sari',
          email: 'ratna.sari@nusantara-ekspres.id',
          phone: '+62 815-5566-7788',
          description: 'Pemasangan 16 titik IP Camera 4K dan konfigurasi router mikrotik.',
          source: 'Cold Call',
          priority: 'URGENT' as const,
          expectedRevenue: 65000000,
          probability: 70,
        },
      ];

      for (const sl of sampleLeads) {
        await this.prisma.crmRecord.create({
          data: {
            tenantId,
            companyId: hqCompany.id,
            recordType: 'LEAD',
            title: sl.title,
            contactName: sl.contactName,
            email: sl.email,
            phone: sl.phone,
            description: sl.description,
            source: sl.source,
            priority: sl.priority,
            expectedRevenue: sl.expectedRevenue,
            probability: sl.probability,
            status: 'ACTIVE',
            ownerId: adminUser.id,
            createdById: adminUser.id,
          },
        });
      }

      // Sample Opportunities
      const opp1 = await this.prisma.crmRecord.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          recordType: 'OPPORTUNITY',
          title: 'Kontrak Implementasi Nusa ERP Modul Penjualan & Pengadaan',
          contactId: majuBersamaContact?.id || null,
          contactName: majuBersamaContact?.name || 'PT Maju Bersama',
          email: 'kontak@majubersama.id',
          phone: '+62 21 555-0101',
          description: 'Implementasi 25 user core ERP dengan kustomisasi alur approval multi-level.',
          source: 'Referral',
          stageId: stageMap.get('Proposition'),
          ownerId: adminUser.id,
          expectedRevenue: 150000000,
          probability: 75,
          expectedClosingDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          priority: 'HIGH',
          status: 'ACTIVE',
          createdById: adminUser.id,
        },
      });

      const opp2 = await this.prisma.crmRecord.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          recordType: 'OPPORTUNITY',
          title: 'Pengadaan Lisensi Software & Training Karyawan',
          contactName: 'PT Cakrawala Mega Persada',
          email: 'procurement@cakrawala-mega.co.id',
          phone: '+62 21 8899-7766',
          description: 'Paket lisensi 50 kursi kerja dan pelatihan onsite selama 5 hari kerja.',
          source: 'Website',
          stageId: stageMap.get('Negotiation'),
          ownerId: adminUser.id,
          expectedRevenue: 95000000,
          probability: 90,
          expectedClosingDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          priority: 'URGENT',
          status: 'ACTIVE',
          createdById: adminUser.id,
        },
      });

      const opp3 = await this.prisma.crmRecord.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          recordType: 'OPPORTUNITY',
          title: 'Layanan Maintenance Tahunan Server & Database',
          contactName: 'CV Sinergi Solusi',
          email: 'sinergi@solusi.com',
          phone: '+62 31 7766-5544',
          description: 'SLA 4 jam dengan kunjungan berkala bulanan.',
          source: 'Cold Call',
          stageId: stageMap.get('Qualified'),
          ownerId: adminUser.id,
          expectedRevenue: 36000000,
          probability: 50,
          expectedClosingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          priority: 'MEDIUM',
          status: 'ACTIVE',
          createdById: adminUser.id,
        },
      });

      // Sample Activities
      await this.prisma.crmActivity.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          crmRecordId: opp1.id,
          type: 'MEETING',
          title: 'Demo Presentasi Solusi ERP & Flow Approval',
          description: 'Pertemuan langsung di ruang rapat lantai 12 dengan tim IT dan Finance klien.',
          assignedToId: adminUser.id,
          dueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
          status: 'PENDING',
          createdById: adminUser.id,
        },
      });

      await this.prisma.crmActivity.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          crmRecordId: opp2.id,
          type: 'CALL',
          title: 'Follow-up penyesuaian klausul kontrak lisensi',
          description: 'Konfirmasi legalitas draf kontrak dan termin pembayaran uang muka.',
          assignedToId: adminUser.id,
          dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
          status: 'PENDING',
          createdById: adminUser.id,
        },
      });

      await this.prisma.crmActivity.create({
        data: {
          tenantId,
          companyId: hqCompany.id,
          crmRecordId: opp3.id,
          type: 'EMAIL',
          title: 'Kirim dokumen portofolio & company profile',
          description: 'Kirimkan PDF profil perusahaan dan daftar klien industri serupa.',
          assignedToId: adminUser.id,
          dueAt: new Date(Date.now() - 24 * 60 * 60 * 1000), // Overdue by 1 day
          status: 'PENDING',
          createdById: adminUser.id,
        },
      });

      this.logger.log('Sample CRM leads, opportunities, and activities seeded successfully.');
    }

    // 10. Seed Sample Sales Documents (Quotations & Orders) for HQ Company
    const existingSalesCount = await this.prisma.salesOrder.count({
      where: { tenantId, companyId: hqCompany.id },
    });

    if (seedDemo && existingSalesCount === 0) {
      const customerContact = await this.prisma.contact.findFirst({
        where: { tenantId, companyId: hqCompany.id, isCustomer: true },
        include: { addresses: { where: { isPrimary: true }, take: 1 } },
      });

      const sampleProducts = await this.prisma.product.findMany({
        where: { tenantId, companyId: hqCompany.id, isActive: true, canBeSold: true },
        include: { baseUom: true },
        take: 3,
      });

      if (customerContact && sampleProducts.length >= 2) {
        const prod1 = sampleProducts[0];
        const prod2 = sampleProducts[1];
        const addr = customerContact.addresses[0];
        const addrText = addr
          ? `${addr.street}, ${addr.city}, ${addr.province} ${addr.postalCode}`
          : null;

        // Sequence counter initialization
        await this.prisma.companyDocumentSequence.upsert({
          where: {
            companyId_type_year: {
              companyId: hqCompany.id,
              type: 'SALES_ORDER',
              year: 2026,
            },
          },
          update: { lastNumber: 3 },
          create: {
            tenantId,
            companyId: hqCompany.id,
            type: 'SALES_ORDER',
            year: 2026,
            lastNumber: 3,
          },
        });

        // 1. Confirmed Order
        const qty1 = new Prisma.Decimal(2);
        const price1 = prod1.salePrice;
        const sub1 = qty1.mul(price1);
        const disc1 = sub1.mul(0.05).toDecimalPlaces(2);
        const tot1 = sub1.sub(disc1);

        const qty2 = new Prisma.Decimal(1);
        const price2 = prod2.salePrice;
        const sub2 = qty2.mul(price2);
        const disc2 = new Prisma.Decimal(0);
        const tot2 = sub2.sub(disc2);

        const orderSubtotal = sub1.add(sub2);
        const orderDiscount = disc1.add(disc2);
        const orderTotal = orderSubtotal.sub(orderDiscount);

        await this.prisma.salesOrder.create({
          data: {
            tenantId,
            companyId: hqCompany.id,
            documentNumber: 'SO/2026/000001',
            customerId: customerContact.id,
            status: 'CONFIRMED',
            quotationDate: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
            confirmedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
            currencyCode: 'IDR',
            customerNameSnapshot: customerContact.name,
            customerAddressSnapshot: addrText,
            customerPhoneSnapshot: customerContact.phone || customerContact.mobile || null,
            customerEmailSnapshot: customerContact.email || null,
            subtotal: orderSubtotal,
            discountTotal: orderDiscount,
            totalAmount: orderTotal,
            notes: 'Pesanan resmi pengadaan perangkat lunak dan layanan instalasi.',
            termsAndConditions: 'Pembayaran DP 50%, pelunasan 14 hari kerja setelah instalasi.',
            createdById: adminUser.id,
            lines: {
              create: [
                {
                  tenantId,
                  companyId: hqCompany.id,
                  sequence: 10,
                  productId: prod1.id,
                  productNameSnapshot: prod1.name,
                  productSkuSnapshot: prod1.internalReference,
                  description: 'Paket lisensi sistem operasional bisnis',
                  quantity: qty1,
                  uomId: prod1.baseUomId,
                  uomNameSnapshot: prod1.baseUom.name,
                  unitPrice: price1,
                  discountPercent: new Prisma.Decimal(5),
                  subtotal: sub1,
                  discountAmount: disc1,
                  totalAmount: tot1,
                },
                {
                  tenantId,
                  companyId: hqCompany.id,
                  sequence: 20,
                  productId: prod2.id,
                  productNameSnapshot: prod2.name,
                  productSkuSnapshot: prod2.internalReference,
                  description: 'Jasa konfigurasi server dan pendampingan teknis',
                  quantity: qty2,
                  uomId: prod2.baseUomId,
                  uomNameSnapshot: prod2.baseUom.name,
                  unitPrice: price2,
                  discountPercent: new Prisma.Decimal(0),
                  subtotal: sub2,
                  discountAmount: disc2,
                  totalAmount: tot2,
                },
              ],
            },
          },
        });

        // 2. Sent Quotation
        const qSub = prod1.salePrice.mul(5);
        await this.prisma.salesOrder.create({
          data: {
            tenantId,
            companyId: hqCompany.id,
            documentNumber: 'SO/2026/000002',
            customerId: customerContact.id,
            status: 'SENT',
            quotationDate: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
            expirationDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
            currencyCode: 'IDR',
            customerNameSnapshot: customerContact.name,
            customerAddressSnapshot: addrText,
            customerPhoneSnapshot: customerContact.phone || customerContact.mobile || null,
            customerEmailSnapshot: customerContact.email || null,
            subtotal: qSub,
            discountTotal: new Prisma.Decimal(0),
            totalAmount: qSub,
            notes: 'Penawaran harga resmi untuk implementasi sistem tahap 2.',
            createdById: adminUser.id,
            lines: {
              create: [
                {
                  tenantId,
                  companyId: hqCompany.id,
                  sequence: 10,
                  productId: prod1.id,
                  productNameSnapshot: prod1.name,
                  productSkuSnapshot: prod1.internalReference,
                  description: 'Pengadaan unit operasional tambahan',
                  quantity: new Prisma.Decimal(5),
                  uomId: prod1.baseUomId,
                  uomNameSnapshot: prod1.baseUom.name,
                  unitPrice: prod1.salePrice,
                  discountPercent: new Prisma.Decimal(0),
                  subtotal: qSub,
                  discountAmount: new Prisma.Decimal(0),
                  totalAmount: qSub,
                },
              ],
            },
          },
        });

        // 3. Draft Quotation
        const draftSub = prod2.salePrice.mul(1);
        await this.prisma.salesOrder.create({
          data: {
            tenantId,
            companyId: hqCompany.id,
            documentNumber: 'SO/2026/000003',
            customerId: customerContact.id,
            status: 'DRAFT',
            quotationDate: new Date(),
            expirationDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            currencyCode: 'IDR',
            customerNameSnapshot: customerContact.name,
            customerAddressSnapshot: addrText,
            customerPhoneSnapshot: customerContact.phone || customerContact.mobile || null,
            customerEmailSnapshot: customerContact.email || null,
            subtotal: draftSub,
            discountTotal: new Prisma.Decimal(0),
            totalAmount: draftSub,
            notes: 'Draft penawaran paket konsultasi bulanan.',
            createdById: adminUser.id,
            lines: {
              create: [
                {
                  tenantId,
                  companyId: hqCompany.id,
                  sequence: 10,
                  productId: prod2.id,
                  productNameSnapshot: prod2.name,
                  productSkuSnapshot: prod2.internalReference,
                  description: 'Paket konsultasi teknis',
                  quantity: new Prisma.Decimal(1),
                  uomId: prod2.baseUomId,
                  uomNameSnapshot: prod2.baseUom.name,
                  unitPrice: prod2.salePrice,
                  discountPercent: new Prisma.Decimal(0),
                  subtotal: draftSub,
                  discountAmount: new Prisma.Decimal(0),
                  totalAmount: draftSub,
                },
              ],
            },
          },
        });

        this.logger.log('Sample Sales quotations and orders seeded successfully.');
      }
    }

    this.logger.log('Development bootstrap ready: admin@nusa.erp, staff@nusa.erp, core modules, contacts, products, CRM, and Sales seeded successfully.');
  }

  /** Development staff login (staff@nusa.erp), assigned only to the branch company with the employee role. */
  private async seedDevelopmentStaff(tenantId: string, employeeRoleId: string, branchCompanyId: string) {
    const staffEmail = 'staff@nusa.erp';
    let staffUser = await this.prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: staffEmail } },
    });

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

    const staffMembership = await this.prisma.membership.upsert({
      where: {
        userId_companyId: { userId: staffUser.id, companyId: branchCompanyId },
      },
      update: { isActive: true },
      create: {
        tenantId,
        userId: staffUser.id,
        companyId: branchCompanyId,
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
  }

  /** A production account that still has the documented development password is a known login: say so loudly at boot. */
  private warnIfDefaultPassword(email: string, passwordHash: string, knownPassword: string) {
    if (PasswordUtil.verify(knownPassword, passwordHash)) {
      this.logger.error(
        `SECURITY: ${email} still uses the documented development password. Change it now (PATCH /users/:id) before exposing this server.`,
      );
    }
  }
}


