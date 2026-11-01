<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import type { ModuleCatalogItem, ModuleInstallationPlan } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar from '@/components/fragments/FilterToolbar.vue';

const registry = useModuleRegistryStore();
const authStore = useAuthStore();
const licenseStore = useLicenseStore();

// Local state
const searchQuery = ref('');
const selectedFilter = ref<'all' | 'community' | 'enterprise' | 'installed'>('all');

// Dialog states
const isPlanDialogOpen = ref(false);
const isDisableDialogOpen = ref(false);
const selectedModule = ref<ModuleCatalogItem | null>(null);
const currentPlan = ref<ModuleInstallationPlan | null>(null);
const isActionLoading = ref(false);
const dialogErrorMessage = ref<string | null>(null);

// Notification feedback
const snackbar = ref({
  show: false,
  message: '',
  color: 'success',
});

onMounted(async () => {
  await Promise.all([
    registry.fetchCatalog(),
    registry.fetchInstalled(),
    registry.fetchNavigation(),
    licenseStore.load(),
  ]);
});

// Effective edition from the verified license (Phase 15)
const tenantEdition = computed(() => licenseStore.edition);

/** The server decides entitlement per module; an installed module keeps its data when it is locked. */
const isLocked = (item: ModuleCatalogItem) => item.isEntitled === false;

// Can manage modules check
const canManage = computed(() => {
  return authStore.hasPermission('modules.manage') || authStore.isSystemAdmin;
});

// Filtered module list
const filteredModules = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  let list = registry.catalog;

  if (selectedFilter.value === 'community') {
    list = list.filter((m) => m.edition === 'community');
  } else if (selectedFilter.value === 'enterprise') {
    list = list.filter((m) => m.edition === 'enterprise');
  } else if (selectedFilter.value === 'installed') {
    list = list.filter((m) => m.status === 'INSTALLED');
  }

  if (query) {
    list = list.filter(
      (m) =>
        m.name.toLowerCase().includes(query) ||
        m.summary.toLowerCase().includes(query) ||
        m.category.toLowerCase().includes(query) ||
        m.id.toLowerCase().includes(query),
    );
  }

  return list;
});

// Open Install Plan Dialog
async function handleInstallClick(module: ModuleCatalogItem) {
  selectedModule.value = module;
  dialogErrorMessage.value = null;
  currentPlan.value = null;
  isPlanDialogOpen.value = true;
  isActionLoading.value = true;

  try {
    const plan = await registry.getPlan(module.id);
    currentPlan.value = plan;
  } catch (err: any) {
    dialogErrorMessage.value = err.message || 'The installation plan could not be loaded.';
  } finally {
    isActionLoading.value = false;
  }
}

// Confirm Installation
async function confirmInstall() {
  if (!selectedModule.value) return;
  isActionLoading.value = true;
  dialogErrorMessage.value = null;

  try {
    const result = await registry.installModule(selectedModule.value.id);
    isPlanDialogOpen.value = false;
    snackbar.value = {
      show: true,
      message: result.message,
      color: 'success',
    };
  } catch (err: any) {
    dialogErrorMessage.value = err.message || 'The app could not be installed.';
  } finally {
    isActionLoading.value = false;
  }
}

// Open Disable Dialog
function handleDisableClick(module: ModuleCatalogItem) {
  selectedModule.value = module;
  dialogErrorMessage.value = null;
  isDisableDialogOpen.value = true;
}

// Confirm Disable
async function confirmDisable() {
  if (!selectedModule.value) return;
  isActionLoading.value = true;
  dialogErrorMessage.value = null;

  try {
    const result = await registry.disableModule(selectedModule.value.id);
    isDisableDialogOpen.value = false;
    snackbar.value = {
      show: true,
      message: result.message,
      color: 'success',
    };
  } catch (err: any) {
    dialogErrorMessage.value = err.message || 'The app could not be disabled.';
  } finally {
    isActionLoading.value = false;
  }
}

// Quick Re-enable
async function handleEnableClick(module: ModuleCatalogItem) {
  isActionLoading.value = true;
  try {
    const result = await registry.enableModule(module.id);
    snackbar.value = {
      show: true,
      message: result.message,
      color: 'success',
    };
  } catch (err: any) {
    snackbar.value = {
      show: true,
      message: err.message || 'The app could not be enabled.',
      color: 'error',
    };
  } finally {
    isActionLoading.value = false;
  }
}
type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'success' | 'warning' | 'info' | 'neutral'): Tone =>
  kind === 'neutral' ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' } : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

