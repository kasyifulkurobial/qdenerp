<script setup lang="ts">
import { useWorkspaceStore, type WorkspaceTab } from '@/stores/workspace';
import { useRouter } from 'vue-router';

const workspaceStore = useWorkspaceStore();
const router = useRouter();

function selectTab(tab: WorkspaceTab) {
  workspaceStore.setActiveTab(tab.id);
  router.push(tab.path);
}

function handleClose(tab: WorkspaceTab, event: MouseEvent) {
  event.stopPropagation();
  workspaceStore.closeTab(tab.id);
  const activeTab = workspaceStore.getActiveTab();
  if (activeTab) {
    router.push(activeTab.path);
  }
}
</script>

<template>
  <div class="workspace-tabs-bar px-4 px-md-6 py-2 d-flex align-center ga-2 overflow-x-auto" role="tablist">
    <div
      v-for="tab in workspaceStore.tabs"
      :key="tab.id"
      role="tab"
      :aria-selected="workspaceStore.activeTabId === tab.id"
      class="workspace-tab-chip d-flex align-center justify-space-between"
      :class="{ 'is-active': workspaceStore.activeTabId === tab.id }"
      tabindex="0"
      @click="selectTab(tab)"
      @keydown.enter="selectTab(tab)"
    >
      <span class="tab-title text-truncate">{{ tab.title }}</span>

      <!-- Close Tab Button -->
      <button
        v-if="tab.closable"
        type="button"
        class="tab-close-icon ml-2 d-flex align-center justify-center"
        aria-label="Tutup tab"
        title="Tutup tab"
        @click="handleClose(tab, $event)"
      >
        <v-icon icon="mdi-close" size="14" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.workspace-tabs-bar {
  background-color: transparent;
  min-height: 44px;
  user-select: none;
  scrollbar-width: thin;
}

.workspace-tab-chip {
  height: 36px;
  padding: 0 14px;
  background-color: #EDF2EC;
  border: 1px solid transparent;
  border-radius: var(--erp-radius-md);
  color: var(--erp-text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  min-width: 90px;
  max-width: 220px;
}

.workspace-tab-chip:hover {
  background-color: #E2ECE1;
  color: var(--erp-text-primary);
}

.workspace-tab-chip:focus-visible,
.tab-close-icon:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.workspace-tab-chip.is-active {
  background-color: #FFFFFF;
  color: var(--erp-text-primary);
  font-weight: 600;
  border: 1px solid var(--erp-border);
  box-shadow: 0 1px 2px rgba(52, 76, 64, 0.04);
}

.tab-title {
  white-space: nowrap;
}

.tab-close-icon {
  width: 18px;
  height: 18px;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--erp-text-muted);
  cursor: pointer;
  padding: 0;
  transition: all 0.15s ease;
}

.tab-close-icon:hover {
  background-color: rgba(198, 94, 94, 0.15);
  color: var(--erp-status-error);
}
</style>
