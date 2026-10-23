import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['inventory.read'];

export const inventoryManifest: ModuleManifest = {
  id: 'inventory',
  name: 'Inventory',
  version: '1.0.0',
  summary: 'Gudang, lokasi stok, penerimaan, pengiriman, transfer internal, dan penyesuaian stok',
  description:
    'Manajemen persediaan multi-gudang dengan buku mutasi stok yang dapat diaudit. Stok tersedia selalu dihitung dari mutasi yang telah diposting.',
  author: 'Nusa ERP Operations Team',
  edition: 'community',
  category: 'operations',
  sequence: 50,
  isCore: false,
  dependencies: ['products'],
  capabilities: [
    'inventory.warehouses',
    'inventory.locations',
    'inventory.receipts',
    'inventory.deliveries',
    'inventory.transfers',
    'inventory.adjustments',
    'inventory.reservations',
    'inventory.reports',
  ],
  icon: 'mdi-warehouse',
  color: '#79A88B',
  permissions: [
    { code: 'inventory.read', name: 'Lihat Inventori', description: 'Melihat gudang, lokasi, operasi stok, dan mutasi', category: 'Inventori' },
    { code: 'inventory.manage', name: 'Kelola Penuh Inventori', description: 'Membatalkan operasi stok dan akses administratif inventori', category: 'Inventori' },
    { code: 'inventory.receipts.create', name: 'Proses Penerimaan Barang', description: 'Membuat dan memvalidasi penerimaan barang', category: 'Inventori' },
    { code: 'inventory.deliveries.create', name: 'Proses Pengiriman Barang', description: 'Membuat dan memvalidasi pengiriman barang', category: 'Inventori' },
    { code: 'inventory.transfers.create', name: 'Buat Transfer Internal', description: 'Membuat draf transfer stok antar lokasi', category: 'Inventori' },
    { code: 'inventory.transfers.validate', name: 'Validasi Transfer Internal', description: 'Memposting transfer stok antar lokasi', category: 'Inventori' },
    { code: 'inventory.adjustments.manage', name: 'Kelola Penyesuaian Stok', description: 'Membuat dan memposting penyesuaian stok', category: 'Inventori' },
    { code: 'inventory.warehouses.manage', name: 'Kelola Gudang & Lokasi', description: 'Membuat dan mengubah gudang serta lokasi stok', category: 'Inventori' },
    { code: 'inventory.reports.read', name: 'Lihat Laporan Inventori', description: 'Melihat laporan stok per produk, gudang, dan lokasi', category: 'Inventori' },
  ],
  navigation: [
    { id: 'inventory-overview', label: 'Ringkasan', icon: 'mdi-view-dashboard-outline', path: '/inventory/overview', order: 10, permissions: READ },
    { id: 'inventory-operations', label: 'Operasi', icon: 'mdi-swap-horizontal', path: '/inventory/operations', order: 20, permissions: READ },
    { id: 'inventory-receipts', label: 'Penerimaan', icon: 'mdi-tray-arrow-down', path: '/inventory/receipts', order: 30, permissions: READ },
    { id: 'inventory-deliveries', label: 'Pengiriman', icon: 'mdi-truck-delivery-outline', path: '/inventory/deliveries', order: 40, permissions: READ },
    { id: 'inventory-transfers', label: 'Transfer Internal', icon: 'mdi-transfer', path: '/inventory/transfers', order: 50, permissions: READ },
    { id: 'inventory-adjustments', label: 'Penyesuaian', icon: 'mdi-scale-balance', path: '/inventory/adjustments', order: 60, permissions: READ },
    { id: 'inventory-products', label: 'Stok Produk', icon: 'mdi-package-variant-closed', path: '/inventory/products', order: 70, permissions: ['inventory.reports.read'] },
    { id: 'inventory-movements', label: 'Mutasi Stok', icon: 'mdi-history', path: '/inventory/movements', order: 80, permissions: READ },
    { id: 'inventory-reporting', label: 'Laporan', icon: 'mdi-chart-box-outline', path: '/inventory/reporting', order: 90, permissions: ['inventory.reports.read'] },
    { id: 'inventory-warehouses', label: 'Gudang', icon: 'mdi-warehouse', path: '/inventory/warehouses', order: 100, permissions: READ },
    { id: 'inventory-locations', label: 'Lokasi', icon: 'mdi-map-marker-radius-outline', path: '/inventory/locations', order: 110, permissions: READ },
  ],
};
