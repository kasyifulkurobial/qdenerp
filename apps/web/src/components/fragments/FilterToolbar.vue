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
    <div class="filter-chips-container">
      <button
        v-for="opt in options"
        :key="opt.id"
        type="button"
        class="filter-chip"
        :class="{ active: modelValue === opt.id }"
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
.erp-filter-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  overflow-x: auto;
  padding: 4px 0;
}

.filter-chips-container {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary, #63776B);
  background: var(--erp-surface, #FFFFFF);
  border: 1px solid var(--erp-border, #E4EAE3);
  border-radius: 20px;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
}

.filter-chip:hover {
  background: var(--erp-hover, #F2F6F0);
  color: var(--erp-text-primary, #344C40);
  border-color: #D3DFD2;
}

.filter-chip.active {
  background: var(--erp-primary-soft, #EAF3EB);
  color: var(--erp-text-primary, #344C40);
  border-color: var(--erp-primary, #79A88B);
  font-weight: 600;
}

.chip-icon {
  margin-right: -2px;
}

.chip-badge {
  background: rgba(52, 76, 64, 0.08);
  color: var(--erp-text-primary, #344C40);
  padding: 1px 6px;
  border-radius: 10px;
  font-size: 11px;
}

.filter-chip.active .chip-badge {
  background: var(--erp-primary, #79A88B);
  color: #FFFFFF;
}

.filter-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
</style>
