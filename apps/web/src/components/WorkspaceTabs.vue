<script setup lang="ts">
import { useWorkspaceStore } from '@/stores/workspace';

const workspaceStore = useWorkspaceStore();
</script>

<template>
  <div class="workspace-tabs-strip d-flex align-center px-2 py-1 ga-1 overflow-x-auto">
    <div
      v-for="tab in workspaceStore.tabs"
      :key="tab.id"
      class="workspace-tab-item d-flex align-center px-3 py-1 text-caption font-weight-medium"
      :class="{ 'is-active': workspaceStore.activeTabId === tab.id }"
      @click="workspaceStore.setActiveTab(tab.id)"
    >
      <v-icon :icon="tab.icon" size="16" class="mr-2" />
      <span class="tab-title text-truncate">{{ tab.title }}</span>

      <v-btn
        v-if="tab.closable"
        icon="mdi-close"
        variant="plain"
        size="x-small"
        class="ml-2 close-btn"
        density="compact"
        @click.stop="workspaceStore.closeTab(tab.id)"
      />
    </div>
  </div>
</template>

<style scoped>
.workspace-tabs-strip {
  background: rgba(17, 24, 39, 0.95);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  height: 38px;
  user-select: none;
}

.workspace-tab-item {
  height: 30px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  color: #94A3B8;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  border: 1px solid transparent;
  max-width: 200px;
}

.workspace-tab-item:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #F8FAFC;
}

.workspace-tab-item.is-active {
  background: rgba(13, 148, 136, 0.18);
  color: #2DD4BF;
  border-color: rgba(13, 148, 136, 0.4);
  font-weight: 600;
}

.close-btn {
  opacity: 0.6;
}

.close-btn:hover {
  opacity: 1;
  color: #EF4444;
}
</style>
