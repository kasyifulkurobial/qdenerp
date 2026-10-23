import type { ProjectStatus, ProjectTaskPriority, ProjectTaskStatus, TimeEntryStatus } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const PROJECT_STATUS: Record<ProjectStatus, Tone> = {
  DRAFT: tone('Draf', 'neutral'),
  ACTIVE: tone('Aktif', 'info'),
  ON_HOLD: tone('Ditunda', 'warning'),
  COMPLETED: tone('Selesai', 'success'),
  CANCELLED: tone('Dibatalkan', 'error'),
};

export const TASK_STATUS: Record<ProjectTaskStatus, Tone> = {
  TODO: tone('Akan dikerjakan', 'neutral'),
  IN_PROGRESS: tone('Dikerjakan', 'info'),
  REVIEW: tone('Ditinjau', 'warning'),
  DONE: tone('Selesai', 'success'),
};

export const PRIORITY_LABEL: Record<ProjectTaskPriority, string> = { LOW: 'Rendah', MEDIUM: 'Sedang', HIGH: 'Tinggi', URGENT: 'Mendesak' };

export const TIME_STATUS: Record<TimeEntryStatus, Tone> = {
  DRAFT: tone('Draf', 'neutral'),
  SUBMITTED: tone('Diajukan', 'warning'),
  APPROVED: tone('Disetujui', 'success'),
  REJECTED: tone('Ditolak', 'error'),
};

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} j${m ? ` ${m} m` : ''}` : `${m} m`;
}
