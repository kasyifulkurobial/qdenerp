<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import type { SystemHealthResponse } from '@nusa-erp/core-manifest';

const appStore = useAppStore();
const registryStore = useModuleRegistryStore();

const health = ref<SystemHealthResponse | null>(null);
const loading = ref(false);
const errorMsg = ref<string | null>(null);

async function refreshHealth() {
  loading.value = true;
  errorMsg.value = null;
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    if (res.ok) {
      health.value = await res.json();
    } else {
      errorMsg.value = `Server mengembalikan status ${res.status}: ${res.statusText}`;
    }
  } catch (err) {
    errorMsg.value = (err as Error).message || 'Gagal menghubungi backend API';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  refreshHealth();
});
</script>

<template>
  <div class="pa-6 max-w-1200 mx-auto">
    <!-- Top Action Bar -->
    <div class="d-flex align-center justify-space-between mb-6">
      <div class="d-flex align-center ga-3">
        <v-btn
          icon="mdi-arrow-left"
          variant="tonal"
          size="small"
          color="primary"
          to="/sales/orders"
        />
        <div>
          <h1 class="text-h5 font-weight-bold mb-0 text-primary">Diagnostik Sistem & Database</h1>
          <p class="text-caption text-secondary mb-0">
            Pemeriksaan integritas koneksi NestJS Core, PostgreSQL, dan Module Registry
          </p>
        </div>
      </div>

      <v-btn
        prepend-icon="mdi-refresh"
        color="primary"
        variant="flat"
        :loading="loading"
        @click="refreshHealth"
      >
        Periksa Ulang
      </v-btn>
    </div>

    <!-- Alert if error -->
    <v-alert
      v-if="errorMsg"
      type="warning"
      variant="tonal"
      class="mb-6 rounded-md"
      icon="mdi-alert-circle-outline"
    >
      {{ errorMsg }} — Periksa apakah backend API di <code>{{ appStore.apiBaseUrl }}</code> sedang berjalan.
    </v-alert>

    <!-- Health Metrics Grid -->
    <v-row class="mb-6">
      <v-col cols="12" sm="6" md="3">
        <div class="pa-4 status-box rounded-md">
          <div class="text-caption text-muted mb-1">Status Layanan Core</div>
          <div class="d-flex align-center ga-2">
            <v-icon
              :icon="health?.status === 'ok' ? 'mdi-check-circle' : 'mdi-alert-circle'"
              :color="health?.status === 'ok' ? 'var(--erp-status-success)' : 'var(--erp-status-warning)'"
              size="20"
            />
            <span class="text-h6 font-weight-bold text-uppercase">
              {{ health?.status || 'OFFLINE' }}
            </span>
          </div>
          <div class="text-caption text-muted mt-2">
            Versi: {{ health?.version || '-' }}
          </div>
        </div>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <div class="pa-4 status-box rounded-md">
          <div class="text-caption text-muted mb-1">Database PostgreSQL</div>
          <div class="d-flex align-center ga-2">
            <v-icon
              :icon="health?.database?.status === 'connected' ? 'mdi-database-check' : 'mdi-database-alert'"
              :color="health?.database?.status === 'connected' ? 'var(--erp-status-success)' : 'var(--erp-status-warning)'"
              size="20"
            />
            <span class="text-h6 font-weight-bold text-uppercase">
              {{ health?.database?.status || 'DISCONNECTED' }}
            </span>
          </div>
          <div class="text-caption text-muted mt-2">
            Latensi: {{ health?.database?.latencyMs ? `${health.database.latencyMs} ms` : 'N/A' }}
          </div>
        </div>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <div class="pa-4 status-box rounded-md">
          <div class="text-caption text-muted mb-1">Runtime Uptime</div>
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-clock-outline" color="var(--erp-primary)" size="20" />
            <span class="text-h6 font-weight-bold">
              {{ health ? `${health.uptime}s` : '-' }}
            </span>
          </div>
          <div class="text-caption text-muted mt-2">
            Env: {{ health?.environment || 'development' }}
          </div>
        </div>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <div class="pa-4 status-box rounded-md">
          <div class="text-caption text-muted mb-1">Modul Terdaftar</div>
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-view-grid" color="var(--erp-primary)" size="20" />
            <span class="text-h6 font-weight-bold">
              {{ registryStore.modules.length }}
            </span>
          </div>
          <div class="text-caption text-muted mt-2">
            Modular Monolith Manifest v1
          </div>
        </div>
      </v-col>
    </v-row>

    <!-- Module Manifests Table -->
    <div class="pa-5 status-box rounded-md">
      <div class="d-flex align-center justify-space-between mb-4">
        <div>
          <h2 class="text-subtitle-1 font-weight-bold mb-0">
            Daftar Modul Aplikasi Terdaftar
          </h2>
          <p class="text-caption text-muted mb-0">
            Modul bisnis terdaftar secara independen melalui kontrak manifest standar Nusa ERP
          </p>
        </div>
      </div>

      <v-table density="compact" class="manifest-table bg-transparent">
        <thead>
          <tr>
            <th class="text-left">ID Modul</th>
            <th class="text-left">Nama Modul</th>
            <th class="text-left">Edisi</th>
            <th class="text-left">Kategori</th>
            <th class="text-left">Status</th>
            <th class="text-left">Rute Default</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="mod in registryStore.modules" :key="mod.id">
            <td class="font-weight-mono text-primary text-caption">{{ mod.id }}</td>
            <td class="font-weight-medium">{{ mod.name }}</td>
            <td>
              <span class="text-caption font-weight-bold text-uppercase">
                {{ mod.edition }}
              </span>
            </td>
            <td class="text-caption text-uppercase">{{ mod.category }}</td>
            <td>
              <span class="text-caption" :class="mod.isInstalled ? 'text-success' : 'text-muted'">
                {{ mod.isInstalled ? 'Terpasang' : 'Belum Dipasang' }}
              </span>
            </td>
            <td class="text-caption text-muted">
              {{ mod.defaultPath }}
            </td>
          </tr>
        </tbody>
      </v-table>
    </div>
  </div>
</template>

<style scoped>
.max-w-1200 {
  max-width: 1200px;
}

.status-box {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  box-shadow: var(--erp-shadow-sm);
}

.manifest-table th {
  color: var(--erp-text-muted) !important;
  font-size: 0.75rem !important;
  text-transform: uppercase;
  border-bottom: 1px solid var(--erp-divider) !important;
}

.manifest-table td {
  border-bottom: 1px solid var(--erp-divider) !important;
  color: var(--erp-text-primary);
}

.font-weight-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>
