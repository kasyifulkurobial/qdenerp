<script setup lang="ts">
import { onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import GlobalTopbar from '@/components/shell/GlobalTopbar.vue';
import WorkspaceTabs from '@/components/shell/WorkspaceTabs.vue';
import AppLauncher from '@/components/shell/AppLauncher.vue';
import CommandPalette from '@/components/shell/CommandPalette.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLicenseStore } from '@/stores/license';

const router = useRouter();
const auth = useAuthStore();
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();
const license = useLicenseStore();

/** Module menus, catalog and entitlements are needed on every screen, including after a reload or deep link. */
function loadShell() {
  if (!auth.isAuthenticated) return;
  registry.fetchCatalog();
  registry.fetchNavigation();
  license.load();
  if (auth.user?.id) {
    workspace.restoreForUser(auth.user.id, (path) => (router.resolve(path).meta.tab as { title?: string } | undefined)?.title);
  }
}

onMounted(loadShell);
watch(() => auth.user?.id, loadShell);
watch(() => auth.activeCompanyId, (now, before) => {
  if (before && now !== before) registry.fetchNavigation();
});
</script>

<template>
  <div class="desktop">
    <GlobalTopbar />
    <WorkspaceTabs />

    <main class="viewport">
      <!-- Declarative-tab routes (meta.tab) open one tab per full path, so each path gets its own view instance -->
      <router-view v-slot="{ Component, route }">
        <component :is="Component" :key="route.meta.tab ? route.fullPath : undefined" />
      </router-view>
    </main>

    <AppLauncher />
    <CommandPalette />
  </div>
</template>

<style scoped>
.desktop {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  background-color: var(--erp-background);
  overflow: hidden;
}

.viewport {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  background-color: var(--erp-background);
}
</style>
