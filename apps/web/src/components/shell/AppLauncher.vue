<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore, type LegacyModuleMetadata } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import { useRouter } from 'vue-router';

const appStore = useAppStore();
const moduleRegistry = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();
const router = useRouter();

const searchQuery = ref('');
const showUninstalledNotice = ref(false);
const uninstalledNoticeAppName = ref('');

// Refresh catalog whenever launcher is opened
watch(
  () => appStore.isAppLauncherOpen,
  (isOpen) => {
    if (isOpen) {
      moduleRegistry.fetchCatalog();
      moduleRegistry.fetchInstalled();
      moduleRegistry.fetchNavigation();
    }
  },
);

const canManageModules = computed(() => {
  return authStore.hasPermission('modules.read') || authStore.isSystemAdmin;
});

const filteredModules = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return moduleRegistry.modules;
  return moduleRegistry.modules.filter(
    (m) =>
      m.name.toLowerCase().includes(q) ||
      m.summary.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q),
  );
});

function launchModule(mod: LegacyModuleMetadata) {
  if (!mod.isInstalled) {
    uninstalledNoticeAppName.value = mod.name;
    showUninstalledNotice.value = true;
    return;
  }

  moduleRegistry.setActiveModule(mod.id);
  const primaryNav = mod.navigation && mod.navigation.length > 0 ? mod.navigation[0]! : null;

  const targetPath = primaryNav?.path || mod.defaultPath || '/';
  const targetLabel = primaryNav?.label || mod.name;
  const targetIcon = primaryNav?.icon || mod.icon;

  workspaceStore.openTab({
    moduleId: mod.id,
    viewId: primaryNav ? primaryNav.id.replace(`${mod.id}-`, '') : 'overview',
    title: targetLabel,
    icon: targetIcon,
    path: targetPath,
  });

  router.push(targetPath);
  appStore.closeAppLauncher();
}

function openAppsCatalog() {
  appStore.closeAppLauncher();
  moduleRegistry.setActiveModule('workspace');
  workspaceStore.openTab({
    moduleId: 'workspace',
    viewId: 'admin-apps',
    title: 'Apps Catalog',
    icon: 'mdi-apps',
    path: '/admin/apps',
  });
  router.push('/admin/apps');
}
</script>

<template>
  <!-- App Launcher Dialog -->
  <v-dialog
    v-model="appStore.isAppLauncherOpen"
    max-width="660"
    transition="fade-transition"
    class="app-launcher-modal"
  >
    <div class="launcher-container pa-6">
      <!-- Header & Search -->
      <div class="d-flex align-center justify-space-between mb-4">
        <div>
          <h2 class="launcher-title mb-1">Aplikasi & Modul Bisnis</h2>
          <p class="launcher-subtitle mb-0">Pilih aplikasi aktif untuk dibuka pada Business Desktop Workspace</p>
        </div>
        <button
          type="button"
          class="close-btn d-flex align-center justify-center"
          aria-label="Tutup"
          @click="appStore.closeAppLauncher()"
        >
          <v-icon icon="mdi-close" size="18" />
        </button>
      </div>

      <!-- Search Input -->
      <div class="search-box d-flex align-center px-3 mb-4">
        <v-icon icon="mdi-magnify" size="18" color="var(--erp-text-muted)" class="mr-2" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Cari modul (Sales, Contacts, CRM, Purchase, Inventory)..."
          class="search-input"
          spellcheck="false"
          autocomplete="off"
          autofocus
        />
        <span v-if="searchQuery" class="clear-btn" @click="searchQuery = ''">✕</span>
      </div>

      <!-- Uninstalled Module Alert Notice -->
      <v-alert
        v-if="showUninstalledNotice"
        type="info"
        variant="tonal"
        color="info"
        closable
        class="mb-4 rounded-md text-caption"
        @click:close="showUninstalledNotice = false"
      >
        <div class="d-flex align-center justify-space-between">
          <span>Modul <strong>{{ uninstalledNoticeAppName }}</strong> belum dipasang di instans ini.</span>
          <v-btn
            v-if="canManageModules"
            size="x-small"
            variant="flat"
            color="var(--erp-primary)"
            class="text-white ml-2 text-none"
            @click="openAppsCatalog"
          >
            Buka Apps Catalog
          </v-btn>
        </div>
      </v-alert>

      <!-- Apps Grid -->
      <div class="modules-grid mb-4">
        <div
          v-for="mod in filteredModules"
          :key="mod.id"
          class="app-card pa-4 d-flex flex-column justify-space-between"
          :class="{
            'is-active': moduleRegistry.activeModuleId === mod.id,
            'is-disabled': !mod.isInstalled,
          }"
          tabindex="0"
          role="button"
          @click="launchModule(mod)"
          @keydown.enter="launchModule(mod)"
        >
          <div class="d-flex align-center justify-space-between mb-3">
            <div class="app-icon-box d-flex align-center justify-center">
              <v-icon :icon="mod.icon" size="22" />
            </div>

            <span
              class="status-badge"
              :class="mod.isInstalled ? 'badge-installed' : 'badge-uninstalled'"
            >
              {{ mod.isInstalled ? (moduleRegistry.activeModuleId === mod.id ? 'Aktif' : 'Terpasang') : (mod.edition === 'enterprise' ? 'Enterprise' : 'Tersedia') }}
            </span>
          </div>

          <div>
            <h3 class="app-name mb-1">{{ mod.name }}</h3>
            <p class="app-summary mb-0">{{ mod.summary }}</p>
          </div>

          <div class="d-flex align-center justify-space-between mt-3 pt-2 app-card-footer">
            <span class="app-category">{{ mod.edition }}</span>
            <span v-if="mod.isInstalled" class="open-link font-weight-medium">
              Buka Modul
            </span>
            <span v-else class="text-muted text-caption">
              {{ mod.edition === 'enterprise' ? 'Terkunci' : 'Belum Dipasang' }}
            </span>
          </div>
        </div>
      </div>

      <!-- Footer with quick link to Apps Catalog for Admins -->
      <div v-if="canManageModules" class="launcher-footer pt-3 d-flex align-center justify-space-between">
        <span class="footer-hint">Administrator Instans</span>
        <button type="button" class="btn-catalog-link d-flex align-center ga-1" @click="openAppsCatalog">
          <v-icon icon="mdi-apps" size="16" />
          <span>Kelola Aplikasi di Apps Catalog</span>
        </button>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.launcher-container {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-lg);
}

