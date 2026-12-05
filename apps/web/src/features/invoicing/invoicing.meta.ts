import type {
  EfakturState,
  InvoiceDocumentType,
  InvoicePaymentState,
  InvoiceStatus,
  PaymentMethod,
  WithholdingCertificateStatus,
  WithholdingTaxType,
} from '@nusa-erp/core-manifest';

export const DOCUMENT_META: Record<InvoiceDocumentType, { label: string; plural: string; listPath: string; side: 'CUSTOMER' | 'VENDOR'; icon: string }> = {
  CUSTOMER_INVOICE: { label: 'Customer invoice', plural: 'Customer Invoices', listPath: '/invoicing/customer-invoices', side: 'CUSTOMER', icon: 'mdi-receipt-text-outline' },
  CUSTOMER_CREDIT_NOTE: { label: 'Customer credit note', plural: 'Credit Notes', listPath: '/invoicing/credit-notes', side: 'CUSTOMER', icon: 'mdi-file-undo-outline' },
  VENDOR_BILL: { label: 'Vendor bill', plural: 'Vendor Bills', listPath: '/invoicing/vendor-bills', side: 'VENDOR', icon: 'mdi-file-document-arrow-right-outline' },
  VENDOR_CREDIT_NOTE: { label: 'Vendor credit note', plural: 'Credit Notes', listPath: '/invoicing/credit-notes', side: 'VENDOR', icon: 'mdi-file-undo-outline' },
};

export const STATUS_META: Record<InvoiceStatus, { label: string; color: string; bg: string }> = {
  DRAFT: { label: 'Draft', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' },
  POSTED: { label: 'Posted', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  CANCELLED: { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
};

export const PAYMENT_STATE_META: Record<InvoicePaymentState, { label: string; color: string; bg: string }> = {
  NOT_PAID: { label: 'Not paid', color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' },
  PARTIAL: { label: 'Partially paid', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  PAID: { label: 'Paid', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
};

/** e-Faktur Coretax state of a posted customer invoice with PPN (Phase 17.3) */
export const EFAKTUR_STATE_META: Record<EfakturState, { label: string; color: string; bg: string }> = {
  BLOCKED: { label: 'Needs fixing', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
  READY: { label: 'Ready to export', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  EXPORTED: { label: 'Exported', color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' },
  NUMBERED: { label: 'NSFP recorded', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
};

export const WITHHOLDING_STATUS_META: Record<WithholdingCertificateStatus, { label: string; color: string; bg: string }> = {
  POSTED: { label: 'Posted', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  SETTLED: { label: 'NTPN Settled', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  REPORTED: { label: 'SPT Reported', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  CANCELLED: { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
};

export const WITHHOLDING_TYPE_LABELS: Record<WithholdingTaxType, string> = {
  PPH_23: 'PPh Pasal 23',
  PPH_4_2: 'PPh Final Pasal 4(2)',
  PPH_21: 'PPh Pasal 21',
  PPH_22: 'PPh Pasal 22',
};

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank transfer',
  OTHER: 'Other',
};

const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function formatIdr(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return idr.format(Number(value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function isOverdue(dueDate: string | null, amountDue: string): boolean {
  if (!dueDate || Number(amountDue) <= 0) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(dueDate) < today;
}

export function newKey(): string {
  return crypto.randomUUID();
}

/** Control accounts are settled only through documents; mirrors the API's CONTROL_ACCOUNT_ROLES. */
export const CONTROL_ACCOUNT_ROLES: readonly string[] = ['RECEIVABLE', 'PAYABLE', 'CUSTOMER_DOWN_PAYMENT'];
export const isControlRole = (role: string | null | undefined): boolean => CONTROL_ACCOUNT_ROLES.includes(role ?? '');
