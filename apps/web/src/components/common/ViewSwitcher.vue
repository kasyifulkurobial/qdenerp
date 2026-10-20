<script setup lang="ts">
export type ViewMode = 'list' | 'kanban' | 'grid';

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
  list: { label: 'Tabel', icon: 'mdi-format-list-bulleted' },
  kanban: { label: 'Kanban', icon: 'mdi-view-column-outline' },
  grid: { label: 'Kartu', icon: 'mdi-view-grid-outline' },
};
</script>

<template>
  <div class="view-switcher-group d-inline-flex align-center p-1 rounded-lg">
    <button
      v-for="mode in availableViews"
      :key="mode"
      type="button"
      class="view-btn d-flex align-center ga-1 px-3 py-1 text-caption font-weight-medium"
      :class="{ 'is-active': modelValue === mode }"
      :title="`Tampilan ${viewConfig[mode]?.label || mode}`"
      @click="emit('update:modelValue', mode)"
    >
      <v-icon :icon="viewConfig[mode]?.icon" size="16" />
      <span>{{ viewConfig[mode]?.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.view-switcher-group {
  background-color: var(--erp-hover, #F3F6F3);
  border: 1px solid var(--erp-border, #E4EAE3);
  gap: 2px;
}

.view-btn {
  background: transparent;
  border: none;
  border-radius: 6px;
  color: var(--erp-text-secondary, #63776B);
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  outline: none;
}

.view-btn:hover:not(.is-active) {
  color: var(--erp-text-primary, #344C40);
  background-color: rgba(121, 168, 139, 0.08);
}

.view-btn.is-active {
  background-color: #FFFFFF;
  color: var(--erp-text-primary, #344C40);
  font-weight: 700;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.view-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring, #79A88B);
  outline-offset: 1px;
}
</style>
