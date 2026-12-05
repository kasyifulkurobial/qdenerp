import type { BillMatchClass, FinancialAccountType, ManualEntryStatus, ReportGroup, StatementLineStatus } from '@nusa-erp/core-manifest';

export { formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

type Tone = { label: string; color: string; bg: string };

const NEUTRAL = { color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
const INFO = { color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' };
const SUCCESS = { color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const WARNING = { color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' };
const ERROR = { color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

export const ACCOUNT_TYPE_LABELS: Record<FinancialAccountType, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expense',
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
  CURRENT_ASSET: 'Current assets',
  FIXED_ASSET: 'Fixed assets',
  OTHER_ASSET: 'Other assets',
  CURRENT_LIABILITY: 'Current liabilities',
  LONG_TERM_LIABILITY: 'Long-term liabilities',
  EQUITY: 'Equity',
  RETAINED_EARNINGS: 'Retained earnings',
  OPERATING_REVENUE: 'Operating revenue',
  OTHER_INCOME: 'Other income',
  COST_OF_SALES: 'Cost of sales / purchases',
  OPERATING_EXPENSE: 'Operating expenses',
  OTHER_EXPENSE: 'Other expenses',
};

export const ROLE_LABELS: Record<string, string> = {
  CASH: 'Cash',
  BANK: 'Bank',
  RECEIVABLE: 'Accounts receivable',
  STOCK_PURCHASE_CLEARING: 'Stock purchase clearing',
  PAYABLE: 'Accounts payable',
  CUSTOMER_DOWN_PAYMENT: 'Customer down payments',
  SALES_REVENUE: 'Sales revenue',
  PURCHASE_EXPENSE: 'Purchase expense',
  INVENTORY_ASSET: 'Inventory asset',
  COGS: 'Cost of goods sold',
  INVENTORY_ADJUSTMENT: 'Inventory adjustment',
  INVENTORY_REVALUATION: 'Inventory revaluation',
  PURCHASE_PRICE_DIFFERENCE: 'Purchase price difference',
  VAT_OUTPUT: 'Output VAT',
  VAT_INPUT: 'Input VAT',
  WITHHOLDING_PAYABLE_23: 'PPh 23 payable',
  WITHHOLDING_PAYABLE_4_2: 'PPh final 4(2) payable',
  WITHHOLDING_PAYABLE_21: 'PPh 21 payable',
  WITHHOLDING_PAYABLE_22: 'PPh 22 payable',
  PREPAID_TAX_22: 'Prepaid PPh 22',
  PREPAID_TAX_23: 'Prepaid PPh 23',
  PREPAID_TAX_25: 'Prepaid PPh 25',
  CASH_ROUNDING: 'Cash rounding',
  COST_OF_SALES: 'Cost of sales',
  OPERATING_EXPENSE: 'Operating expenses',
  OTHER_EXPENSE: 'Other expenses',
};

/** Readable label for an account role code; never shows the raw code in the UI. */
export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export const ENTRY_STATUS_META: Record<ManualEntryStatus, Tone> = {
  DRAFT: { label: 'Draft', ...NEUTRAL },
  POSTED: { label: 'Posted', ...INFO },
  REVERSED: { label: 'Reversed', ...WARNING },
  CANCELLED: { label: 'Cancelled', ...ERROR },
};

export const STATEMENT_STATUS_META: Record<StatementLineStatus, Tone> = {
  UNRECONCILED: { label: 'Not reconciled', ...WARNING },
  PARTIAL: { label: 'Partially reconciled', ...INFO },
  RECONCILED: { label: 'Reconciled', ...SUCCESS },
};

export const MATCH_CLASS_META: Record<BillMatchClass, Tone> = {
  MATCHED: { label: 'Matched', ...SUCCESS },
  QUANTITY_MISMATCH: { label: 'Quantity mismatch', ...ERROR },
  PRICE_MISMATCH: { label: 'Price mismatch', ...ERROR },
  MISSING_RECEIPT: { label: 'Not received', ...WARNING },
  MISSING_PURCHASE_ORDER: { label: 'No PO', ...WARNING },
  REVIEW_REQUIRED: { label: 'Needs review', ...WARNING },
};

export const PO_MATCH_META: Record<'NOT_BILLED' | 'PARTIAL' | 'MATCHED' | 'NEEDS_REVIEW', Tone> = {
  NOT_BILLED: { label: 'Not billed', ...NEUTRAL },
  PARTIAL: { label: 'Partially billed', ...INFO },
  MATCHED: { label: 'Matched', ...SUCCESS },
  NEEDS_REVIEW: { label: 'Needs review', ...ERROR },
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
