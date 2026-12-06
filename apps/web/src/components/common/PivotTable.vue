<script setup lang="ts">
import { computed } from 'vue';

/**
 * Pivot grid: rows x columns for one measure, with row, column and grand totals.
 * `cells` is keyed `${rowKey}|${colKey}`; with no column groups the grid shows a single measure column.
 */
export interface PivotAxisItem {
  key: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    rows: PivotAxisItem[];
    cols: PivotAxisItem[];
    cells: Record<string, number>;
    rowHeader: string;
    measureLabel: string;
    format?: (value: number) => string;
    caption?: string;
    emptyText?: string;
  }>(),
  {
    format: (v: number) => new Intl.NumberFormat('en').format(v),
    caption: undefined,
    emptyText: 'No data for the selected filters.',
  },
);

const NO_COL = '';
const colList = computed<PivotAxisItem[]>(() => (props.cols.length ? props.cols : [{ key: NO_COL, label: props.measureLabel }]));
const get = (r: string, c: string) => props.cells[`${r}|${c}`] ?? 0;
const rowTotal = (r: string) => colList.value.reduce((a, c) => a + get(r, c.key), 0);
const colTotal = (c: string) => props.rows.reduce((a, r) => a + get(r.key, c), 0);
const grand = computed(() => props.rows.reduce((a, r) => a + rowTotal(r.key), 0));
const showTotalCol = computed(() => props.cols.length > 0);
</script>

<template>
  <div v-if="rows.length === 0" class="wp-hint pivot-empty" role="status">{{ emptyText }}</div>
  <div v-else class="wp-table-scroll">
    <table class="wp-table pivot">
      <caption v-if="caption" class="sr-only">{{ caption }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ rowHeader }}</th>
          <th v-for="c in colList" :key="c.key" scope="col" :title="c.label">{{ c.label }}</th>
          <th v-if="showTotalCol" scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.key">
          <th scope="row" class="wp-strong" :title="r.label">{{ r.label }}</th>
          <td v-for="c in colList" :key="c.key" class="wp-num">{{ get(r.key, c.key) ? format(get(r.key, c.key)) : '—' }}</td>
          <td v-if="showTotalCol" class="wp-num wp-strong">{{ format(rowTotal(r.key)) }}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr class="wp-total">
          <th scope="row">Total</th>
          <td v-for="c in colList" :key="c.key" class="wp-num">{{ format(colTotal(c.key)) }}</td>
          <td v-if="showTotalCol" class="wp-num">{{ format(grand) }}</td>
        </tr>
      </tfoot>
    </table>
  </div>
</template>

<style scoped>
.pivot th {
  text-align: left;
}
.pivot th[scope='row'] {
  font-weight: 600;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pivot-empty {
  padding: 24px 0;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
</style>
