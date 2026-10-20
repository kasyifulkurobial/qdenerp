<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useAuthStore } from '@/stores/auth';
import type { ModuleCatalogItem, ModuleInstallationPlan } from '@nusa-erp/core-manifest';

const registry = useModuleRegistryStore();
const authStore = useAuthStore();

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
  ]);
});

// Tenant edition badge
const tenantEdition = computed(() => {
  return authStore.tenant?.edition?.toUpperCase() || 'COMMUNITY';
});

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
    dialogErrorMessage.value = err.message || 'Gagal memuat rencana pemasangan.';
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
    dialogErrorMessage.value = err.message || 'Pemasangan modul gagal.';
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
    dialogErrorMessage.value = err.message || 'Gagal menonaktifkan modul.';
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
      message: err.message || 'Gagal mengaktifkan modul.',
      color: 'error',
    };
  } finally {
    isActionLoading.value = false;
  }
}
</script>

<template>
  <div class="apps-catalog-page pa-4 pa-md-6 w-100">
    <div class="catalog-card pa-6">
      <!-- Header row matching exact user visual mockup -->
      <div class="d-flex align-center justify-space-between mb-4">
        <div>
          <h1 class="catalog-title mb-1">Apps Catalog</h1>
          <p class="catalog-subtitle mb-0">Katalog modul resmi untuk mengaktifkan fitur bisnis sesuai kebutuhan tenant</p>
        </div>
        <div class="edition-badge">
          {{ tenantEdition }}
        </div>
      </div>

      <!-- Segmented filter pills matching mockup -->
      <div class="filter-segmented-bar d-flex align-center ga-2 mb-5">
        <button
          type="button"
          class="filter-pill"
          :class="{ 'is-active': selectedFilter === 'all' }"
          @click="selectedFilter = 'all'"
        >
          Semua
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ 'is-active': selectedFilter === 'community' }"
          @click="selectedFilter = 'community'"
        >
          Community
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ 'is-active': selectedFilter === 'enterprise' }"
          @click="selectedFilter = 'enterprise'"
        >
          Enterprise
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ 'is-active': selectedFilter === 'installed' }"
          @click="selectedFilter = 'installed'"
        >
          Terpasang
        </button>
      </div>

      <!-- Search input matching rounded design -->
      <div class="search-input-wrapper d-flex align-center px-4 mb-6">
        <v-icon icon="mdi-magnify" size="18" color="var(--erp-text-muted)" class="mr-2" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Cari aplikasi..."
          class="search-text-field"
          spellcheck="false"
          autocomplete="off"
        />
        <span v-if="searchQuery" class="clear-search-btn" @click="searchQuery = ''">✕</span>
      </div>

      <!-- Loading State -->
      <div v-if="registry.isLoading && registry.catalog.length === 0" class="text-center py-12">
        <v-progress-circular indeterminate color="var(--erp-primary)" size="36" />
        <p class="mt-3 text-caption text-secondary">Memuat katalog aplikasi...</p>
      </div>

      <!-- Empty State -->
      <div v-else-if="filteredModules.length === 0" class="text-center py-12 empty-box">
        <v-icon icon="mdi-package-variant" size="48" color="var(--erp-text-muted)" class="mb-2" />
        <h3 class="empty-title mb-1">Aplikasi Tidak Ditemukan</h3>
        <p class="empty-desc mb-0">Coba ubah kata kunci pencarian atau ganti filter kategori.</p>
      </div>

      <!-- 2-Column Cards Grid matching mockup -->
      <div v-else class="apps-grid">
        <div
          v-for="item in filteredModules"
          :key="item.id"
          class="module-card pa-5 d-flex flex-column justify-space-between"
          :class="{
            'is-enterprise-locked': item.edition === 'enterprise' && tenantEdition !== 'ENTERPRISE',
          }"
        >
          <div>
            <!-- Top Card Header: Icon box & Lock indicator -->
            <div class="d-flex align-center justify-space-between mb-3">
              <div class="app-icon-container d-flex align-center justify-center">
                <v-icon :icon="item.icon || 'mdi-puzzle-outline'" size="22" color="var(--erp-text-primary)" />
              </div>

              <!-- Lock icon if Enterprise requires entitlement -->
              <div v-if="item.edition === 'enterprise' && tenantEdition !== 'ENTERPRISE'" class="lock-indicator" title="Memerlukan Lisensi Enterprise">
                <v-icon icon="mdi-lock-outline" size="16" color="var(--erp-text-muted)" />
              </div>

              <!-- Status badge if installed/disabled -->
              <span v-else-if="item.status === 'INSTALLED'" class="status-chip chip-installed">
                Aktif
              </span>
              <span v-else-if="item.status === 'DISABLED'" class="status-chip chip-disabled">
                Nonaktif
              </span>
            </div>

            <!-- Title & Edition -->
            <h2 class="app-title mb-1">{{ item.name }}</h2>
            <div class="app-edition-label mb-2">{{ item.edition === 'enterprise' ? 'Enterprise' : 'Community' }}</div>
            <p class="app-description mb-0">{{ item.summary }}</p>

            <!-- Dependencies notice if any -->
            <div v-if="item.dependencies && item.dependencies.length > 0" class="dependencies-line mt-3">
              <span class="dep-label">Dependensi:</span>
              <span class="dep-values font-weight-medium"> {{ item.dependencies.join(', ') }}</span>
            </div>
          </div>

          <!-- Bottom Action Buttons matching user mockup -->
          <div class="card-action-bar mt-5">
            <!-- State 1: INSTALLED -->
            <div v-if="item.status === 'INSTALLED'" class="d-flex align-center ga-2">
              <button
                type="button"
                class="btn-installed flex-grow-1"
                disabled
              >
                Installed
              </button>

              <!-- Optional Disable Action for Installed Modules -->
              <button
                v-if="canManage && item.id !== 'workspace'"
                type="button"
                class="btn-secondary-action"
                :title="item.canDisable ? 'Nonaktifkan modul' : 'Uji proteksi dependensi modul'"
                @click="handleDisableClick(item)"
              >
                <v-icon icon="mdi-power" size="16" />
              </button>
            </div>

            <!-- State 2: DISABLED -->
            <div v-else-if="item.status === 'DISABLED'">
              <button
                type="button"
                class="btn-enable w-100"
                :disabled="!canManage || isActionLoading"
                @click="handleEnableClick(item)"
              >
                Aktifkan Kembali
              </button>
            </div>

            <!-- State 3: AVAILABLE (Enterprise Locked) -->
            <div v-else-if="item.edition === 'enterprise' && tenantEdition !== 'ENTERPRISE'">
              <button
                type="button"
                class="btn-locked w-100"
                disabled
              >
                Install
              </button>
            </div>

            <!-- State 4: AVAILABLE (Installable) -->
            <div v-else>
              <button
                type="button"
                class="btn-install w-100"
                :disabled="!canManage || isActionLoading"
                @click="handleInstallClick(item)"
              >
                Install
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Installation Plan Dialog -->
    <v-dialog v-model="isPlanDialogOpen" max-width="540" persistent>
      <v-card class="dialog-card pa-6">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-3">
            <div class="dialog-icon-box d-flex align-center justify-center">
              <v-icon :icon="selectedModule?.icon || 'mdi-puzzle-outline'" size="24" color="var(--erp-text-primary)" />
            </div>
            <div>
              <h2 class="dialog-title mb-0">Pasang {{ selectedModule?.name }}</h2>
              <div class="dialog-subtitle">Rencana Dependensi & Verifikasi Lisensi</div>
            </div>
          </div>
          <button
            type="button"
            class="dialog-close-btn"
            @click="isPlanDialogOpen = false"
            :disabled="isActionLoading"
          >
            ✕
          </button>
        </div>

        <v-divider class="mb-4" />

        <!-- Error alert if plan computation failed -->
        <v-alert
          v-if="dialogErrorMessage"
          type="error"
          variant="tonal"
          color="error"
          class="mb-4 text-caption rounded-md"
        >
          {{ dialogErrorMessage }}
        </v-alert>

        <!-- Loading spinner for plan -->
        <div v-if="isActionLoading && !currentPlan" class="py-8 text-center">
          <v-progress-circular indeterminate color="var(--erp-primary)" size="32" />
          <p class="mt-2 text-caption text-secondary">Menghitung urutan instalasi dependensi...</p>
        </div>

        <!-- Plan details -->
        <div v-else-if="currentPlan" class="plan-body">
          <p class="plan-intro mb-3">
            Sistem telah menganalisis grafik dependensi untuk <strong>{{ currentPlan.moduleName }}</strong>.
          </p>

          <div class="plan-section pa-3 mb-3">
            <div class="plan-section-title mb-2">
              <v-icon icon="mdi-format-list-checks" size="16" class="mr-1" />
              Modul yang akan dipasang:
            </div>
            <div class="plan-steps d-flex flex-column ga-2">
              <div
                v-for="(modId, idx) in currentPlan.dependenciesToInstall"
                :key="modId"
                class="step-item d-flex align-center justify-space-between px-3 py-2"
              >
                <div class="d-flex align-center ga-2">
                  <span class="step-num">{{ idx + 1 }}</span>
                  <span class="step-name font-weight-bold text-capitalize">{{ modId }}</span>
                </div>
                <span class="step-badge">Siap Dipasang</span>
              </div>
            </div>
          </div>

          <div v-if="currentPlan.alreadyInstalledDependencies && currentPlan.alreadyInstalledDependencies.length > 0" class="already-satisfied pa-3 mb-3">
            <div class="text-caption text-secondary mb-1">Dependensi yang sudah terpasang:</div>
            <div class="d-flex ga-1 flex-wrap">
              <span
                v-for="dep in currentPlan.alreadyInstalledDependencies"
                :key="dep"
                class="satisfied-chip"
              >
                ✓ {{ dep }}
              </span>
            </div>
          </div>

          <!-- Warnings if enterprise required -->
          <v-alert
            v-if="currentPlan.warnings && currentPlan.warnings.length > 0"
            type="warning"
            variant="tonal"
            color="warning"
            class="mb-4 text-caption rounded-md"
          >
            <div v-for="w in currentPlan.warnings" :key="w">{{ w }}</div>
          </v-alert>
        </div>

        <!-- Dialog Footer Actions -->
        <div class="d-flex align-center justify-end ga-3 mt-4">
          <button
            type="button"
            class="btn-dialog-cancel"
            @click="isPlanDialogOpen = false"
            :disabled="isActionLoading"
          >
            Batal
          </button>
          <button
            type="button"
            class="btn-dialog-confirm"
            :disabled="Boolean(isActionLoading || (currentPlan && !currentPlan.canInstall))"
            @click="confirmInstall"
          >
            <v-progress-circular
              v-if="isActionLoading"
              indeterminate
              size="16"
              width="2"
              class="mr-2"
            />
            <span>Konfirmasi Pasang</span>
          </button>
        </div>
      </v-card>
    </v-dialog>

    <!-- Disable Confirmation Dialog -->
    <v-dialog v-model="isDisableDialogOpen" max-width="480" persistent>
      <v-card class="dialog-card pa-6">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-3">
            <div class="dialog-icon-box dialog-icon-warning d-flex align-center justify-center">
              <v-icon icon="mdi-alert-circle-outline" size="24" color="#D97706" />
            </div>
            <div>
              <h2 class="dialog-title mb-0">Nonaktifkan Modul</h2>
              <div class="dialog-subtitle">{{ selectedModule?.name }}</div>
            </div>
          </div>
          <button
            type="button"
            class="dialog-close-btn"
            @click="isDisableDialogOpen = false"
            :disabled="isActionLoading"
          >
            ✕
          </button>
        </div>

        <v-divider class="mb-4" />

        <v-alert
          v-if="dialogErrorMessage"
          type="error"
          variant="tonal"
          color="error"
          class="mb-4 text-caption rounded-md"
        >
          {{ dialogErrorMessage }}
        </v-alert>

        <p class="dialog-text mb-3">
          Apakah Anda yakin ingin menonaktifkan modul <strong>{{ selectedModule?.name }}</strong>?
        </p>

        <div class="info-callout pa-3 mb-4">
          <div class="callout-title mb-1">
            <v-icon icon="mdi-shield-check-outline" size="16" class="mr-1" color="var(--erp-primary)" />
            Data Bisnis Aman
          </div>
          <p class="callout-desc mb-0">
            Penonaktifan hanya menutup tab aktif dan mencabut akses antarmuka modul. Seluruh catatan transaksi dan data bisnis di database tetap dipertahankan secara utuh.
          </p>
        </div>

        <div class="d-flex align-center justify-end ga-3">
          <button
            type="button"
            class="btn-dialog-cancel"
            @click="isDisableDialogOpen = false"
            :disabled="isActionLoading"
          >
            Batal
          </button>
          <button
            type="button"
            class="btn-dialog-danger"
            :disabled="isActionLoading"
            @click="confirmDisable"
          >
            <v-progress-circular
              v-if="isActionLoading"
              indeterminate
              size="16"
              width="2"
              class="mr-2"
            />
            <span>Nonaktifkan Modul</span>
          </button>
        </div>
      </v-card>
    </v-dialog>

    <!-- Feedback Snackbar -->
    <v-snackbar
      v-model="snackbar.show"
      :color="snackbar.color"
      timeout="4000"
      location="bottom right"
    >
      {{ snackbar.message }}
      <template #actions>
        <v-btn variant="text" @click="snackbar.show = false">Tutup</v-btn>
      </template>
    </v-snackbar>
  </div>
