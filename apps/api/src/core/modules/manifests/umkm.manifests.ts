import { ModuleManifest } from '@nusa-erp/core-manifest';

/**
 * Phase 14 optional UMKM business applications. None is installed by bootstrap: a tenant enables what it
 * needs from the module registry. Each extends existing modules instead of duplicating their data.
 */

export const retailManifest: ModuleManifest = {
  id: 'retail',
  name: 'Retail',
  version: '1.0.0',
  summary: 'Katalog ritel, varian produk, daftar harga, dan cek barcode untuk toko',
  description: 'Daftar harga dengan prioritas deterministik yang dipakai otomatis oleh POS, katalog varian dengan stok dan harga berlaku.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 90,
  isCore: false,
  dependencies: ['products', 'inventory', 'pos'],
  capabilities: ['retail.catalog', 'retail.pricelists'],
  icon: 'mdi-shopping-outline',
  color: '#79A88B',
  permissions: [
    { code: 'retail.read', name: 'Lihat Retail', description: 'Melihat katalog ritel dan daftar harga', category: 'Retail' },
    { code: 'retail.pricelists.manage', name: 'Kelola Daftar Harga', description: 'Membuat dan mengubah daftar harga', category: 'Retail' },
  ],
  navigation: [
    { id: 'retail-catalog', label: 'Katalog', icon: 'mdi-view-grid-outline', path: '/retail/catalog', order: 10, permissions: ['retail.read'] },
    { id: 'retail-variants', label: 'Varian Produk', icon: 'mdi-shape-outline', path: '/retail/templates', order: 20, permissions: ['retail.read'] },
    { id: 'retail-pricelists', label: 'Daftar Harga', icon: 'mdi-tag-multiple-outline', path: '/retail/price-lists', order: 30, permissions: ['retail.read'] },
  ],
};

export const restaurantManifest: ModuleManifest = {
  id: 'restaurant',
  name: 'Restaurant',
  version: '1.0.0',
  summary: 'Meja, pesanan dine-in/takeaway, tiket dapur, dan pembayaran lewat POS',
  description: 'Pesanan restoran dikirim ke dapur sebagai tiket dan dibayar melalui kasir POS. Stok berkurang hanya lewat POS untuk menu bertipe barang; resep/bahan baku belum didukung.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 91,
  isCore: false,
  dependencies: ['pos', 'products'],
  capabilities: ['restaurant.tables', 'restaurant.orders', 'restaurant.kitchen'],
  icon: 'mdi-silverware-fork-knife',
  color: '#79A88B',
  permissions: [
    { code: 'restaurant.read', name: 'Lihat Restoran', description: 'Melihat meja, pesanan, dan tiket dapur', category: 'Restaurant' },
    { code: 'restaurant.orders.manage', name: 'Kelola Pesanan Restoran', description: 'Membuat pesanan, mengirim ke dapur, dan menagih', category: 'Restaurant' },
    { code: 'restaurant.kitchen', name: 'Layar Dapur', description: 'Mengubah status persiapan tiket dapur', category: 'Restaurant' },
    { code: 'restaurant.config.manage', name: 'Kelola Meja & Area', description: 'Mengatur area makan dan meja', category: 'Restaurant' },
  ],
  navigation: [
    { id: 'restaurant-floor', label: 'Meja', icon: 'mdi-table-furniture', path: '/restaurant/floor', order: 10, permissions: ['restaurant.read'] },
    { id: 'restaurant-orders', label: 'Pesanan', icon: 'mdi-receipt-text-outline', path: '/restaurant/orders', order: 20, permissions: ['restaurant.read'] },
    { id: 'restaurant-kitchen', label: 'Dapur', icon: 'mdi-chef-hat', path: '/restaurant/kitchen', order: 30, permissions: ['restaurant.read'] },
    { id: 'restaurant-configuration', label: 'Pengaturan', icon: 'mdi-cog-outline', path: '/restaurant/configuration', order: 40, permissions: ['restaurant.read'] },
  ],
};

