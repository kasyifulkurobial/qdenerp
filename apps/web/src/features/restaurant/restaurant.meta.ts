import type { KitchenTicketStatus, RestaurantOrderStatus } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const ORDER_STATUS: Record<RestaurantOrderStatus, Tone> = {
  OPEN: tone('Open', 'info'),
  PAID: tone('Paid', 'success'),
  CANCELLED: tone('Cancelled', 'neutral'),
};

export const TICKET_STATUS: Record<KitchenTicketStatus, Tone> = {
  QUEUED: tone('Queued', 'warning'),
  PREPARING: tone('Preparing', 'info'),
  READY: tone('Ready', 'success'),
  SERVED: tone('Served', 'neutral'),
  CANCELLED: tone('Cancelled', 'error'),
};

/** The one forward step offered on a kitchen card. */
export const NEXT_TICKET: Partial<Record<KitchenTicketStatus, { status: 'PREPARING' | 'READY' | 'SERVED'; label: string }>> = {
  QUEUED: { status: 'PREPARING', label: 'Start preparing' },
  PREPARING: { status: 'READY', label: 'Mark as ready' },
  READY: { status: 'SERVED', label: 'Mark as served' },
};
