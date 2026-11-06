import type { MrpProductionStatus, MrpWorkOrderStatus } from '@nusa-erp/core-manifest';

export type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const PRODUCTION_STATUS: Record<MrpProductionStatus, Tone> = {
  DRAFT: tone('Draft', 'neutral'),
  CONFIRMED: tone('Confirmed', 'info'),
  IN_PROGRESS: tone('In progress', 'warning'),
  DONE: tone('Done', 'success'),
  CANCELLED: tone('Cancelled', 'error'),
};

export const WORK_ORDER_STATUS: Record<MrpWorkOrderStatus, Tone> = {
  PENDING: tone('Pending', 'neutral'),
  IN_PROGRESS: tone('In progress', 'warning'),
  DONE: tone('Done', 'success'),
};

export const PRODUCTION_STEPS = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'IN_PROGRESS', label: 'In progress' },
  { key: 'DONE', label: 'Done' },
];
