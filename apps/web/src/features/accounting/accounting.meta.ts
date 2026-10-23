import type { BillMatchClass, FinancialAccountType, ManualEntryStatus, ReportGroup, StatementLineStatus } from '@nusa-erp/core-manifest';

export { formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

type Tone = { label: string; color: string; bg: string };

const NEUTRAL = { color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
const INFO = { color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' };
const SUCCESS = { color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const WARNING = { color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' };
const ERROR = { color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

export const ACCOUNT_TYPE_LABELS: Record<FinancialAccountType, string> = {
  ASSET: 'Aset',
  LIABILITY: 'Liabilitas',
  EQUITY: 'Ekuitas',
  INCOME: 'Pendapatan',
  EXPENSE: 'Beban',
};

/** Mirrors the server's allowed report groups per account type. */
export const REPORT_GROUPS: Record<FinancialAccountType, ReportGroup[]> = {
  ASSET: ['CURRENT_ASSET', 'FIXED_ASSET', 'OTHER_ASSET'],
  LIABILITY: ['CURRENT_LIABILITY', 'LONG_TERM_LIABILITY'],
  EQUITY: ['EQUITY', 'RETAINED_EARNINGS'],
  INCOME: ['OPERATING_REVENUE', 'OTHER_INCOME'],
  EXPENSE: ['COST_OF_SALES', 'OPERATING_EXPENSE', 'OTHER_EXPENSE'],
};

export const GROUP_LABELS: Record<ReportGroup, string> = {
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

export const ROLE_LABELS: Record<string, string> = {
  CASH: 'Kas',
  BANK: 'Bank',
  RECEIVABLE: 'Piutang usaha',
  STOCK_PURCHASE_CLEARING: 'Penampung pembelian barang',
  PAYABLE: 'Utang usaha',
  CUSTOMER_DOWN_PAYMENT: 'Uang muka pelanggan',
  SALES_REVENUE: 'Pendapatan penjualan',
  PURCHASE_EXPENSE: 'Beban pembelian',
};

export const ENTRY_STATUS_META: Record<ManualEntryStatus, Tone> = {
  DRAFT: { label: 'Draf', ...NEUTRAL },
  POSTED: { label: 'Diposting', ...INFO },
  REVERSED: { label: 'Dibalik', ...WARNING },
  CANCELLED: { label: 'Dibatalkan', ...ERROR },
};

export const STATEMENT_STATUS_META: Record<StatementLineStatus, Tone> = {
  UNRECONCILED: { label: 'Belum cocok', ...WARNING },
  PARTIAL: { label: 'Sebagian', ...INFO },
  RECONCILED: { label: 'Cocok', ...SUCCESS },
};

export const MATCH_CLASS_META: Record<BillMatchClass, Tone> = {
  MATCHED: { label: 'Sesuai', ...SUCCESS },
  QUANTITY_MISMATCH: { label: 'Selisih kuantitas', ...ERROR },
  PRICE_MISMATCH: { label: 'Selisih harga', ...ERROR },
  MISSING_RECEIPT: { label: 'Belum diterima', ...WARNING },
  MISSING_PURCHASE_ORDER: { label: 'Tanpa PO', ...WARNING },
  REVIEW_REQUIRED: { label: 'Perlu ditinjau', ...WARNING },
};

export const PO_MATCH_META: Record<'NOT_BILLED' | 'PARTIAL' | 'MATCHED' | 'NEEDS_REVIEW', Tone> = {
  NOT_BILLED: { label: 'Belum ditagih', ...NEUTRAL },
  PARTIAL: { label: 'Sebagian ditagih', ...INFO },
  MATCHED: { label: 'Sesuai', ...SUCCESS },
  NEEDS_REVIEW: { label: 'Perlu ditinjau', ...ERROR },
};

function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Calendar dates in the user's local time (an ISO string would give the UTC day). */
export function todayIso(): string {
  return localIso(new Date());
}

export function monthStartIso(): string {
  const d = new Date();
  return localIso(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function yearStartIso(): string {
  return `${new Date().getFullYear()}-01-01`;
}
