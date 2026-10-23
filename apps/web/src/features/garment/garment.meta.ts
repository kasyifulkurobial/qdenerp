import type { GarmentWorkOrderStatus } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const WO_STATUS: Record<GarmentWorkOrderStatus, Tone> = {
  DRAFT: tone('Draf', 'neutral'),
  PLANNED: tone('Direncanakan', 'info'),
  IN_PROGRESS: tone('Dikerjakan', 'warning'),
  COMPLETED: tone('Selesai', 'success'),
  CANCELLED: tone('Dibatalkan', 'error'),
};

/** Mirrors the server: forward one step at a time, cancellable until completed. */
export const WO_TRANSITIONS: Record<GarmentWorkOrderStatus, GarmentWorkOrderStatus[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['DRAFT', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
