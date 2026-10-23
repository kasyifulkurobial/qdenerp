import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['pos.read'];

export const posManifest: ModuleManifest = {
  id: 'pos',
  name: 'Point of Sale',
  version: '1.0.0',
  summary: 'Kasir toko: sesi kasir, keranjang, pembayaran tunai/transfer/QRIS manual, struk, dan retur',
  description:
    'Penjualan ritel langsung di kasir. Stok berkurang melalui Inventory dan penjualan dijurnal melalui buku besar Accounting. Pembayaran transfer dan QRIS dikonfirmasi manual oleh kasir; tidak ada payment gateway. Struk bukan faktur pajak.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 80,
  isCore: false,
  // Completed sales need stock (Inventory) and the ledger (Accounting → Invoicing); products are the catalog
  dependencies: ['products', 'inventory', 'accounting'],
  capabilities: ['pos.registers', 'pos.sessions', 'pos.checkout', 'pos.refunds', 'pos.receipts', 'pos.reports'],
  icon: 'mdi-storefront-outline',
  color: '#79A88B',
  permissions: [
    { code: 'pos.read', name: 'Lihat POS', description: 'Melihat kasir, sesi, pesanan, dan pembayaran POS', category: 'Point of Sale' },
    { code: 'pos.sell', name: 'Berjualan di Kasir', description: 'Membuat transaksi penjualan di sesi kasir sendiri', category: 'Point of Sale' },
    { code: 'pos.payments.verify', name: 'Konfirmasi Pembayaran Non-Tunai', description: 'Mengonfirmasi transfer/QRIS yang sudah diperiksa dananya', category: 'Point of Sale' },
    { code: 'pos.orders.refund', name: 'Retur & Refund POS', description: 'Memproses retur barang dan pengembalian dana', category: 'Point of Sale' },
    { code: 'pos.sessions.open', name: 'Buka Sesi Kasir', description: 'Membuka sesi kasir dengan kas awal', category: 'Point of Sale' },
    { code: 'pos.sessions.close', name: 'Tutup Sesi Kasir', description: 'Menghitung kas dan menutup sesi kasir sendiri', category: 'Point of Sale' },
    { code: 'pos.sessions.manage', name: 'Kelola Semua Sesi', description: 'Mengambil alih dan menutup sesi kasir pengguna lain', category: 'Point of Sale' },
    { code: 'pos.config.manage', name: 'Kelola Konfigurasi POS', description: 'Mengatur kasir dan metode pembayaran', category: 'Point of Sale' },
    { code: 'pos.reports.read', name: 'Lihat Laporan POS', description: 'Melihat laporan penjualan kasir', category: 'Point of Sale' },
  ],
  navigation: [
    { id: 'pos-overview', label: 'Ringkasan', icon: 'mdi-view-dashboard-outline', path: '/pos/overview', order: 10, permissions: READ },
    { id: 'pos-register', label: 'Buka Kasir', icon: 'mdi-cash-register', path: '/pos/register', order: 20, permissions: ['pos.sell'] },
    { id: 'pos-orders', label: 'Pesanan', icon: 'mdi-receipt-text-outline', path: '/pos/orders', order: 30, permissions: READ },
    { id: 'pos-sessions', label: 'Sesi', icon: 'mdi-account-clock-outline', path: '/pos/sessions', order: 40, permissions: READ },
    { id: 'pos-payments', label: 'Pembayaran', icon: 'mdi-cash-multiple', path: '/pos/payments', order: 50, permissions: READ },
    { id: 'pos-reporting', label: 'Laporan', icon: 'mdi-chart-box-outline', path: '/pos/reporting', order: 60, permissions: ['pos.reports.read'] },
    { id: 'pos-configuration', label: 'Pengaturan', icon: 'mdi-cog-outline', path: '/pos/configuration', order: 70, permissions: READ },
  ],
};