export const garmentManifest: ModuleManifest = {
  id: 'garment',
  name: 'Garment',
  version: '1.0.0',
  summary: 'Model garmen, matriks ukuran, pesanan konveksi, dan perintah produksi',
  description: 'Matriks ukuran × warna di atas varian produk untuk membuat penawaran penjualan, plus perintah kerja produksi. Progres produksi bersifat pelacakan operasional: tidak ada posting stok bahan maupun barang jadi.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'operations',
  sequence: 92,
  isCore: false,
  dependencies: ['products', 'sales', 'inventory'],
  capabilities: ['garment.models', 'garment.matrix', 'garment.production'],
  icon: 'mdi-tshirt-crew-outline',
  color: '#79A88B',
  permissions: [
    { code: 'garment.read', name: 'Lihat Garmen', description: 'Melihat model dan perintah produksi', category: 'Garment' },
    { code: 'garment.models.manage', name: 'Kelola Model Garmen', description: 'Membuat model garmen', category: 'Garment' },
    { code: 'garment.orders.create', name: 'Buat Pesanan Matriks', description: 'Membuat penawaran penjualan dari matriks ukuran', category: 'Garment' },
    { code: 'garment.production.manage', name: 'Kelola Produksi', description: 'Membuat dan memperbarui perintah kerja produksi', category: 'Garment' },
  ],
  navigation: [
    { id: 'garment-models', label: 'Model', icon: 'mdi-tshirt-crew-outline', path: '/garment/models', order: 10, permissions: ['garment.read'] },
    { id: 'garment-work-orders', label: 'Produksi', icon: 'mdi-factory', path: '/garment/work-orders', order: 20, permissions: ['garment.read'] },
  ],
};

export const serviceProjectsManifest: ModuleManifest = {
  id: 'service-projects',
  name: 'Service Projects',
  version: '1.0.0',
  summary: 'Proyek pelanggan, tugas, milestone, dan timesheet',
  description: 'Proyek jasa dengan tugas (daftar/kanban), milestone, dan pencatatan waktu dengan persetujuan. Penawaran dan faktur terkait dibaca dari Sales Order yang ditautkan; tidak ada penagihan otomatis dari timesheet.',
  author: 'Nusa ERP Services Team',
  edition: 'community',
  category: 'operations',
  sequence: 93,
  isCore: false,
  dependencies: ['contacts'],
  capabilities: ['projects.tasks', 'projects.milestones', 'projects.timesheets'],
  icon: 'mdi-briefcase-check-outline',
  color: '#79A88B',
  permissions: [
    { code: 'projects.read', name: 'Lihat Proyek', description: 'Melihat proyek, tugas, dan timesheet', category: 'Projects' },
    { code: 'projects.manage', name: 'Kelola Proyek', description: 'Membuat proyek, milestone, dan tugas', category: 'Projects' },
    { code: 'projects.tasks.update', name: 'Perbarui Tugas', description: 'Mengubah status dan isi tugas', category: 'Projects' },
    { code: 'projects.time.log', name: 'Catat Waktu', description: 'Mencatat timesheet sendiri', category: 'Projects' },
    { code: 'projects.time.approve', name: 'Setujui Timesheet', description: 'Menyetujui atau menolak timesheet', category: 'Projects' },
  ],
  navigation: [
    { id: 'projects-list', label: 'Proyek', icon: 'mdi-briefcase-outline', path: '/projects', order: 10, permissions: ['projects.read'] },
    { id: 'projects-tasks', label: 'Tugas Saya', icon: 'mdi-checkbox-marked-circle-outline', path: '/projects/tasks', order: 20, permissions: ['projects.read'] },
    { id: 'projects-timesheets', label: 'Catatan Waktu', icon: 'mdi-timer-outline', path: '/projects/timesheets', order: 30, permissions: ['projects.read'] },
  ],
};
