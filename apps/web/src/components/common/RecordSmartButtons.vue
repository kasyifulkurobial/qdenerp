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
  /** One-line buttons for the record header (count + label side by side) */
  compact?: boolean;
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
    // 3. Only buttons with something behind them: a counted button appears once its count is known and above zero
    if (btn.disabled) return false;
    if (btn.count === null) return false;
    if (btn.count !== undefined && Number(btn.count) === 0) return false;
    return true;
  });
});

/** A count is shown only when known ("…" while loading); a button without a count shows its label alone. */
function countText(btn: SmartButtonItem): string {
  if (btn.count !== undefined && btn.count !== null) return `${btn.countPrefix ?? ''}${btn.count}`;
  return btn.loading ? '…' : '';
}

function handleClick(btn: SmartButtonItem) {
  if (btn.disabled || btn.loading) return;

  if (btn.onClick) {
    btn.onClick();
    return;
  }

  const dest = btn.to || btn.targetPath;
  if (dest) {
    // Opens inside the current tab (breadcrumb), so the app the user works in stays the same
    const path = router.resolve(typeof dest === 'string' ? dest : { path: dest.path, query: dest.query }).fullPath;
    workspaceStore.openTab({
      moduleId: btn.module || 'workspace',
      viewId: `rel-${btn.id}`,
      title: btn.label,
      icon: btn.icon,
      path,
      closable: true,
    });
    router.push(path);
  }
}
</script>

<template>
  <div v-if="visibleButtons.length > 0" class="smart-buttons" :class="{ compact }" role="group" aria-label="Related documents">
    <v-tooltip v-for="btn in visibleButtons" :key="btn.id" :text="btn.disabled ? btn.disabledTooltip || btn.disabledReason || 'Not available yet' : btn.tooltip" :disabled="!(btn.disabled || btn.tooltip)">
      <template #activator="{ props: tip }">
        <!-- Wrapper keeps the tooltip working on disabled buttons -->
        <span v-bind="tip" class="smart-wrap">
          <button
            type="button"
            class="smart-btn"
            :class="{ 'is-disabled': btn.disabled }"
            :disabled="btn.disabled || btn.loading"
            :aria-label="countText(btn) ? `${btn.label}: ${countText(btn)}` : btn.label"
            @click="handleClick(btn)"
          >
            <v-progress-circular v-if="btn.loading" indeterminate size="16" width="2" color="primary" />
            <v-icon v-else :icon="btn.icon" size="18" class="smart-icon" />
            <span class="smart-text">
              <span v-if="countText(btn)" class="smart-count">{{ countText(btn) }}</span>
              <span class="smart-label">{{ btn.label }}</span>
            </span>
          </button>
        </span>
      </template>
    </v-tooltip>
  </div>
</template>

<style scoped>
.smart-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 16px;
}

.smart-wrap {
  display: inline-flex;
}

.smart-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  min-width: 112px;
  padding: 0 12px 0 10px;
  border: 1.5px solid #79A88B;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  text-align: left;
  cursor: pointer;
}

.smart-btn:hover:not(:disabled) {
  border-color: #516E5F;
  background-color: var(--erp-hover);
}

.smart-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.smart-btn.is-disabled {
  cursor: not-allowed;
  background-color: var(--erp-background);
}

.smart-icon {
  color: var(--erp-link);
}

.smart-btn.is-disabled .smart-icon {
  color: var(--erp-text-muted);
}

.smart-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.smart-count {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--erp-text-primary);
  font-variant-numeric: tabular-nums;
}

.smart-label {
  font-size: 12px;
  line-height: 1.2;
  color: var(--erp-text-secondary);
  white-space: nowrap;
}

.smart-btn.is-disabled .smart-count,
.smart-btn.is-disabled .smart-label {
  color: var(--erp-text-muted);
}
.smart-buttons.compact {
  justify-content: flex-end;
  margin-bottom: 0;
}

.compact .smart-btn {
  height: 36px;
  min-width: 0;
  padding: 0 12px 0 10px;
}

.compact .smart-text {
  flex-direction: row;
  align-items: baseline;
  gap: 6px;
}

.compact .smart-label {
  font-size: 13px;
  color: var(--erp-text-primary);
}
</style>