</template>

<style scoped>
.apps-catalog-page {
  background-color: var(--erp-background);
  min-height: calc(100vh - 120px);
}

.catalog-card {
  width: 100%;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-xl);
  box-shadow: var(--erp-shadow-sm);
}

.catalog-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
  letter-spacing: -0.01em;
}

.catalog-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.edition-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 4px 10px;
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  border-radius: 9999px;
  border: 1px solid var(--erp-border);
}

.filter-segmented-bar {
  border-bottom: 1px solid var(--erp-divider);
  padding-bottom: 8px;
}

.filter-pill {
  background: transparent;
  border: none;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  padding: 6px 14px;
  border-radius: 9999px;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.filter-pill:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.filter-pill.is-active {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.filter-pill:focus-visible,
.btn-install:focus-visible,
.btn-enable:focus-visible,
.btn-secondary-action:focus-visible,
.btn-dialog-cancel:focus-visible,
.btn-dialog-confirm:focus-visible,
.btn-dialog-danger:focus-visible,
.dialog-close-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.search-input-wrapper {
  height: 42px;
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border);
  border-radius: 9999px;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.02);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.search-input-wrapper:focus-within {
  border-color: var(--erp-primary);
  box-shadow: 0 0 0 1px var(--erp-primary);
}

.search-text-field {
  width: 100%;
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  font-size: 13px;
  color: var(--erp-text-primary);
  background: transparent;
}

.search-text-field:focus,
.search-text-field:focus-visible {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.search-text-field::placeholder {
  color: var(--erp-text-muted);
}

.clear-search-btn {
  font-size: 12px;
  color: var(--erp-text-muted);
  cursor: pointer;
}

.apps-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(440px, 1fr));
  gap: 16px;
}

