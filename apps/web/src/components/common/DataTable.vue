<script setup lang="ts">
import { computed, useSlots } from 'vue';
import LoadingState from './LoadingState.vue';
import EmptyState from './EmptyState.vue';
import PaginationControl from '../fragments/PaginationControl.vue';

export interface DataTableColumn {
  key: string;
  label: string;
  width?: string;
  /** Ignored: every table cell is left-aligned (docs/ui-overhaul-design-system.md). Kept for compatibility. */
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
}

const props = withDefaults(
  defineProps<{
    columns: DataTableColumn[];
    rows: any[];
    loading?: boolean;
    total?: number;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    emptyIcon?: string;
    emptyTitle?: string;
    emptyDescription?: string;
    emptyActionLabel?: string;
    hidePagination?: boolean;
    clickableRows?: boolean;
    /** Adds a checkbox column; ids of the checked rows are two-way bound via `v-model:selected` (mass actions) */
    selectable?: boolean;
    selected?: string[];
  }>(),
  {
    loading: false,
    total: 0,
    page: 1,
    limit: 20,
    sortBy: '',
    sortOrder: 'asc',
    emptyIcon: 'mdi-file-search-outline',
    emptyTitle: 'No records',
    emptyDescription: 'No records match the current filters.',
    emptyActionLabel: undefined,
    hidePagination: false,
    clickableRows: true,
    selectable: false,
    selected: () => [],
  },
);

const slots = useSlots();
const emit = defineEmits<{
  (e: 'update:page', page: number): void;
  (e: 'update:limit', limit: number): void;
  (e: 'sort', columnKey: string): void;
  (e: 'row-click', item: any): void;
  (e: 'update:selected', ids: string[]): void;
  (e: 'empty-action'): void;
}>();

const rowIds = computed(() => props.rows.map((r) => r.id as string).filter(Boolean));
const allSelected = computed(() => rowIds.value.length > 0 && rowIds.value.every((id) => props.selected.includes(id)));
const someSelected = computed(() => !allSelected.value && rowIds.value.some((id) => props.selected.includes(id)));
const extraCols = computed(() => (props.selectable ? 1 : 0) + (slots.actions ? 1 : 0));

function toggleAll(checked: boolean) {
  const others = props.selected.filter((id) => !rowIds.value.includes(id));
  emit('update:selected', checked ? [...others, ...rowIds.value] : others);
}

function toggleRow(id: string, checked: boolean) {
  emit('update:selected', checked ? [...props.selected, id] : props.selected.filter((x) => x !== id));
}

function ariaSort(col: DataTableColumn) {
  if (!col.sortable) return undefined;
  if (props.sortBy !== col.key) return 'none';
  return props.sortOrder === 'asc' ? 'ascending' : 'descending';
}

function onRowClick(item: any) {
  if (props.clickableRows) emit('row-click', item);
}

/** Enter on a focused row opens it, like a click; keys inside row controls are left alone. */
function onRowKey(e: KeyboardEvent, item: any) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onRowClick(item);
  }
}
</script>

