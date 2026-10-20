<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useTenantStore } from '@/stores/tenant';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAppStore } from '@/stores/app';

const router = useRouter();
const tenantStore = useTenantStore();
const moduleRegistry = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();
const appStore = useAppStore();

const isCheckingHealth = ref(false);
const healthStatus = ref<'online' | 'offline' | 'checking'>('checking');
const dbLatency = ref<number | null>(null);

async function checkHealth() {
  isCheckingHealth.value = true;
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    if (res.ok) {
      const data = await res.json();
      healthStatus.value = 'online';
      dbLatency.value = data?.database?.latencyMs ?? 2;
    } else {
      healthStatus.value = 'offline';
    }
  } catch {
    healthStatus.value = 'offline';
  } finally {
    isCheckingHealth.value = false;
  }
}

function openModule(moduleId: string, path: string, title: string, icon: string) {
  moduleRegistry.setActiveModule(moduleId);
  workspaceStore.openTab({
    moduleId,
    viewId: 'main',
    title,
    icon,
    path,
  });
  router.push(path);
}

function openHealthDetail() {
  workspaceStore.openTab({
    moduleId: 'workspace',
    viewId: 'health',
    title: 'Diagnostik Core',
    icon: 'mdi-heart-pulse',
    path: '/system/health',
  });
  router.push('/system/health');
}

onMounted(() => {
  checkHealth();
});
</script>

