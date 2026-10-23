<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    total: number;
    page: number;
    limit: number;
    pageSizeOptions?: number[];
    disabled?: boolean;
  }>(),
  {
    pageSizeOptions: () => [10, 20, 50],
    disabled: false,
  },
);

const emit = defineEmits<{
  (e: 'update:page', page: number): void;
  (e: 'update:limit', limit: number): void;
  (e: 'change', payload: { page: number; limit: number }): void;
}>();

// Unique per instance so several tables on one page keep their labels
const sizeId = `erp-page-size-${Math.random().toString(36).slice(2, 9)}`;

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.limit)));

const startItem = computed(() => {
  if (props.total === 0) return 0;
  return (props.page - 1) * props.limit + 1;
});

const endItem = computed(() => {
  return Math.min(props.page * props.limit, props.total);
});

function onPageChange(newPage: number) {
  if (newPage < 1 || newPage > totalPages.value || props.disabled) return;
  emit('update:page', newPage);
  emit('change', { page: newPage, limit: props.limit });
}

function onPageSizeChange(e: Event) {
  const target = e.target as HTMLSelectElement;
  const newLimit = parseInt(target.value, 10);
  emit('update:limit', newLimit);
  emit('update:page', 1);
  emit('change', { page: 1, limit: newLimit });
}
</script>

<template>
  <div class="erp-pagination">
    <div class="pagination-info">
      Menampilkan <strong>{{ startItem }}</strong> - <strong>{{ endItem }}</strong> dari <strong>{{ total }}</strong> item
    </div>

    <div class="pagination-controls">
      <div class="page-size-selector">
        <label :for="sizeId" class="size-label">Per halaman:</label>
        <select
          :id="sizeId"
          :value="limit"
          :disabled="disabled"
          class="size-select"
          @change="onPageSizeChange"
        >
          <option v-for="size in pageSizeOptions" :key="size" :value="size">
            {{ size }}
          </option>
        </select>
      </div>

      <div class="page-nav">
        <button
          type="button"
          class="nav-btn"
          :disabled="page <= 1 || disabled"
          title="Halaman Sebelumnya"
          @click="onPageChange(page - 1)"
        >
          <v-icon icon="mdi-chevron-left" size="18" />
        </button>

        <span class="page-indicator">
          {{ page }} / {{ totalPages }}
        </span>

        <button
          type="button"
          class="nav-btn"
          :disabled="page >= totalPages || disabled"
          title="Halaman Berikutnya"
          @click="onPageChange(page + 1)"
        >
          <v-icon icon="mdi-chevron-right" size="18" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.erp-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background-color: var(--erp-surface);
  border-top: 1px solid var(--erp-border);
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 18px;
}

.page-size-selector {
  display: flex;
  align-items: center;
  gap: 6px;
}

.size-label {
  font-size: 12px;
}

.size-select {
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 12px;
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
  outline: none;
  cursor: pointer;
}

.size-select:focus {
  border-color: var(--erp-primary);
}

.page-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid var(--erp-border);
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
  cursor: pointer;
  transition: all 0.15s ease;
}

.nav-btn:hover:not(:disabled) {
  background-color: var(--erp-hover);
  border-color: var(--erp-primary);
}

.nav-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.page-indicator {
  font-size: 12px;
  font-weight: 500;
  min-width: 44px;
  text-align: center;
}
</style>
