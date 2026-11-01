import type { PosOrderStatus, PosPaymentType, PosPaymentVerification, PosSessionStatus } from '@nusa-erp/core-manifest';

export { formatIdr } from '@/features/invoicing/invoicing.meta';

type Tone = { label: string; color: string; bg: string };

const NEUTRAL = { color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
const INFO = { color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' };
const SUCCESS = { color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const WARNING = { color: 'var(--erp-status-warning)', bg: 'var(--erp-status-warning-bg)' };
const ERROR = { color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

export const ORDER_STATUS_META: Record<PosOrderStatus, Tone> = {
  DRAFT: { label: 'Awaiting confirmation', ...WARNING },
  COMPLETED: { label: 'Completed', ...SUCCESS },
  CANCELLED: { label: 'Cancelled', ...NEUTRAL },
  PARTIALLY_REFUNDED: { label: 'Partially refunded', ...INFO },
  REFUNDED: { label: 'Refunded', ...ERROR },
};

export const SESSION_STATUS_META: Record<PosSessionStatus, Tone> = {
  OPEN: { label: 'Open', ...SUCCESS },
  CLOSING: { label: 'Closing', ...WARNING },
  CLOSED: { label: 'Closed', ...NEUTRAL },
};

export const VERIFICATION_META: Record<PosPaymentVerification, Tone> = {
  PENDING: { label: 'Not confirmed', ...WARNING },
  VERIFIED: { label: 'Confirmed', ...SUCCESS },
};

export const METHOD_TYPE_LABELS: Record<PosPaymentType, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank transfer (manual confirmation)',
  QRIS: 'QRIS (manual confirmation)',
};

export const METHOD_ICONS: Record<PosPaymentType, string> = {
  CASH: 'mdi-cash',
  BANK_TRANSFER: 'mdi-bank-transfer',
  QRIS: 'mdi-qrcode',
};

/** Store-local date and time (WIB), matching the server's business day. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatQty(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: 4 });
}

/** Local (WIB) calendar day as YYYY-MM-DD. */
export function localDayIso(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