<template>
  <div class="workspace-home-page pa-4 pa-md-6">
    <!-- Welcome Header Card -->
    <div class="welcome-banner pa-5 mb-5 d-flex flex-wrap align-center justify-space-between ga-4">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <v-icon icon="mdi-view-dashboard-outline" size="24" color="var(--erp-text-primary)" />
          <h1 class="welcome-title mb-0">Beranda ERP Workspace</h1>
        </div>
        <p class="welcome-subtitle mb-0">
          Selamat datang di Sistem Operasi Bisnis <strong>{{ tenantStore.getActiveCompany().name }}</strong>. Kelola transaksi, stok gudang, dan relasi pelanggan dalam satu ruang kerja modular.
        </p>
      </div>

      <div class="d-flex align-center ga-2">
        <button
          type="button"
          class="btn-action-outline d-inline-flex align-center ga-1"
          @click="appStore.toggleAppLauncher()"
        >
          <v-icon icon="mdi-apps" size="18" />
          <span>App Launcher</span>
        </button>
        <button
          type="button"
          class="btn-action-primary d-inline-flex align-center ga-1"
          @click="openModule('sales', '/sales/orders', 'Orders', 'mdi-clipboard-list-outline')"
        >
          <v-icon icon="mdi-cart-outline" size="18" />
          <span>Buka Sales</span>
        </button>
      </div>
    </div>

    <!-- Quick Status / Metric Row -->
    <div class="metrics-grid mb-6">
      <div class="metric-card pa-4">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="metric-label">Modul Terpasang</span>
          <v-icon icon="mdi-puzzle-outline" size="18" color="var(--erp-text-muted)" />
        </div>
        <span class="metric-value d-block">3 Modul</span>
        <span class="metric-hint">Sales, Inventory, CRM Aktif</span>
      </div>

      <div class="metric-card pa-4">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="metric-label">Status Core API</span>
          <button
            type="button"
            class="refresh-icon-btn"
            title="Perbarui Status Core"
            :disabled="isCheckingHealth"
            @click="checkHealth"
          >
            <v-icon icon="mdi-refresh" size="16" />
          </button>
        </div>
        <div class="d-flex align-center ga-2 mb-1">
          <span
            class="status-dot"
            :class="{ 'is-online': healthStatus === 'online', 'is-offline': healthStatus === 'offline' }"
          />
          <span class="metric-value">
            {{ healthStatus === 'online' ? 'Online' : healthStatus === 'checking' ? 'Memeriksa...' : 'Offline' }}
          </span>
        </div>
        <span class="metric-hint cursor-pointer" @click="openHealthDetail">
          Latensi: {{ dbLatency ? `${dbLatency} ms` : 'Terkoneksi' }} · Lihat Diagnostik
        </span>
      </div>

      <div class="metric-card pa-4">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="metric-label">Entitas Bisnis Aktif</span>
          <v-icon icon="mdi-domain" size="18" color="var(--erp-text-muted)" />
        </div>
        <span class="metric-value d-block">{{ tenantStore.getActiveCompany().code }}</span>
        <span class="metric-hint">{{ tenantStore.getActiveCompany().name }} · {{ tenantStore.getActiveCompany().currency }}</span>
      </div>

      <div class="metric-card pa-4">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="metric-label">Edisi Platform</span>
          <v-icon icon="mdi-shield-check-outline" size="18" color="var(--erp-text-muted)" />
        </div>
        <span class="metric-value d-block">Community</span>
        <span class="metric-hint">Modular Monolith Kontrak v1</span>
      </div>
    </div>

    <!-- Business Modules Hub Grid -->
    <div class="mb-6">
      <div class="d-flex align-center justify-space-between mb-3">
        <h2 class="section-title mb-0">Aplikasi & Modul Bisnis Utama</h2>
        <span class="text-caption text-muted">Pilih modul untuk masuk ke ruang kerja kontekstual</span>
      </div>

      <div class="modules-grid">
        <!-- Module Card 1: Sales -->
        <div class="module-card pa-4 d-flex flex-column justify-space-between">
          <div>
            <div class="d-flex align-center justify-space-between mb-3">
              <div class="module-icon-box d-flex align-center justify-center">
                <v-icon icon="mdi-cart-outline" size="22" color="var(--erp-primary)" />
              </div>
              <span class="status-badge is-active">Aktif</span>
            </div>
            <h3 class="module-name mb-1">Sales & Distribusi</h3>
            <p class="module-desc mb-3">
              Kelola alur penawaran harga, validasi pesanan penjualan pelanggan, dan penerbitan faktur transaksi.
            </p>
          </div>

          <div class="module-card-footer pt-3 border-top-divider d-flex align-center justify-space-between">
            <span class="text-caption text-muted">128 Pesanan</span>
            <button
              type="button"
              class="module-open-btn"
              @click="openModule('sales', '/sales/orders', 'Orders', 'mdi-clipboard-list-outline')"
            >
              Buka Modul
            </button>
          </div>
        </div>

        <!-- Module Card 2: Inventory -->
        <div class="module-card pa-4 d-flex flex-column justify-space-between">
          <div>
            <div class="d-flex align-center justify-space-between mb-3">
              <div class="module-icon-box d-flex align-center justify-center">
                <v-icon icon="mdi-package-variant-closed" size="22" color="var(--erp-primary)" />
              </div>
              <span class="status-badge is-active">Aktif</span>
            </div>
            <h3 class="module-name mb-1">Inventory & Gudang</h3>
            <p class="module-desc mb-3">
              Manajemen multi-lokasi gudang, nomor seri produk, kartu stok otomatis, dan penerimaan barang masuk.
            </p>
          </div>

          <div class="module-card-footer pt-3 border-top-divider d-flex align-center justify-space-between">
            <span class="text-caption text-muted">450 SKU Produk</span>
            <button
              type="button"
              class="module-open-btn"
              @click="openModule('inventory', '/inventory/overview', 'Inventory Overview', 'mdi-view-dashboard-outline')"
            >
              Buka Modul
            </button>
          </div>
        </div>

        <!-- Module Card 3: CRM -->
        <div class="module-card pa-4 d-flex flex-column justify-space-between">
          <div>
            <div class="d-flex align-center justify-space-between mb-3">
              <div class="module-icon-box d-flex align-center justify-center">
                <v-icon icon="mdi-account-group-outline" size="22" color="var(--erp-primary)" />
              </div>
              <span class="status-badge is-active">Aktif</span>
            </div>
            <h3 class="module-name mb-1">CRM & Prospek Klien</h3>
            <p class="module-desc mb-3">
              Pipeline peluang bisnis, tahapan negosiasi, pencatatan kontak mitra, dan histori interaksi pelanggan.
            </p>
          </div>

          <div class="module-card-footer pt-3 border-top-divider d-flex align-center justify-space-between">
            <span class="text-caption text-muted">35 Peluang</span>
            <button
              type="button"
              class="module-open-btn"
              @click="openModule('crm', '/crm/overview', 'CRM Overview', 'mdi-account-group-outline')"
            >
              Buka Modul
            </button>
          </div>
        </div>

        <!-- Module Card 4: Purchase (Phase 9 Active Module) -->
        <div class="module-card pa-4 d-flex flex-column justify-space-between">
          <div>
            <div class="d-flex align-center justify-space-between mb-3">
              <div class="module-icon-box d-flex align-center justify-center">
                <v-icon icon="mdi-truck-outline" size="22" color="var(--erp-primary)" />
              </div>
              <span class="status-badge is-active">Aktif</span>
            </div>
            <h3 class="module-name mb-1">Purchase & Pengadaan</h3>
            <p class="module-desc mb-3">
              Pengadaan barang operasional, penawaran vendor (RFQ), pesanan resmi (PO), dan perbandingan harga.
            </p>
          </div>

          <div class="module-card-footer pt-3 border-top-divider d-flex align-center justify-space-between">
            <span class="text-caption text-muted">Pengadaan Terintegrasi</span>
            <button
              type="button"
              class="module-open-btn"
              @click="openModule('purchase', '/purchase/overview', 'Ikhtisar Pengadaan', 'mdi-truck-outline')"
            >
              Buka Modul
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.workspace-home-page {
  width: 100%;
}

