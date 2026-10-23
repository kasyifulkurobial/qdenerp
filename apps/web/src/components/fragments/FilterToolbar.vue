<script setup lang="ts">
export interface FilterOption {
  id: string;
  label: string;
  icon?: string;
  badge?: number | string;
}

defineProps<{
  options: FilterOption[];
  modelValue: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
}>();

function selectFilter(id: string) {
  emit('update:modelValue', id);
  emit('change', id);
}
</script>

<template>
  <div class="erp-filter-toolbar">
    <div class="filter-chips-container" role="group" aria-label="Filter">
      <button
        v-for="opt in options"
        :key="opt.id"
        type="button"
        class="filter-chip"
        :class="{ active: modelValue === opt.id }"
        :aria-pressed="modelValue === opt.id"
        @click="selectFilter(opt.id)"
      >
        <v-icon v-if="opt.icon" :icon="opt.icon" size="15" class="chip-icon" />
        <span class="chip-label">{{ opt.label }}</span>
        <span v-if="opt.badge !== undefined" class="chip-badge">
          {{ opt.badge }}
        </span>
      </button>
    </div>

    <div v-if="$slots.append" class="filter-actions">
      <slot name="append" />
    </div>
  </div>
</template>

<style scoped>
/* Segmented filter: one bordered group of compact options (status/type quick filters) */
.erp-filter-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.filter-chips-container {
  display: inline-flex;
  align-items: stretch;
  flex-wrap: wrap;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  overflow: hidden;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  background: transparent;
  border: none;
  border-right: 1px solid var(--erp-divider);
  cursor: pointer;
  white-space: nowrap;
}

.filter-chip:last-child {
  border-right: none;
}

.filter-chip:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.filter-chip:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.filter-chip.active {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.chip-icon {
  color: var(--erp-text-muted);
}

.filter-chip.active .chip-icon {
  color: var(--erp-link);
}

.chip-badge {
  min-width: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background-color: var(--erp-disabled-bg);
  color: var(--erp-text-secondary);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.filter-chip.active .chip-badge {
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
}

.filter-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  margin-left: auto;
}

/* Narrow screens: filters and search take the full row instead of overflowing it */
@media (max-width: 720px) {
  .filter-actions {
    flex-wrap: wrap;
  }

  .filter-actions > :deep(*) {
    max-width: 100%;
  }
}
</style>