/** State shown per module, from the registry status and the server's entitlement decision only. */
function stateTone(item: ModuleCatalogItem): Tone {
  if (item.status === 'INSTALLED') return isLocked(item) ? tone('Installed, locked', 'warning') : tone('Installed', 'success');
  if (item.status === 'DISABLED') return tone('Disabled', 'neutral');
  if (item.status === 'ERROR') return tone('Error', 'warning');
  return isLocked(item) ? tone('License required', 'info') : tone('Available', 'neutral');
}

const nameOf = (id: string) => registry.catalog.find((m) => m.id === id)?.name ?? id;

const filterOptions = computed(() => [
  { id: 'all', label: 'All', badge: registry.catalog.length },
  { id: 'installed', label: 'Installed', badge: registry.catalog.filter((m) => m.status === 'INSTALLED').length },
  { id: 'community', label: 'Community', badge: registry.catalog.filter((m) => m.edition === 'community').length },
  { id: 'enterprise', label: 'Enterprise', badge: registry.catalog.filter((m) => m.edition === 'enterprise').length },
]);
</script>

<template>
  <div class="wp-page catalog">
    <PageHeader title="Apps Catalog" subtitle="Install, disable and re-enable apps for this tenant. Data is kept while an app is disabled.">
      <template #actions>
        <span class="edition">{{ tenantEdition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }} edition</span>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-3">
      <FilterToolbar v-model="selectedFilter" :options="filterOptions" />
      <v-text-field
        v-model="searchQuery"
        class="wp-grow search"
        placeholder="Search apps"
        prepend-inner-icon="mdi-magnify"
        density="compact"
        hide-details
        clearable
        aria-label="Search apps"
      />
    </div>

    <v-alert v-if="registry.error" type="error" variant="tonal" density="compact" class="mb-3">{{ registry.error }}</v-alert>

    <div class="list" :aria-busy="registry.isLoading">
      <template v-if="registry.isLoading && registry.catalog.length === 0">
        <div v-for="n in 6" :key="n" class="row"><v-skeleton-loader type="list-item-avatar-two-line" class="w-100" /></div>
      </template>
      <p v-else-if="filteredModules.length === 0" class="empty">No apps match the filter or search.</p>

      <div v-for="item in filteredModules" v-else :key="item.id" class="row" :class="{ locked: isLocked(item) }">
        <span class="icon"><v-icon :icon="item.icon || 'mdi-puzzle-outline'" size="20" /></span>
        <div class="info">
          <div class="name-line">
            <span class="name">{{ item.name }}</span>
            <span class="edition-label">{{ item.edition === 'enterprise' ? 'Enterprise' : 'Community' }}</span>
          </div>
          <p class="summary">{{ item.summary }}</p>
          <p v-if="item.dependencies?.length" class="meta">Requires {{ item.dependencies.map(nameOf).join(', ') }}</p>
          <p v-if="isLocked(item)" class="meta">
            Requires the "{{ item.id }}" module entitlement on an Enterprise license{{ item.status === 'AVAILABLE' ? '' : '; existing data is kept' }}.
            <router-link v-if="authStore.hasPermission('licensing.read')" to="/admin/license" class="link">View license</router-link>
          </p>
          <p v-if="item.status === 'INSTALLED' && item.reverseDependencies?.length" class="meta">Used by {{ item.reverseDependencies.join(', ') }}</p>
        </div>
        <ToneChip class="state" :tone="stateTone(item)" />
        <div class="actions">
          <template v-if="canManage">
            <v-btn v-if="item.status === 'AVAILABLE' && !isLocked(item)" color="primary" variant="flat" size="small" :disabled="isActionLoading" @click="handleInstallClick(item)">Install</v-btn>
            <v-btn v-else-if="item.status === 'DISABLED'" color="primary" variant="outlined" size="small" :disabled="isActionLoading || !item.canEnable" @click="handleEnableClick(item)">Enable again</v-btn>
            <v-btn
              v-else-if="item.status === 'INSTALLED' && !item.isCore"
              variant="text"
              size="small"
              :disabled="isActionLoading"
              :title="item.canDisable ? 'Disable app' : `Used by ${item.reverseDependencies.join(', ')}`"
              @click="handleDisableClick(item)"
            >
              Disable
            </v-btn>
          </template>
        </div>
      </div>
    </div>

    <v-dialog v-model="isPlanDialogOpen" max-width="520" persistent>
      <v-card>
        <v-card-title class="dialog-title">Install {{ selectedModule?.name }}</v-card-title>
        <v-card-text>
          <v-alert v-if="dialogErrorMessage" type="error" variant="tonal" density="compact" class="mb-3">{{ dialogErrorMessage }}</v-alert>
          <v-skeleton-loader v-if="isActionLoading && !currentPlan" type="paragraph" />
          <template v-else-if="currentPlan">
            <p class="mb-2">The following apps will be installed, in this order:</p>
            <ol class="plan">
              <li v-for="modId in currentPlan.dependenciesToInstall" :key="modId">{{ nameOf(modId) }}</li>
            </ol>
            <p v-if="currentPlan.alreadyInstalledDependencies?.length" class="meta mt-2">
              Already installed: {{ currentPlan.alreadyInstalledDependencies.map(nameOf).join(', ') }}
            </p>
            <v-alert v-if="currentPlan.warnings?.length" type="warning" variant="tonal" density="compact" class="mt-3">
              <div v-for="w in currentPlan.warnings" :key="w">{{ w }}</div>
            </v-alert>
          </template>
        </v-card-text>
        <v-card-actions class="px-6 pb-4">
          <v-spacer />
          <v-btn variant="text" :disabled="isActionLoading" @click="isPlanDialogOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="isActionLoading && Boolean(currentPlan)" :disabled="Boolean(isActionLoading || !currentPlan || !currentPlan.canInstall)" @click="confirmInstall">
            Install
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isDisableDialogOpen" max-width="460" persistent>
      <v-card>
        <v-card-title class="dialog-title">Disable {{ selectedModule?.name }}?</v-card-title>
        <v-card-text>
          <v-alert v-if="dialogErrorMessage" type="error" variant="tonal" density="compact" class="mb-3">{{ dialogErrorMessage }}</v-alert>
          The app's menus and tabs close for every user of the tenant. Its transaction data is kept and becomes available again
          when the app is enabled.
        </v-card-text>
        <v-card-actions class="px-6 pb-4">
          <v-spacer />
          <v-btn variant="text" :disabled="isActionLoading" @click="isDisableDialogOpen = false">Cancel</v-btn>
          <v-btn color="error" variant="flat" :loading="isActionLoading" @click="confirmDisable">Disable</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar.show" :color="snackbar.color" timeout="4000" location="bottom right">
      {{ snackbar.message }}
      <template #actions>
        <v-btn variant="text" @click="snackbar.show = false">Close</v-btn>
      </template>
    </v-snackbar>
  </div>