@media (max-width: 768px) {
  .apps-grid {
    grid-template-columns: 1fr;
  }
}

.module-card {
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  transition: all 0.15s ease-in-out;
  min-height: 200px;
}

.module-card:hover {
  border-color: #CBD5CD;
  box-shadow: var(--erp-shadow-sm);
}

.app-icon-container {
  width: 42px;
  height: 42px;
  background-color: var(--erp-primary-soft);
  border-radius: var(--erp-radius-md);
}

.app-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.app-edition-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.app-description {
  font-size: 13px;
  color: var(--erp-text-secondary);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dependencies-line {
  font-size: 11px;
  color: var(--erp-text-muted);
}

.status-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.chip-installed {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
}

.chip-disabled {
  background-color: #FEE2E2;
  color: #991B1B;
}

/* Action buttons matching exact user visual mockup */
.btn-installed {
  height: 38px;
  background-color: transparent;
  border: 1px solid var(--erp-border);
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  cursor: default;
}

.btn-install {
  height: 38px;
  background-color: #1E2922;
  border: none;
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-install:hover:not(:disabled) {
  background-color: #344C40;
}

.btn-enable {
  height: 38px;
  background-color: var(--erp-primary-soft);
  border: 1px solid var(--erp-primary);
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary);
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-enable:hover:not(:disabled) {
  background-color: var(--erp-hover);
}

.btn-locked {
  height: 38px;
  background-color: #F3F4F6;
  border: 1px solid #E5E7EB;
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: #9CA3AF;
  cursor: not-allowed;
}

.btn-secondary-action {
  width: 38px;
  height: 38px;
  border-radius: 9999px;
  background-color: transparent;
  border: 1px solid var(--erp-border);
  color: var(--erp-text-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease-in-out;
}

.btn-secondary-action:hover {
  background-color: #FEE2E2;
  color: #DC2626;
  border-color: #FCA5A5;
}

/* Dialog Styles */
.dialog-card {
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-lg);
  border: 1px solid var(--erp-border);
}

.dialog-icon-box {
  width: 44px;
  height: 44px;
  background-color: var(--erp-primary-soft);
  border-radius: var(--erp-radius-md);
}

.dialog-icon-warning {
  background-color: #FEF3C7;
}

.dialog-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.dialog-subtitle {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.dialog-close-btn {
  background: transparent;
  border: none;
  font-size: 16px;
  color: var(--erp-text-muted);
  cursor: pointer;
}

.plan-body {
  font-size: 13px;
  color: var(--erp-text-primary);
}

.plan-section {
  background-color: var(--erp-hover);
  border-radius: var(--erp-radius-md);
  border: 1px solid var(--erp-border);
}

.plan-section-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.step-item {
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
}

.step-num {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.step-badge {
  font-size: 11px;
  color: var(--erp-primary);
  font-weight: 600;
}

.already-satisfied {
  background-color: #F0FDF4;
  border: 1px solid #BBF7D0;
  border-radius: var(--erp-radius-md);
}

.satisfied-chip {
  font-size: 11px;
  font-weight: 600;
  background-color: #DCFCE7;
  color: #166534;
  padding: 2px 8px;
  border-radius: 4px;
}

.info-callout {
  background-color: var(--erp-primary-soft);
  border-left: 3px solid var(--erp-primary);
  border-radius: var(--erp-radius-sm);
}

.callout-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.callout-desc {
  font-size: 12px;
  color: var(--erp-text-secondary);
  line-height: 1.4;
}

.btn-dialog-cancel {
  padding: 8px 18px;
  border-radius: var(--erp-radius-md);
  background: transparent;
  border: 1px solid var(--erp-border);
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.btn-dialog-confirm {
  padding: 8px 20px;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-primary);
  border: none;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: flex;
  align-items: center;
}

.btn-dialog-confirm:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-dialog-danger {
  padding: 8px 20px;
  border-radius: var(--erp-radius-md);
  background-color: #DC2626;
  border: none;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: flex;
  align-items: center;
}
</style>
