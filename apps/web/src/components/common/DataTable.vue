<script setup lang="ts">
import LoadingState from './LoadingState.vue';
import EmptyState from './EmptyState.vue';
import PaginationControl from '../fragments/PaginationControl.vue';

export interface DataTableColumn {
  key: string;
  label: string;
  width?: string;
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
  }>(),
  {
    loading: false,
    total: 0,
    page: 1,
    limit: 20,
    sortBy: '',
    sortOrder: 'asc',
    emptyIcon: 'mdi-file-search-outline',
    emptyTitle: 'Tidak Ada Data Ditemukan',
    emptyDescription: 'Tidak ada data yang sesuai dengan kriteria saat ini.',
    emptyActionLabel: undefined,
    hidePagination: false,
    clickableRows: true,
  },
);

const emit = defineEmits<{
  (e: 'update:page', page: number): void;
  (e: 'update:limit', limit: number): void;
  (e: 'sort', columnKey: string): void;
  (e: 'row-click', item: any): void;
  (e: 'empty-action'): void;
}>();

function onHeaderClick(col: DataTableColumn) {
  if (col.sortable) {
    emit('sort', col.key);
  }
}

function onRowClick(item: any) {
  if (props.clickableRows) {
    emit('row-click', item);
  }
}
</script>

<template>
  <div class="erp-data-table-wrapper">
    <div class="table-scroll-container">
      <table class="erp-data-table">
        <thead>
          <tr>
            <th
              v-for="col in columns"
              :key="col.key"
              :style="{
                width: col.width || 'auto',
                textAlign: col.align || 'left',
                cursor: col.sortable ? 'pointer' : 'default',
              }"
              :class="{ sortable: col.sortable, 'is-sorted': sortBy === col.key }"
              @click="onHeaderClick(col)"
            >
              <div class="th-content" :style="{ justifyContent: col.align === 'right' ? 'flex-end' : col.align === 'center' ? 'center' : 'flex-start' }">
                <span>{{ col.label }}</span>
                <span v-if="col.sortable" class="sort-icon-wrap">
                  <v-icon
                    v-if="sortBy === col.key"
                    :icon="sortOrder === 'asc' ? 'mdi-arrow-up' : 'mdi-arrow-down'"
                    size="14"
                    color="#79A88B"
                  />
                  <v-icon
                    v-else
                    icon="mdi-unfold-more-horizontal"
                    size="14"
                    class="unsorted-icon"
                  />
                </span>
              </div>
            </th>
            <th v-if="$slots.actions" style="width: 80px; text-align: right;">
              Aksi
            </th>
          </tr>
        </thead>

        <tbody v-if="loading">
          <tr>
            <td :colspan="columns.length + ($slots.actions ? 1 : 0)" class="loading-cell">
              <LoadingState :rows="5" :columns="columns.length" />
            </td>
          </tr>
        </tbody>

        <tbody v-else-if="rows.length === 0">
          <tr>
            <td :colspan="columns.length + ($slots.actions ? 1 : 0)" class="empty-cell">
              <slot name="empty">
                <EmptyState
                  :icon="emptyIcon"
                  :title="emptyTitle"
                  :description="emptyDescription"
                  :action-label="emptyActionLabel"
                  @action="$emit('empty-action')"
                />
              </slot>
            </td>
          </tr>
        </tbody>

        <tbody v-else>
          <tr
            v-for="(item, index) in rows"
            :key="item.id || index"
            :class="{ 'clickable-row': clickableRows }"
            @click="onRowClick(item)"
          >
            <td
              v-for="col in columns"
              :key="col.key"
              :style="{ textAlign: col.align || 'left' }"
            >
              <slot :name="`cell:${col.key}`" :item="item" :value="item[col.key]">
                {{ item[col.key] !== null && item[col.key] !== undefined ? item[col.key] : '-' }}
              </slot>
            </td>
            <td
              v-if="$slots.actions"
              class="actions-cell"
              @click.stop
            >
              <slot name="actions" :item="item" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Integrated Pagination -->
    <PaginationControl
      v-if="!hidePagination && total > 0"
      :total="total"
      :page="page"
      :limit="limit"
      :disabled="loading"
      @update:page="$emit('update:page', $event)"
      @update:limit="$emit('update:limit', $event)"
    />
  </div>
</template>

<style scoped>
.erp-data-table-wrapper {
  background-color: var(--erp-surface, #FFFFFF);
  border: 1px solid var(--erp-border, #E4EAE3);
  border-radius: var(--erp-radius-md, 8px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.table-scroll-container {
  overflow-x: auto;
  width: 100%;
}

.erp-data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  text-align: left;
}

.erp-data-table th {
  background-color: #FAFBF9;
  color: var(--erp-text-secondary, #63776B);
  font-weight: 600;
  padding: 12px 16px;
  border-bottom: 1px solid var(--erp-border, #E4EAE3);
  user-select: none;
  white-space: nowrap;
}

.th-content {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sort-icon-wrap {
  display: inline-flex;
  align-items: center;
}

.unsorted-icon {
  opacity: 0.3;
  transition: opacity 0.15s ease;
}

.erp-data-table th:hover .unsorted-icon {
  opacity: 0.8;
}

.erp-data-table td {
  padding: 12px 16px;
  border-bottom: 1px solid var(--erp-divider, #EEF1EC);
  color: var(--erp-text-primary, #344C40);
  vertical-align: middle;
}

.clickable-row {
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.clickable-row:hover {
  background-color: var(--erp-hover, #F2F6F0);
}

.actions-cell {
  text-align: right;
  white-space: nowrap;
}

.loading-cell,
.empty-cell {
  padding: 0 !important;
}
</style>
