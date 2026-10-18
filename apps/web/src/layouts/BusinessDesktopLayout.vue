<script setup lang="ts">
import GlobalTopbar from '@/components/shell/GlobalTopbar.vue';
import ContextualNav from '@/components/shell/ContextualNav.vue';
import WorkspaceTabs from '@/components/shell/WorkspaceTabs.vue';
import AppLauncher from '@/components/shell/AppLauncher.vue';
import CommandPalette from '@/components/shell/CommandPalette.vue';
</script>

<template>
  <div class="business-os-canvas pa-2 pa-sm-4 pa-md-6 d-flex justify-center">
    <!-- Main Framed Business Container (matching reference image) -->
    <div class="workspace-main-frame d-flex flex-column">
      <!-- 1. Global Topbar -->
      <GlobalTopbar />

      <!-- 2. Contextual Module Navigation -->
      <ContextualNav />

      <!-- 3. Business Desktop Workspace Tabs -->
      <WorkspaceTabs />

      <!-- 4. Active Workspace Viewport with smooth vertical scrolling -->
      <main class="workspace-content-viewport flex-grow-1 overflow-y-auto">
        <router-view />
      </main>
    </div>

    <!-- 5. Global Dialogs -->
    <AppLauncher />
    <CommandPalette />
  </div>
</template>

<style scoped>
.business-os-canvas {
  width: 100%;
  min-height: 100vh;
  height: 100vh;
  background-color: var(--erp-background);
  box-sizing: border-box;
  overflow: hidden;
}

.workspace-main-frame {
  width: 100%;
  max-width: 1060px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(52, 76, 64, 0.04);
  display: flex;
  flex-direction: column;
  height: calc(100vh - 48px);
  max-height: calc(100vh - 48px);
  overflow: hidden;
}

.workspace-content-viewport {
  background-color: var(--erp-surface);
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: var(--erp-border) transparent;
}

.workspace-content-viewport::-webkit-scrollbar {
  width: 6px;
}

.workspace-content-viewport::-webkit-scrollbar-track {
  background: transparent;
}

.workspace-content-viewport::-webkit-scrollbar-thumb {
  background-color: var(--erp-border);
  border-radius: 3px;
}

.workspace-content-viewport::-webkit-scrollbar-thumb:hover {
  background-color: var(--erp-text-muted);
}

@media (max-width: 960px) {
  .business-os-canvas {
    padding: 0 !important;
  }
  .workspace-main-frame {
    max-width: 100%;
    height: 100vh;
    max-height: 100vh;
    border-radius: 0;
    border: none;
    box-shadow: none;
  }
}

@media (max-height: 600px) {
  .business-os-canvas {
    height: auto;
    min-height: 100vh;
    overflow-y: auto;
  }
  .workspace-main-frame {
    height: auto;
    min-height: 100vh;
    max-height: none;
    overflow: visible;
  }
  .workspace-content-viewport {
    overflow-y: visible;
  }
}
</style>
