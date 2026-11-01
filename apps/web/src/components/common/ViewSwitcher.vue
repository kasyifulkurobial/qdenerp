<script setup lang="ts">
export type ViewMode = 'list' | 'kanban' | 'grid' | 'bar' | 'line' | 'pie' | 'table';

const props = withDefaults(
  defineProps<{
    modelValue: ViewMode;
    availableViews?: ViewMode[];
    size?: 'small' | 'default';
  }>(),
  {
    availableViews: () => ['list', 'kanban'],
    size: 'small',
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: ViewMode): void;
}>();

const viewConfig: Record<ViewMode, { label: string; icon: string }> = {
  list: { label: 'List', icon: 'mdi-format-list-bulleted' },
  kanban: { label: 'Kanban', icon: 'mdi-view-column-outline' },
  grid: { label: 'Cards', icon: 'mdi-view-grid-outline' },
  bar: { label: 'Bar', icon: 'mdi-chart-bar' },
  line: { label: 'Line', icon: 'mdi-chart-line' },
  pie: { label: 'Donut', icon: 'mdi-chart-donut' },
  table: { label: 'Table', icon: 'mdi-table' },
};
</script>

<template>
  <div class="view-switcher-group" :class="{ 'is-compact': size === 'small' }">
    <button
      v-for="mode in availableViews"
      :key="mode"
      type="button"
      class="view-btn"
      :class="{ 'is-active': modelValue === mode }"
      :title="`${viewConfig[mode]?.label || mode} view`"
      @click="emit('update:modelValue', mode)"
    >
      <v-icon :icon="viewConfig[mode]?.icon" size="16" />
      <span>{{ viewConfig[mode]?.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.view-switcher-group {
  display: inline-flex;
  align-items: stretch;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md, 8px);
  height: 36px;
  padding: 0;
  box-sizing: border-box;
  overflow: hidden;
  flex-shrink: 0;
}

.view-btn {
  flex: 1 1 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  padding: 0 14px;
  background: transparent;
  border: none;
  border-right: 1px solid var(--erp-divider);
  border-radius: 0;
  color: var(--erp-text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  outline: none;
  white-space: nowrap;
  box-sizing: border-box;
}

.view-btn:last-child {
  border-right: none;
}

.view-btn:hover:not(.is-active) {
  color: var(--erp-text-primary);
  background-color: var(--erp-hover);
}

.view-btn.is-active {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.view-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}
</style>