<template>
  <div class="erp-data-table-wrapper">
    <div class="table-scroll-container">
      <table class="erp-data-table">
        <colgroup>
          <col v-if="selectable" style="width: 44px" />
          <col v-for="col in columns" :key="col.key" :style="col.width ? { width: col.width } : undefined" />
          <col v-if="$slots.actions" style="width: 88px" />
        </colgroup>
        <thead>
          <tr>
            <th v-if="selectable" scope="col" class="select-cell">
              <input
                type="checkbox"
                aria-label="Select all rows"
                :checked="allSelected"
                :indeterminate.prop="someSelected"
                @change="toggleAll(($event.target as HTMLInputElement).checked)"
              />
            </th>
            <th v-for="col in columns" :key="col.key" scope="col" :aria-sort="ariaSort(col)">
              <button v-if="col.sortable" type="button" class="sort-btn" :class="{ sorted: sortBy === col.key }" @click="emit('sort', col.key)">
                <span><slot :name="`header:${col.key}`" :column="col">{{ col.label }}</slot></span>
                <v-icon
                  :icon="sortBy === col.key ? (sortOrder === 'asc' ? 'mdi-arrow-up' : 'mdi-arrow-down') : 'mdi-unfold-more-horizontal'"
                  size="14"
                  class="sort-icon"
                />
              </button>
              <slot v-else :name="`header:${col.key}`" :column="col">
                {{ col.label }}
              </slot>
            </th>
            <th v-if="$slots.actions" scope="col">Actions</th>
          </tr>
        </thead>

        <tbody v-if="loading && rows.length === 0">
          <tr>
            <td :colspan="columns.length + extraCols" class="state-cell">
              <LoadingState :rows="5" :columns="columns.length" />
            </td>
          </tr>
        </tbody>

        <tbody v-else-if="rows.length === 0">
          <tr>
            <td :colspan="columns.length + extraCols" class="state-cell">
              <slot name="empty">
                <EmptyState
                  :icon="emptyIcon"
                  :title="emptyTitle"
                  :description="emptyDescription"
                  :action-label="emptyActionLabel"
                  @action="emit('empty-action')"
                />
              </slot>
            </td>
          </tr>
        </tbody>

        <tbody v-else :class="{ refreshing: loading }" :aria-busy="loading">
          <tr
            v-for="(item, index) in rows"
            :key="item.id || index"
            :class="{ 'clickable-row': clickableRows }"
            :tabindex="clickableRows ? 0 : undefined"
            @click="onRowClick(item)"
            @keydown="onRowKey($event, item)"
          >
            <td v-if="selectable" class="select-cell" @click.stop>
              <input
                type="checkbox"
                :aria-label="`Select row ${index + 1}`"
                :checked="selected.includes(item.id)"
                @change="toggleRow(item.id, ($event.target as HTMLInputElement).checked)"
              />
            </td>
            <td v-for="col in columns" :key="col.key">
              <slot :name="`cell:${col.key}`" :item="item" :value="item[col.key]">
                {{ item[col.key] !== null && item[col.key] !== undefined && item[col.key] !== '' ? item[col.key] : '—' }}
              </slot>
            </td>
            <td v-if="$slots.actions" class="actions-cell" @click.stop @keydown.stop>
              <slot name="actions" :item="item" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <PaginationControl
      v-if="!hidePagination && total > 0"
      :total="total"
      :page="page"
      :limit="limit"
      :disabled="loading"
      @update:page="emit('update:page', $event)"
      @update:limit="emit('update:limit', $event)"
    />
  </div>
</template>

<style scoped>
.select-cell {
  width: 44px;
  padding-right: 0;
}

.select-cell input[type='checkbox'] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--erp-action);
}

.erp-data-table-wrapper {
  display: flex;
  flex-direction: column;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
}

.table-scroll-container {
  width: 100%;
  overflow-x: auto;
}

.erp-data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--erp-fs-table);
  font-variant-numeric: tabular-nums;
}

.erp-data-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  height: var(--erp-table-head-h);
  padding: 0 var(--erp-table-pad-x);
  background-color: var(--erp-surface-raised);
  border-bottom: 1px solid var(--erp-border);
  color: var(--erp-text-secondary);
  font-size: var(--erp-fs-meta);
  font-weight: 600;
  white-space: nowrap;
  vertical-align: middle;
  user-select: none;
}

.sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--erp-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.sort-btn:hover,
.sort-btn.sorted {
  color: var(--erp-text-primary);
}

.sort-icon {
  opacity: 0.45;
}

.sort-btn:hover .sort-icon,
.sort-btn.sorted .sort-icon {
  opacity: 1;
}

.sort-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 0;
}

.erp-data-table td {
  height: var(--erp-table-row-h);
  padding: var(--erp-table-pad-y) var(--erp-table-pad-x);
  border-bottom: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
  vertical-align: middle;
}

.erp-data-table tbody tr:last-child td {
  border-bottom: none;
}

.clickable-row {
  cursor: pointer;
}

.clickable-row:hover {
  background-color: var(--erp-hover);
}

.clickable-row:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
  background-color: var(--erp-hover);
}

.refreshing {
  opacity: 0.6;
}

.actions-cell {
  white-space: nowrap;
}

.state-cell {
  height: auto !important;
  padding: 0 !important;
}
</style>
