<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useModuleRegistryStore, type ContextualMenuItem } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

const moduleRegistry = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();
const router = useRouter();

// Compute active submenu based on active tab in workspace store
const activeMenuItem = computed(() => {
  const currentTab = workspaceStore.getActiveTab();
  if (!currentTab) return moduleRegistry.contextualNavigation[0];

  const matched = moduleRegistry.contextualNavigation.find(
    (item) => item.path === currentTab.path || currentTab.id.includes(item.id.replace(`${moduleRegistry.activeModuleId}-`, '')),
  );
  return matched || moduleRegistry.contextualNavigation[0];
});

function handleMenuClick(item: ContextualMenuItem) {
  workspaceStore.openTab({
    moduleId: moduleRegistry.activeModuleId,
    viewId: item.id.replace(`${moduleRegistry.activeModuleId}-`, ''),
    title: item.label,
    icon: item.icon,
    path: item.path,
  });
  router.push(item.path);
}
</script>

<template>
  <nav class="contextual-nav px-4 px-md-6 pt-3 pt-md-4 pb-2" aria-label="Navigasi Modul Kontekstual">
    <!-- Breadcrumb: Module Icon + Module Name > Sub-view -->
    <div class="breadcrumb-row d-flex align-center ga-2 mb-3">
      <v-icon :icon="moduleRegistry.activeModule.icon" size="22" color="var(--erp-text-primary)" />
      <span class="module-title">{{ moduleRegistry.activeModule.name }}</span>
      <v-icon icon="mdi-chevron-right" size="16" color="var(--erp-text-muted)" />
      <span class="view-title">{{ activeMenuItem?.label || 'Orders' }}</span>
    </div>

    <!-- Horizontal Contextual Submenu Pills -->
    <div class="submenu-row d-flex align-center ga-2 overflow-x-auto">
      <button
        v-for="item in moduleRegistry.contextualNavigation"
        :key="item.id"
        type="button"
        class="nav-pill-btn"
        :class="{ 'is-active': activeMenuItem?.id === item.id }"
        @click="handleMenuClick(item)"
      >
        <span>{{ item.label }}</span>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.contextual-nav {
  background-color: var(--erp-surface);
  user-select: none;
}

.breadcrumb-row {
  line-height: 1.2;
}

.module-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--erp-text-primary);
  letter-spacing: -0.01em;
}

.view-title {
  font-size: 15px;
  font-weight: 500;
  color: var(--erp-text-secondary);
}

.submenu-row {
  scrollbar-width: none; /* Firefox */
}

.submenu-row::-webkit-scrollbar {
  display: none; /* Chrome, Safari */
}

.nav-pill-btn {
  background: transparent;
  border: none;
  border-radius: var(--erp-radius-md);
  padding: 6px 14px;
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}

.nav-pill-btn:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.nav-pill-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.nav-pill-btn.is-active {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.badge-pill {
  font-size: 11px;
  font-weight: 600;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  padding: 1px 6px;
  border-radius: 10px;
}
</style>
