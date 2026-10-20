<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

export interface SmartButtonItem {
  id: string;
  icon: string;
  label: string;
  count?: number | string | null;
  countPrefix?: string;
  to?: string | { path: string; query?: Record<string, string> };
  targetPath?: string;
  onClick?: () => void;
  permission?: string;
  module?: string;
  disabled?: boolean;
  disabledTooltip?: string;
  disabledReason?: string;
  tooltip?: string;
  loading?: boolean;
  badgeColor?: string;
}

export type SmartButtonConfig = SmartButtonItem;

const props = defineProps<{
  items?: SmartButtonItem[];
  buttons?: SmartButtonItem[];
}>();

const router = useRouter();
const authStore = useAuthStore();
const moduleRegistry = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();

const allItems = computed(() => props.items || props.buttons || []);

const visibleButtons = computed(() => {
  return allItems.value.filter((btn) => {
    // 1. If target module is declared, check if installed
    if (btn.module && !moduleRegistry.isModuleInstalled(btn.module)) {
      return false;
    }
    // 2. If permission is declared, check authorization
    if (btn.permission && !authStore.hasPermission(btn.permission)) {
      return false;
    }
    return true;
  });
});

function handleClick(btn: SmartButtonItem) {
  if (btn.disabled || btn.loading) return;

  if (btn.onClick) {
    btn.onClick();
    return;
  }

  const dest = btn.to || btn.targetPath;
  if (dest) {
    const path = typeof dest === 'string' ? dest : dest.path;
    const query = typeof dest === 'string' ? undefined : dest.query;

    workspaceStore.openTab({
      moduleId: btn.module || 'workspace',
      viewId: `rel-${btn.id}`,
      title: btn.label,
      icon: btn.icon,
      path,
      closable: true,
    });

    router.push({ path, query });
  }
}
</script>

<template>
  <div v-if="visibleButtons.length > 0" class="smart-buttons-bar d-flex flex-wrap align-center ga-2">
    <button
      v-for="btn in visibleButtons"
      :key="btn.id"
      type="button"
      class="smart-btn d-flex align-center px-3 py-2 rounded-lg"
      :class="{
        'is-disabled': btn.disabled,
        'is-loading': btn.loading,
      }"
      :disabled="btn.disabled || btn.loading"
      :title="btn.disabled ? (btn.disabledTooltip || 'Fitur belum tersedia') : `${btn.label}: ${btn.count ?? ''}`"
      @click="handleClick(btn)"
    >
      <div class="smart-btn-icon mr-2 d-flex align-center justify-center">
        <v-progress-circular v-if="btn.loading" indeterminate size="16" width="2" color="var(--erp-primary)" />
        <v-icon v-else :icon="btn.icon" size="20" color="var(--erp-text-secondary)" />
      </div>
      <div class="smart-btn-text d-flex flex-column text-left">
        <span class="smart-btn-count font-weight-bold">
          {{ btn.count !== undefined && btn.count !== null ? btn.count : '—' }}
        </span>
        <span class="smart-btn-label text-caption">
          {{ btn.label }}
        </span>
      </div>
    </button>
  </div>
</template>

<style scoped>
.smart-buttons-bar {
  margin-bottom: 16px;
}

.smart-btn {
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border, #E4EAE3);
  min-width: 110px;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  outline: none;
}

.smart-btn:hover:not(.is-disabled):not(.is-loading) {
  border-color: var(--erp-primary, #79A88B);
  background-color: var(--erp-hover, #F3F6F3);
  box-shadow: 0 2px 4px rgba(52, 76, 64, 0.06);
}

.smart-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring, #79A88B);
  outline-offset: 1px;
}

.smart-btn.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
  background-color: #FAFBF9;
}

.smart-btn-count {
  font-size: 14px;
  line-height: 1.2;
  color: var(--erp-text-primary, #344C40);
}

.smart-btn-label {
  font-size: 11px;
  line-height: 1.2;
  color: var(--erp-text-secondary, #63776B);
  white-space: nowrap;
}
</style>
