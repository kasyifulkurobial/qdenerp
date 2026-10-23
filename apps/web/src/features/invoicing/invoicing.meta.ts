import type { InvoiceDocumentType, InvoicePaymentState, InvoiceStatus, PaymentMethod } from '@nusa-erp/core-manifest';

export const DOCUMENT_META: Record<InvoiceDocumentType, { label: string; plural: string; listPath: string; side: 'CUSTOMER' | 'VENDOR'; icon: string }> = {
  CUSTOMER_INVOICE: { label: 'Faktur Pelanggan', plural: 'Faktur Pelanggan', listPath: '/invoicing/customer-invoices', side: 'CUSTOMER', icon: 'mdi-receipt-text-outline' },
  CUSTOMER_CREDIT_NOTE: { label: 'Nota Kredit Pelanggan', plural: 'Nota Kredit', listPath: '/invoicing/credit-notes', side: 'CUSTOMER', icon: 'mdi-file-undo-outline' },
  VENDOR_BILL: { label: 'Tagihan Vendor', plural: 'Tagihan Vendor', listPath: '/invoicing/vendor-bills', side: 'VENDOR', icon: 'mdi-file-document-arrow-right-outline' },
  VENDOR_CREDIT_NOTE: { label: 'Nota Kredit Vendor', plural: 'Nota Kredit', listPath: '/invoicing/credit-notes', side: 'VENDOR', icon: 'mdi-file-undo-outline' },
};

export const STATUS_META: Record<InvoiceStatus, { label: string; color: string; bg: string }> = {
  DRAFT: { label: 'Draf', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' },
  POSTED: { label: 'Diposting', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  CANCELLED: { label: 'Dibatalkan', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
};

export const PAYMENT_STATE_META: Record<InvoicePaymentState, { label: string; color: string; bg: string }> = {
  NOT_PAID: { label: 'Belum dibayar', color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' },
  PARTIAL: { label: 'Sebagian', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  PAID: { label: 'Lunas', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
};

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Tunai',
  BANK_TRANSFER: 'Transfer bank',
  OTHER: 'Lainnya',
};

const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function formatIdr(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return idr.format(Number(value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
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
