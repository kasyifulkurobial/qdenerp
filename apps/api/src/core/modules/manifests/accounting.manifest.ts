import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['accounting.read'];

export const accountingManifest: ModuleManifest = {
  id: 'accounting',
  name: 'Accounting',
  version: '1.0.0',
  summary: 'Bagan akun, jurnal umum, buku besar, laporan keuangan dasar, rekonsiliasi bank, dan pencocokan tiga arah',
  description:
    'Akuntansi berpasangan di atas buku besar Invoicing: jurnal manual, periode terkunci, buku besar, neraca saldo, laba rugi, neraca, rekonsiliasi bank manual, dan pencocokan PO–penerimaan–tagihan. Bukan laporan yang tersertifikasi.',
  author: 'Nusa ERP Finance Team',
  edition: 'community',
  category: 'finance',
  sequence: 70,
  isCore: false,
  dependencies: ['invoicing'],
  capabilities: ['accounting.chart', 'accounting.entries', 'accounting.ledger', 'accounting.reports', 'accounting.reconciliation', 'accounting.bill_matching', 'accounting.periods'],
  icon: 'mdi-book-open-variant',
  color: '#79A88B',
  permissions: [
    { code: 'accounting.read', name: 'Lihat Akuntansi', description: 'Melihat akun, jurnal, buku besar, dan rekonsiliasi', category: 'Accounting' },
    { code: 'accounting.entries.create', name: 'Buat Jurnal Manual', description: 'Membuat dan mengubah draf jurnal manual', category: 'Accounting' },
    { code: 'accounting.entries.post', name: 'Posting Jurnal Manual', description: 'Memposting jurnal manual ke buku besar', category: 'Accounting' },
    { code: 'accounting.entries.reverse', name: 'Balik Jurnal', description: 'Membalik jurnal manual yang sudah diposting', category: 'Accounting' },
    { code: 'accounting.accounts.manage', name: 'Kelola Bagan Akun', description: 'Membuat, mengubah, dan mengarsipkan akun', category: 'Accounting' },
    { code: 'accounting.journals.manage', name: 'Kelola Jurnal & Kebijakan', description: 'Mengatur jurnal dan kebijakan pencocokan tagihan', category: 'Accounting' },
    { code: 'accounting.reconcile', name: 'Rekonsiliasi & Pencocokan', description: 'Mencatat mutasi bank, rekonsiliasi, dan menyetujui pengecualian pencocokan', category: 'Accounting' },
    { code: 'accounting.periods.manage', name: 'Kelola Periode', description: 'Membuat, mengunci, dan membuka periode akuntansi', category: 'Accounting' },
    { code: 'accounting.reports.read', name: 'Lihat Laporan Keuangan', description: 'Melihat neraca saldo, laba rugi, dan neraca', category: 'Accounting' },
  ],
  navigation: [
    { id: 'accounting-overview', label: 'Ringkasan', icon: 'mdi-view-dashboard-outline', path: '/accounting/overview', order: 10, permissions: READ },
    { id: 'accounting-accounts', label: 'Bagan Akun', icon: 'mdi-file-tree-outline', path: '/accounting/accounts', order: 20, permissions: READ },
    { id: 'accounting-entries', label: 'Jurnal', icon: 'mdi-notebook-edit-outline', path: '/accounting/entries', order: 30, permissions: READ },
    { id: 'accounting-ledger', label: 'Buku Besar', icon: 'mdi-book-open-page-variant-outline', path: '/accounting/ledger', order: 40, permissions: READ },
    { id: 'accounting-bank', label: 'Kas & Bank', icon: 'mdi-bank-outline', path: '/accounting/bank', order: 50, permissions: READ },
    { id: 'accounting-reconciliation', label: 'Rekonsiliasi', icon: 'mdi-check-all', path: '/accounting/reconciliation', order: 60, permissions: ['accounting.reconcile'] },
    { id: 'accounting-matching', label: 'Pencocokan Tagihan', icon: 'mdi-compare-horizontal', path: '/accounting/matching', order: 70, permissions: READ },
    { id: 'accounting-reports', label: 'Laporan Keuangan', icon: 'mdi-chart-box-outline', path: '/accounting/reports', order: 80, permissions: ['accounting.reports.read'] },
    { id: 'accounting-periods', label: 'Periode Akuntansi', icon: 'mdi-calendar-lock-outline', path: '/accounting/periods', order: 90, permissions: READ },
    { id: 'accounting-configuration', label: 'Pengaturan', icon: 'mdi-cog-outline', path: '/accounting/configuration', order: 100, permissions: READ },
  ],
};
