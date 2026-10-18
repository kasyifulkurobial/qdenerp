<script setup lang="ts">
import ContextualTopbar from '@/components/ContextualTopbar.vue';
import WorkspaceTabs from '@/components/WorkspaceTabs.vue';
import AppLauncher from '@/components/AppLauncher.vue';
import CommandPalette from '@/components/CommandPalette.vue';
import { useWorkspaceStore } from '@/stores/workspace';

const workspaceStore = useWorkspaceStore();
</script>

<template>
  <div class="business-desktop-layout d-flex flex-column">
    <!-- 1. Contextual Topbar -->
    <ContextualTopbar />

    <!-- 2. Business Desktop Workspace Tabs Strip -->
    <WorkspaceTabs />

    <!-- 3. Desktop Workspace Viewport -->
    <main class="desktop-viewport flex-grow-1 overflow-y-auto">
      <router-view />
    </main>

    <!-- 4. Dynamic App Launcher Modal -->
    <AppLauncher />

    <!-- 5. Command Palette Modal -->
    <CommandPalette />
  </div>
</template>

<style scoped>
.business-desktop-layout {
  height: 100vh;
  width: 100vw;
  background-color: #0B0F19;
  color: #F8FAFC;
  overflow: hidden;
}

.desktop-viewport {
  background-color: #0B0F19;
  position: relative;
}
</style>
