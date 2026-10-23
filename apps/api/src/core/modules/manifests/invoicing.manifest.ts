import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['invoicing.read'];

export const invoicingManifest: ModuleManifest = {
  id: 'invoicing',
  name: 'Invoicing',
  version: '1.0.0',
  summary: 'Faktur pelanggan, uang muka, tagihan vendor, nota kredit, dan pembayaran dengan jurnal berpasangan',
  description:
    'Penagihan dan pembayaran yang setiap perubahan statusnya didukung jurnal debit-kredit seimbang. Fondasi buku besar minimal, bukan modul akuntansi lengkap.',
  author: 'Nusa ERP Finance Team',
  edition: 'community',
  category: 'finance',
  sequence: 60,
  isCore: false,
  dependencies: ['contacts'],
  capabilities: ['invoicing.customer_invoices', 'invoicing.down_payments', 'invoicing.vendor_bills', 'invoicing.credit_notes', 'invoicing.payments', 'invoicing.ledger'],
  icon: 'mdi-receipt-text-outline',
  color: '#79A88B',
  permissions: [
    { code: 'invoicing.read', name: 'Lihat Faktur & Tagihan', description: 'Melihat faktur pelanggan, tagihan vendor, dan nota kredit', category: 'Invoicing' },
    { code: 'invoicing.create', name: 'Buat Faktur & Tagihan', description: 'Membuat draf faktur, tagihan, uang muka, dan nota kredit', category: 'Invoicing' },
    { code: 'invoicing.update', name: 'Ubah Draf', description: 'Mengubah draf faktur dan tagihan', category: 'Invoicing' },
    { code: 'invoicing.post', name: 'Posting Dokumen', description: 'Memposting faktur, tagihan, dan nota kredit ke jurnal', category: 'Invoicing' },
    { code: 'invoicing.cancel', name: 'Batalkan Dokumen', description: 'Membatalkan dokumen dan pembayaran melalui jurnal pembalik', category: 'Invoicing' },
    { code: 'invoicing.manage', name: 'Kelola Konfigurasi Keuangan', description: 'Mengelola akun dan jurnal kas/bank', category: 'Invoicing' },
    { code: 'invoicing.payments.register', name: 'Catat Pembayaran', description: 'Mencatat pembayaran masuk dan keluar', category: 'Invoicing' },
    { code: 'invoicing.payments.read', name: 'Lihat Pembayaran', description: 'Melihat daftar dan detail pembayaran', category: 'Invoicing' },
    { code: 'invoicing.reports.read', name: 'Lihat Laporan Piutang & Utang', description: 'Melihat saldo piutang dan utang per mitra', category: 'Invoicing' },
  ],
  navigation: [
    { id: 'invoicing-overview', label: 'Ringkasan', icon: 'mdi-view-dashboard-outline', path: '/invoicing/overview', order: 10, permissions: READ },
    { id: 'invoicing-customer-invoices', label: 'Faktur Pelanggan', icon: 'mdi-receipt-text-outline', path: '/invoicing/customer-invoices', order: 20, permissions: READ },
    { id: 'invoicing-vendor-bills', label: 'Tagihan Vendor', icon: 'mdi-file-document-arrow-right-outline', path: '/invoicing/vendor-bills', order: 30, permissions: READ },
    { id: 'invoicing-payments', label: 'Pembayaran', icon: 'mdi-cash-multiple', path: '/invoicing/payments', order: 40, permissions: ['invoicing.payments.read'] },
    { id: 'invoicing-credit-notes', label: 'Nota Kredit', icon: 'mdi-file-undo-outline', path: '/invoicing/credit-notes', order: 50, permissions: READ },
    { id: 'invoicing-reporting', label: 'Laporan', icon: 'mdi-chart-box-outline', path: '/invoicing/reporting', order: 60, permissions: ['invoicing.reports.read'] },
    { id: 'invoicing-configuration', label: 'Pengaturan', icon: 'mdi-cog-outline', path: '/invoicing/configuration', order: 70, permissions: READ },
  ],
};
