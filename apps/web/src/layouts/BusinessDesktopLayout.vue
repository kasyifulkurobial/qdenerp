<script setup lang="ts">
import GlobalTopbar from '@/components/shell/GlobalTopbar.vue';
import ContextualNav from '@/components/shell/ContextualNav.vue';
import WorkspaceTabs from '@/components/shell/WorkspaceTabs.vue';
import AppLauncher from '@/components/shell/AppLauncher.vue';
import CommandPalette from '@/components/shell/CommandPalette.vue';
</script>

<template>
  <div class="business-os-canvas pa-3 pa-md-6 d-flex align-center justify-center">
    <!-- Main Framed Business Container (matching reference image) -->
    <div class="workspace-main-frame d-flex flex-column">
      <!-- 1. Global Topbar -->
      <GlobalTopbar />

      <!-- 2. Contextual Module Navigation -->
      <ContextualNav />

      <!-- 3. Business Desktop Workspace Tabs -->
      <WorkspaceTabs />

      <!-- 4. Active Workspace Viewport -->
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
  width: 100vw;
  min-height: 100vh;
  background-color: var(--erp-background);
  box-sizing: border-box;
}

.workspace-main-frame {
  width: 100%;
  max-width: 1060px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(52, 76, 64, 0.04);
  overflow: hidden;
}

.workspace-content-viewport {
  background-color: var(--erp-surface);
  position: relative;
}

@media (max-width: 960px) {
  .business-os-canvas {
    padding: 0 !important;
  }
  .workspace-main-frame {
    max-height: 100vh;
    border-radius: 0;
    border: none;
  }
}
</style>
