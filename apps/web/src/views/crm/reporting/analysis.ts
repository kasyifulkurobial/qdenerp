import type { ChartSeries } from '@/components/common/ErpChart.vue';
import type { PivotAxisItem } from '@/components/common/PivotTable.vue';
import type { CrmActivitiesDimension, CrmAnalysisDimension } from '@/features/crm/api/crm.service';

/** Shared helpers of the CRM report pages (Forecast, Pipeline Analysis, Lead Analysis, Activities). */

export type PipelineMeasure = 'count' | 'expectedRevenue' | 'weightedRevenue';
export type ActivityMeasure = 'count' | 'doneCount' | 'overdueCount';

export const PIPELINE_MEASURES: Array<{ value: PipelineMeasure; title: string }> = [
  { value: 'count', title: 'Count' },
  { value: 'expectedRevenue', title: 'Expected revenue' },
  { value: 'weightedRevenue', title: 'Weighted revenue' },
];

export const ACTIVITY_MEASURES: Array<{ value: ActivityMeasure; title: string }> = [
  { value: 'count', title: 'Activities' },
  { value: 'doneCount', title: 'Done' },
  { value: 'overdueCount', title: 'Overdue' },
];

export const PIPELINE_DIMENSIONS: Array<{ value: CrmAnalysisDimension; title: string }> = [
  { value: 'stage', title: 'Stage' },
  { value: 'salesperson', title: 'Salesperson' },
  { value: 'team', title: 'Sales team' },
  { value: 'source', title: 'Source' },
  { value: 'campaign', title: 'Campaign' },
  { value: 'tag', title: 'Tag' },
  { value: 'lostReason', title: 'Lost reason' },
  { value: 'status', title: 'Status' },
  { value: 'priority', title: 'Priority' },
  { value: 'month', title: 'Month' },
  { value: 'quarter', title: 'Quarter' },
  { value: 'year', title: 'Year' },
];

export const ACTIVITY_DIMENSIONS: Array<{ value: CrmActivitiesDimension; title: string }> = [
  { value: 'type', title: 'Activity type' },
  { value: 'user', title: 'Assigned to' },
  { value: 'state', title: 'State' },
  { value: 'month', title: 'Month' },
];

const TIME_DIMENSIONS = new Set(['month', 'quarter', 'year']);
export const isTimeDimension = (dim: string | null | undefined) => !!dim && TIME_DIMENSIONS.has(dim);

export function formatIdr(amount: string | number | null | undefined): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

export const formatCount = (n: number) => new Intl.NumberFormat('en').format(n);
export const compactNumber = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export function formatDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}

export function monthKey(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(key: string): string {
  if (!key) return 'No expected closing';
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

interface GroupLike {
  rowKey: string;
  rowLabel: string;
  colKey: string | null;
  colLabel: string | null;
}

export interface Matrix {
  rows: PivotAxisItem[];
  cols: PivotAxisItem[];
  cells: Record<string, number>;
}

/** Turns the API's flat row x column groups into the axes and cells shared by the chart and the pivot grid. */
export function buildMatrix<G extends GroupLike>(groups: G[], value: (g: G) => number, sortRows: boolean): Matrix {
  const rows = new Map<string, string>();
  const cols = new Map<string, string>();
  const cells: Record<string, number> = {};
  for (const g of groups) {
    rows.set(g.rowKey, g.rowLabel);
    if (g.colKey !== null) cols.set(g.colKey, g.colLabel ?? g.colKey);
    const k = `${g.rowKey}|${g.colKey ?? ''}`;
    cells[k] = (cells[k] ?? 0) + value(g);
  }
  const toItems = (m: Map<string, string>, sort: boolean): PivotAxisItem[] => {
    const items = [...m].map(([key, label]) => ({ key, label }));
    return sort ? items.sort((a, b) => a.key.localeCompare(b.key)) : items;
  };
  return { rows: toItems(rows, sortRows), cols: toItems(cols, sortRows), cells };
}

export function matrixSeries(matrix: Matrix, measureLabel: string): ChartSeries[] {
  if (matrix.cols.length === 0) {
    return [{ name: measureLabel, values: matrix.rows.map((r) => matrix.cells[`${r.key}|`] ?? 0) }];
  }
  return matrix.cols.map((c) => ({ name: c.label, values: matrix.rows.map((r) => matrix.cells[`${r.key}|${c.key}`] ?? 0) }));
}
