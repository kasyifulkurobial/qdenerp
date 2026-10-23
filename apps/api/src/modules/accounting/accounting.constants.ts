import { FinancialAccountType } from '@prisma/client';

export const ACCOUNTING_MODULE_ID = 'accounting';

export const REPORT_GROUPS: Record<FinancialAccountType, string[]> = {
  ASSET: ['CURRENT_ASSET', 'FIXED_ASSET', 'OTHER_ASSET'],
  LIABILITY: ['CURRENT_LIABILITY', 'LONG_TERM_LIABILITY'],
  EQUITY: ['EQUITY', 'RETAINED_EARNINGS'],
  INCOME: ['OPERATING_REVENUE', 'OTHER_INCOME'],
  EXPENSE: ['COST_OF_SALES', 'OPERATING_EXPENSE', 'OTHER_EXPENSE'],
};

export const DEFAULT_GROUP: Record<FinancialAccountType, string> = {
  ASSET: 'CURRENT_ASSET',
  LIABILITY: 'CURRENT_LIABILITY',
  EQUITY: 'EQUITY',
  INCOME: 'OPERATING_REVENUE',
  EXPENSE: 'OPERATING_EXPENSE',
};

export const GROUP_LABELS: Record<string, string> = {
  CURRENT_ASSET: 'Aset Lancar',
  FIXED_ASSET: 'Aset Tetap',
  OTHER_ASSET: 'Aset Lainnya',
  CURRENT_LIABILITY: 'Liabilitas Jangka Pendek',
  LONG_TERM_LIABILITY: 'Liabilitas Jangka Panjang',
  EQUITY: 'Ekuitas',
  RETAINED_EARNINGS: 'Saldo Laba',
  OPERATING_REVENUE: 'Pendapatan Usaha',
  OTHER_INCOME: 'Pendapatan Lain-lain',
  COST_OF_SALES: 'Beban Pokok / Pembelian',
  OPERATING_EXPENSE: 'Beban Operasional',
  OTHER_EXPENSE: 'Beban Lain-lain',
};

/**
 * Minimal Indonesian-oriented starter chart for UMKM. Added only on explicit request and only for
 * missing codes; the Phase 11 operational accounts (1010, 1020, 1100, 1300, 2100, 2200, 4100, 5100)
 * are created by LedgerService. No claim of compliance with PSAK / SAK EMKM is made.
 */
export const STARTER_CHART: Array<{ code: string; name: string; type: FinancialAccountType; group: string; reconcilable?: boolean }> = [
  { code: '1200', name: 'Persediaan Barang Dagang', type: 'ASSET', group: 'CURRENT_ASSET' },
  { code: '1400', name: 'Biaya Dibayar di Muka', type: 'ASSET', group: 'CURRENT_ASSET' },
  { code: '1500', name: 'Aset Tetap - Peralatan', type: 'ASSET', group: 'FIXED_ASSET' },
  { code: '1590', name: 'Akumulasi Penyusutan Peralatan', type: 'ASSET', group: 'FIXED_ASSET' },
  { code: '2300', name: 'Utang Lain-lain', type: 'LIABILITY', group: 'CURRENT_LIABILITY' },
  { code: '2400', name: 'Utang Gaji', type: 'LIABILITY', group: 'CURRENT_LIABILITY' },
  { code: '2600', name: 'Utang Bank Jangka Panjang', type: 'LIABILITY', group: 'LONG_TERM_LIABILITY' },
  { code: '3100', name: 'Modal Disetor', type: 'EQUITY', group: 'EQUITY' },
  { code: '3200', name: 'Saldo Laba', type: 'EQUITY', group: 'RETAINED_EARNINGS' },
  { code: '3900', name: 'Ekuitas Saldo Awal', type: 'EQUITY', group: 'EQUITY' },
  { code: '4900', name: 'Pendapatan Lain-lain', type: 'INCOME', group: 'OTHER_INCOME' },
  { code: '6100', name: 'Beban Gaji', type: 'EXPENSE', group: 'OPERATING_EXPENSE' },
  { code: '6200', name: 'Beban Sewa', type: 'EXPENSE', group: 'OPERATING_EXPENSE' },
  { code: '6300', name: 'Beban Listrik, Air & Internet', type: 'EXPENSE', group: 'OPERATING_EXPENSE' },
  { code: '6400', name: 'Beban Penyusutan', type: 'EXPENSE', group: 'OPERATING_EXPENSE' },
  { code: '6800', name: 'Beban Administrasi Bank', type: 'EXPENSE', group: 'OTHER_EXPENSE' },
  { code: '6900', name: 'Beban Lain-lain', type: 'EXPENSE', group: 'OTHER_EXPENSE' },
];

/** Natural side: positive balance (debit − credit) for these types, negative for the others. */
export const DEBIT_NATURE: FinancialAccountType[] = ['ASSET', 'EXPENSE'];

// Shared with other modules since Phase 15
export { utcTimestamp } from '../../common/sql/utc-timestamp';
