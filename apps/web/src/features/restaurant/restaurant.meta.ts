import type { KitchenTicketStatus, RestaurantOrderStatus } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const ORDER_STATUS: Record<RestaurantOrderStatus, Tone> = {
  OPEN: tone('Berjalan', 'info'),
  PAID: tone('Lunas', 'success'),
  CANCELLED: tone('Dibatalkan', 'neutral'),
};

export const TICKET_STATUS: Record<KitchenTicketStatus, Tone> = {
  QUEUED: tone('Antre', 'warning'),
  PREPARING: tone('Dimasak', 'info'),
  READY: tone('Siap saji', 'success'),
  SERVED: tone('Disajikan', 'neutral'),
  CANCELLED: tone('Dibatalkan', 'error'),
};

/** The one forward step offered on a kitchen card. */
export const NEXT_TICKET: Partial<Record<KitchenTicketStatus, { status: 'PREPARING' | 'READY' | 'SERVED'; label: string }>> = {
  QUEUED: { status: 'PREPARING', label: 'Mulai masak' },
  PREPARING: { status: 'READY', label: 'Siap saji' },
  READY: { status: 'SERVED', label: 'Sudah disajikan' },
};
