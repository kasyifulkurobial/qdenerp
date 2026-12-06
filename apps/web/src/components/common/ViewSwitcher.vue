<script setup lang="ts">
export type ViewMode = 'list' | 'kanban' | 'grid' | 'bar' | 'line' | 'pie' | 'table' | 'graph' | 'pivot';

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
  (e:   'update:modelValue', value: ViewMode): void;
}>();

const viewConfig: Record<ViewMode, { label: string; icon: string }> = {
  list: { label: 'List', icon: 'mdi-format-list-bulleted' },
  kanban: { label: 'Kanban', icon: 'mdi-view-column-outline' },
  grid: { label: 'Cards', icon: 'mdi-view-grid-outline' },
  bar: { label: 'Bar', icon: 'mdi-chart-bar' },
  line: { label: 'Line', icon: 'mdi-chart-line' },
  pie: { label: 'Donut', icon: 'mdi-chart-donut' },
  table: { label: 'Table', icon: 'mdi-table' },
  graph: { label: 'Graph', icon: 'mdi-chart-bar' },
  pivot: { label: 'Pivot', icon: 'mdi-table-large' },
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
      :aria-pressed="modelValue === mode"
      @click="emit('update:modelValue', mode)"
    >
      <v-icon :icon="viewConfig[mode]?.icon" size="16" class="view-btn-icon" />
      <span class="view-btn-text">{{ viewConfig[mode]?.label }}</span>
    </button>
  </div>
</template>

<style scoped>
/* Segmented Control - Exact parity with Image 1 (macOS / Linear / Sage & Charcoal) */
.view-switcher-group {
  display: inline-flex;
  align-items: center;
  background-color: var(--erp-bg-subtle, #F0F2F1);
  border: 1px solid var(--erp-border, #E2E6E4);
  border-radius: var(--erp-radius-md, 8px);
  padding: 3px;
  gap: 2px;
  box-sizing: border-box;
  flex-shrink: 0;
}

.view-switcher-group.is-compact {
  padding: 2px;
  border-radius: 6px;
}

.view-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px;
  border-radius: 6px;
  background: transparent;
  border: none;
  color: var(--erp-text-secondary, #5C6661);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  outline: none;
  white-space: nowrap;
  box-sizing: border-box;
  user-select: none;
}

.view-switcher-group.is-compact .view-btn {
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
  border-radius: 5px;
}

.view-btn-icon {
  color: inherit;
  opacity: 0.85;
}

.view-btn-text {
  color: inherit;
}

.view-btn:hover:not(.is-active) {
  color: var(--erp-text-primary, #1A211D);
  background-color: rgba(255, 255, 255, 0.6);
}

.view-btn.is-active {
  background-color: #FFFFFF;
  color: var(--erp-text-primary, #1A211D);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04);
}

.view-btn.is-active .view-btn-icon {
  opacity: 1;
  color: var(--erp-action, #1664C0);
}

.view-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring, #3D8BE0);
  outline-offset: 1px;
}
</style>
