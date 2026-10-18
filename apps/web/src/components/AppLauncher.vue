<script setup lang="ts">
import { ref, computed } from 'vue';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import type { ModuleManifest } from '@nusa-erp/core-manifest';

const appStore = useAppStore();
const registryStore = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();

const searchQuery = ref('');

const filteredModules = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return registryStore.manifests;
  return registryStore.manifests.filter(
    (m) =>
      m.name.toLowerCase().includes(query) ||
      m.id.toLowerCase().includes(query) ||
      m.summary.toLowerCase().includes(query) ||
      m.category.toLowerCase().includes(query),
  );
});

function launchModule(module: ModuleManifest) {
  // Find primary navigation or default to module path
  const primaryNav = module.navigation[0];
  const path = primaryNav?.path || `/${module.id.replace('.', '/')}`;
  const title = primaryNav?.label || module.name;

  workspaceStore.openTab({
    id: `tab-${module.id}`,
    title,
    icon: module.icon || 'mdi-application-cog-outline',
    path,
  });

  appStore.closeAppLauncher();
}
</script>

<template>
  <v-dialog
    v-model="appStore.isAppLauncherOpen"
    max-width="840"
    transition="dialog-top-transition"
    class="app-launcher-dialog"
  >
    <v-card class="launcher-card pa-6" color="surface" rounded="xl">
      <!-- Header & Search -->
      <div class="d-flex align-center justify-space-between mb-4">
        <div class="d-flex align-center ga-3">
          <v-icon icon="mdi-apps" color="primary" size="28" />
          <div>
            <h2 class="text-h6 font-weight-bold mb-0">Nusa App Launcher</h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Pilih modul bisnis atau konfigurasi untuk dibuka di Business Desktop Workspace
            </p>
          </div>
        </div>

        <v-btn
          icon="mdi-close"
          variant="text"
          density="comfortable"
          @click="appStore.closeAppLauncher()"
        />
      </div>

      <!-- Quick Filter -->
      <v-text-field
        v-model="searchQuery"
        placeholder="Cari modul (contoh: Sistem, Entitas, Konfigurasi)..."
        prepend-inner-icon="mdi-magnify"
        variant="outlined"
        density="compact"
        hide-details
        clearable
        class="mb-6 search-field"
        autofocus
      />

      <!-- Modules Matrix -->
      <div class="modules-grid">
        <div
          v-for="mod in filteredModules"
          :key="mod.id"
          class="module-card pa-4 d-flex flex-column justify-space-between cursor-pointer"
          @click="launchModule(mod)"
        >
          <div class="d-flex align-start justify-space-between mb-3">
            <div
              class="module-icon-wrap d-flex align-center justify-center"
              :style="{ backgroundColor: `${mod.color || '#0D9488'}22`, color: mod.color || '#0D9488' }"
            >
              <v-icon :icon="mod.icon || 'mdi-application-outline'" size="26" />
            </div>

            <v-chip
              size="x-small"
              :color="mod.edition === 'enterprise' ? 'accent' : 'primary'"
              variant="tonal"
              class="font-weight-bold text-uppercase"
            >
              {{ mod.edition }}
            </v-chip>
          </div>

          <div>
            <h3 class="text-subtitle-2 font-weight-bold mb-1 text-white">{{ mod.name }}</h3>
            <p class="text-caption text-medium-emphasis line-clamp-2 mb-0">{{ mod.summary }}</p>
          </div>

          <div class="d-flex align-center justify-space-between mt-3 pt-2 border-top-subtle">
            <span class="text-caption text-medium-emphasis">v{{ mod.version }}</span>
            <span class="text-caption text-primary font-weight-medium d-flex align-center ga-1">
              Buka <v-icon icon="mdi-arrow-right" size="14" />
            </span>
          </div>
        </div>
      </div>

      <!-- Footer Info -->
      <div class="mt-6 pt-3 d-flex align-center justify-space-between border-top-subtle text-caption text-medium-emphasis">
        <span>Total Modul Terdaftar: {{ registryStore.manifests.length }}</span>
        <span>Arsitektur: Modular Monolith Independent</span>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.launcher-card {
  background: #111827 !important;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
}

.search-field :deep(.v-field) {
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
}

.modules-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
  max-height: 480px;
  overflow-y: auto;
}

.module-card {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 12px;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  min-height: 140px;
}

.module-card:hover {
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(13, 148, 136, 0.5);
  transform: translateY(-2px);
  box-shadow: 0 10px 20px -5px rgba(13, 148, 136, 0.15);
}

.module-icon-wrap {
  width: 44px;
  height: 44px;
  border-radius: 10px;
}

.border-top-subtle {
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