.welcome-banner {
  background-color: var(--erp-primary-soft);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.welcome-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
  line-height: 1.2;
}

.welcome-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
  max-width: 800px;
}

.btn-action-primary {
  height: 36px;
  padding: 0 16px;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.btn-action-primary:hover {
  background-color: var(--erp-primary-hover);
}

.btn-action-outline {
  height: 36px;
  padding: 0 14px;
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.btn-action-outline:hover {
  background-color: var(--erp-hover);
}

.btn-action-primary:focus-visible,
.btn-action-outline:focus-visible,
.refresh-icon-btn:focus-visible,
.module-open-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}

.metric-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
}

.metric-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-weight: 500;
}

.metric-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
  line-height: 1.2;
}

.metric-hint {
  font-size: 11px;
  color: var(--erp-text-muted);
}

.status-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background-color: var(--erp-text-muted);
  display: inline-block;
}

.status-dot.is-online {
  background-color: var(--erp-status-success);
}

.status-dot.is-offline {
  background-color: var(--erp-status-error);
}

.refresh-icon-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  color: var(--erp-text-muted);
  padding: 2px;
  display: flex;
  align-items: center;
}

.refresh-icon-btn:hover {
  color: var(--erp-text-primary);
}

.section-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.modules-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}

.module-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-sm);
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
  min-height: 200px;
}

.module-card:hover {
  border-color: #CBD5CD;
  box-shadow: var(--erp-shadow-md);
}

.module-card.is-disabled {
  opacity: 0.65;
  background-color: var(--erp-disabled-bg);
}

.module-icon-box {
  width: 42px;
  height: 42px;
  background-color: var(--erp-primary-soft);
  border-radius: var(--erp-radius-md);
}

.status-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 12px;
  font-weight: 600;
}

.status-badge.is-active {
  background-color: var(--erp-status-success-bg);
  color: var(--erp-status-success);
}

.status-badge.is-muted {
  background-color: #E2ECE1;
  color: var(--erp-text-muted);
}

.module-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.module-desc {
  font-size: 12px;
  color: var(--erp-text-secondary);
  line-height: 1.4;
}

.module-card-footer {
  margin-top: auto;
}

.border-top-divider {
  border-top: 1px solid var(--erp-divider);
}

.module-open-btn {
  background: transparent;
  border: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-primary);
  cursor: pointer;
  padding: 0;
  transition: color 0.15s ease;
}

.module-open-btn:hover {
  color: var(--erp-primary-hover);
  text-decoration: underline;
}

@media (max-width: 1024px) {
  .metrics-grid,
  .modules-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 600px) {
  .metrics-grid,
  .modules-grid {
    grid-template-columns: 1fr;
  }
}
</style>
