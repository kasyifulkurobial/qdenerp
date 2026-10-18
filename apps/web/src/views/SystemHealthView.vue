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
  registryStore.syncWithBackend();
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
          to="/"
        />
        <div>
          <h1 class="text-h5 font-weight-bold mb-0 text-white">Diagnostik Sistem & Database</h1>
          <p class="text-caption text-medium-emphasis mb-0">
            Pemeriksaan integritas koneksi NestJS Core, PostgreSQL, dan Module Registry
          </p>
        </div>
      </div>

      <v-btn
        prepend-icon="mdi-refresh"
        color="primary"
        variant="tonal"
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
      class="mb-6 rounded-lg"
      icon="mdi-alert-circle-outline"
    >
      {{ errorMsg }} — Periksa apakah backend API di <code>{{ appStore.apiBaseUrl }}</code> sedang berjalan.
    </v-alert>

    <!-- Health Metrics Grid -->
    <v-row class="mb-6">
      <v-col cols="12" sm="6" md="3">
        <v-card class="pa-4 status-box" rounded="xl">
          <div class="text-caption text-medium-emphasis mb-1">Status Layanan Core</div>
          <div class="d-flex align-center ga-2">
            <v-icon
              :icon="health?.status === 'ok' ? 'mdi-check-circle' : 'mdi-alert-circle'"
              :color="health?.status === 'ok' ? 'success' : 'warning'"
              size="20"
            />
            <span class="text-h6 font-weight-bold text-white text-uppercase">
              {{ health?.status || 'OFFLINE' }}
            </span>
          </div>
          <div class="text-caption text-medium-emphasis mt-2">
            Versi: {{ health?.version || '-' }}
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="pa-4 status-box" rounded="xl">
          <div class="text-caption text-medium-emphasis mb-1">Database PostgreSQL</div>
          <div class="d-flex align-center ga-2">
            <v-icon
              :icon="health?.database?.status === 'connected' ? 'mdi-database-check' : 'mdi-database-alert'"
              :color="health?.database?.status === 'connected' ? 'success' : 'warning'"
              size="20"
            />
            <span class="text-h6 font-weight-bold text-white text-uppercase">
              {{ health?.database?.status || 'DISCONNECTED' }}
            </span>
          </div>
          <div class="text-caption text-medium-emphasis mt-2">
            Latensi: {{ health?.database?.latencyMs ? `${health.database.latencyMs} ms` : 'N/A' }}
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="pa-4 status-box" rounded="xl">
          <div class="text-caption text-medium-emphasis mb-1">Runtime Uptime</div>
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-clock-outline" color="secondary" size="20" />
            <span class="text-h6 font-weight-bold text-white">
              {{ health ? `${health.uptime}s` : '-' }}
            </span>
          </div>
          <div class="text-caption text-medium-emphasis mt-2">
            Env: {{ health?.environment || 'development' }}
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" sm="6" md="3">
        <v-card class="pa-4 status-box" rounded="xl">
          <div class="text-caption text-medium-emphasis mb-1">Modul Terdaftar</div>
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-view-grid" color="primary" size="20" />
            <span class="text-h6 font-weight-bold text-white">
              {{ registryStore.manifests.length }}
            </span>
          </div>
          <div class="text-caption text-medium-emphasis mt-2">
            Modular Monolith Manifest v1
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Module Manifests Table -->
    <v-card class="pa-5 status-box rounded-xl">
      <div class="d-flex align-center justify-space-between mb-4">
        <div>
          <h2 class="text-subtitle-1 font-weight-bold mb-0 text-white">
            Daftar Kontrak Manifest Modul
          </h2>
          <p class="text-caption text-medium-emphasis mb-0">
            Modul bisnis terdaftar secara independen melalui schema manifest standar Nusa ERP
          </p>
        </div>
      </div>

      <v-table density="compact" class="manifest-table bg-transparent">
        <thead>
          <tr>
            <th class="text-left">ID Modul</th>
            <th class="text-left">Nama Modul</th>
            <th class="text-left">Versi</th>
            <th class="text-left">Edisi</th>
            <th class="text-left">Kategori</th>
            <th class="text-left">Dependensi</th>
            <th class="text-left">Izin (Permissions)</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="mod in registryStore.manifests" :key="mod.id">
            <td class="font-weight-mono text-primary text-caption">{{ mod.id }}</td>
            <td class="font-weight-medium text-white">{{ mod.name }}</td>
            <td class="text-caption">v{{ mod.version }}</td>
            <td>
              <v-chip
                size="x-small"
                :color="mod.edition === 'enterprise' ? 'accent' : 'primary'"
                variant="tonal"
                class="text-uppercase font-weight-bold"
              >
                {{ mod.edition }}
              </v-chip>
            </td>
            <td class="text-caption text-uppercase">{{ mod.category }}</td>
            <td class="text-caption">
              {{ mod.dependencies && mod.dependencies.length > 0 ? mod.dependencies.join(', ') : 'None' }}
            </td>
            <td class="text-caption">
              {{ mod.permissions ? mod.permissions.map(p => p.code).join(', ') : '-' }}
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
  </div>
</template>

<style scoped>
.max-w-1200 {
  max-width: 1200px;
}

.status-box {
  background: #111827 !important;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.manifest-table th {
  color: #94A3B8 !important;
  font-size: 0.75rem !important;
  text-transform: uppercase;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
}

.manifest-table td {
  border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
}

.font-weight-mono {
  font-family: 'JetBrains Mono', monospace;
}
</style>
