import type { ProjectStatus, ProjectTaskPriority, ProjectTaskStatus, TimeEntryStatus } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const PROJECT_STATUS: Record<ProjectStatus, Tone> = {
  DRAFT: tone('Draft', 'neutral'),
  ACTIVE: tone('Active', 'info'),
  ON_HOLD: tone('On hold', 'warning'),
  COMPLETED: tone('Completed', 'success'),
  CANCELLED: tone('Cancelled', 'error'),
};

export const TASK_STATUS: Record<ProjectTaskStatus, Tone> = {
  TODO: tone('To do', 'neutral'),
  IN_PROGRESS: tone('In progress', 'info'),
  REVIEW: tone('In review', 'warning'),
  DONE: tone('Done', 'success'),
};

export const PRIORITY_LABEL: Record<ProjectTaskPriority, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };

export const TIME_STATUS: Record<TimeEntryStatus, Tone> = {
  DRAFT: tone('Draft', 'neutral'),
  SUBMITTED: tone('Submitted', 'warning'),
  APPROVED: tone('Approved', 'success'),
  REJECTED: tone('Rejected', 'error'),
};

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} m` : ''}` : `${m} m`;
}