</template>

<style scoped>
.catalog {
  padding: 20px var(--erp-page-pad);
}

.edition {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.search {
  max-width: 360px;
}

.list {
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  background-color: var(--erp-surface);
  overflow: hidden;
}

.row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 160px 150px;
  align-items: center;
  gap: 4px 16px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--erp-divider);
}

.row:last-child {
  border-bottom: none;
}

@media (max-width: 719px) {
  .row {
    grid-template-columns: 36px minmax(0, 1fr);
  }
  .state,
  .actions {
    grid-column: 2;
    justify-self: start;
  }
}

.icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}

.row.locked .icon {
  background-color: var(--erp-disabled-bg);
  color: var(--erp-text-muted);
}

.name-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.name {
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.edition-label {
  font-size: 12px;
  color: var(--erp-text-muted);
}

.summary {
  margin: 2px 0 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.meta {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--erp-text-muted);
}

.state {
  justify-self: start;
}

.actions {
  display: flex;
  justify-content: flex-end;
}

.link {
  font-weight: 600;
  color: var(--erp-link);
}

.empty {
  margin: 0;
  padding: 32px 16px;
  color: var(--erp-text-secondary);
}

.dialog-title {
  font-size: 17px;
  font-weight: 600;
  padding: 20px 24px 8px;
}

.plan {
  margin: 0;
  padding-left: 20px;
}
</style>