.launcher-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--erp-text-primary);
  line-height: 1.2;
}

.launcher-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.close-btn {
  width: 28px;
  height: 28px;
  background: transparent;
  border: none;
  border-radius: var(--erp-radius-sm);
  color: var(--erp-text-muted);
  cursor: pointer;
  transition: all 0.15s ease;
}

.close-btn:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.close-btn:focus-visible,
.app-card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.search-box {
  height: 38px;
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.search-box:focus-within {
  border-color: var(--erp-primary);
  box-shadow: 0 0 0 1px var(--erp-primary);
}

.search-input {
  width: 100%;
  border: none !important;
  background: transparent;
  outline: none !important;
  box-shadow: none !important;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.search-input:focus,
.search-input:focus-visible {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.search-input::placeholder {
  color: var(--erp-text-muted);
}

.clear-btn {
  font-size: 12px;
  color: var(--erp-text-muted);
  cursor: pointer;
}

.modules-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  max-height: 400px;
  overflow-y: auto;
}

.app-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
  transition: all 0.15s ease-in-out;
  min-height: 130px;
}

.app-card:hover:not(.is-disabled) {
  background-color: var(--erp-hover);
  border-color: #CBD5CD;
  box-shadow: var(--erp-shadow-sm);
}

.app-card.is-active {
  border-color: var(--erp-primary);
  background-color: var(--erp-primary-soft);
}

.app-card.is-disabled {
  opacity: 0.7;
  background-color: #F8F9F8;
  cursor: pointer;
}

.app-icon-box {
  width: 36px;
  height: 36px;
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  border-radius: var(--erp-radius-md);
}

.is-active .app-icon-box {
  background-color: var(--erp-primary);
  color: #FFFFFF;
}

.app-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.app-summary {
  font-size: 12px;
  color: var(--erp-text-secondary);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.status-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
}

.badge-installed {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
}

.badge-uninstalled {
  background-color: #F0F2F1;
  color: var(--erp-text-muted);
}

.app-card-footer {
  border-top: 1px solid var(--erp-divider);
}

.app-category {
  font-size: 11px;
  text-transform: uppercase;
  color: var(--erp-text-muted);
  font-weight: 600;
  letter-spacing: 0.04em;
}

.open-link {
  font-size: 12px;
  color: var(--erp-text-primary);
}

.launcher-footer {
  border-top: 1px solid var(--erp-divider);
}

.footer-hint {
  font-size: 12px;
  color: var(--erp-text-muted);
}

.btn-catalog-link {
  background: transparent;
  border: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-primary);
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-catalog-link:hover {
  text-decoration: underline;
}
</style>
