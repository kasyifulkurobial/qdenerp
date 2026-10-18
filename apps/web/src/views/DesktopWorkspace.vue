<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useTenantStore } from '@/stores/tenant';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useAppStore } from '@/stores/app';
import { useWorkspaceStore } from '@/stores/workspace';
import type { SystemHealthResponse } from '@nusa-erp/core-manifest';

const tenantStore = useTenantStore();
const registryStore = useModuleRegistryStore();
const appStore = useAppStore();
const workspaceStore = useWorkspaceStore();

const healthData = ref<SystemHealthResponse | null>(null);
const isCheckingHealth = ref(false);
const lastChecked = ref<string>('-');

async function checkSystemHealth() {
  isCheckingHealth.value = true;
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    if (res.ok) {
      healthData.value = await res.json();
      lastChecked.value = new Date().toLocaleTimeString('id-ID');
    }
  } catch (err) {
    console.error('Failed to reach backend:', err);
  } finally {
    isCheckingHealth.value = false;
  }
}

function openModulesView() {
  workspaceStore.openTab({
    id: 'tab-modules-registry',
    title: 'Modul Terdaftar',
    icon: 'mdi-view-grid-plus-outline',
    path: '/system/modules',
  });
}

function openHealthView() {
  workspaceStore.openTab({
    id: 'tab-system-health',
    title: 'Diagnostik Kesehatan API & DB',
    icon: 'mdi-heart-pulse',
    path: '/system/health',
  });
}

onMounted(() => {
  registryStore.syncWithBackend();
  checkSystemHealth();
});
</script>

<template>
  <div class="workspace-container pa-6">
    <!-- Hero Header -->
    <div class="hero-card pa-6 mb-6 rounded-xl">
      <div class="d-flex flex-wrap align-center justify-space-between ga-4">
        <div>
          <div class="d-flex align-center ga-2 mb-2">
            <v-chip color="primary" size="small" variant="tonal" class="font-weight-bold">
              PHASE 1: FOUNDATION
            </v-chip>
            <v-chip color="surface-variant" size="small" variant="tonal">
              SME / UMKM Ready
            </v-chip>
          </div>
          <h1 class="text-h4 font-weight-bold mb-1 text-white">
            Nusa ERP Business Desktop
          </h1>
          <p class="text-body-2 text-medium-emphasis mb-0">
            Platform modular independen untuk otomatisasi operasional dan tata kelola bisnis Indonesia.
          </p>
        </div>

        <div class="d-flex align-center ga-3">
          <v-btn
            prepend-icon="mdi-apps"
            color="primary"
            variant="flat"
            rounded="lg"
            class="text-none font-weight-bold"
            @click="appStore.openAppLauncher()"
          >
            Buka App Launcher
          </v-btn>

          <v-btn
            prepend-icon="mdi-magnify"
            variant="outlined"
            rounded="lg"
            class="text-none"
            @click="appStore.openCommandPalette()"
          >
            Command Palette (Ctrl+K)
          </v-btn>
        </div>
      </div>
    </div>

    <!-- 3-Column Foundation Overview -->
    <v-row class="mb-6">
      <!-- Card 1: Active Business Entity Context -->
      <v-col cols="12" md="4">
        <v-card class="dashboard-widget pa-5 h-100" rounded="xl">
          <div class="d-flex align-center justify-space-between mb-4">
            <div class="d-flex align-center ga-2">
              <v-icon icon="mdi-office-building-cog" color="primary" size="22" />
              <span class="text-subtitle-2 font-weight-bold text-white">Konteks Bisnis Aktif</span>
            </div>
            <v-chip size="x-small" color="primary" variant="outlined">Multi-Company</v-chip>
          </div>

          <div class="pa-3 mb-4 rounded-lg bg-surface-subtle">
            <div class="text-caption text-medium-emphasis mb-1">Penyewa (Tenant):</div>
            <div class="text-body-2 font-weight-bold text-white mb-2">
              {{ tenantStore.currentTenant.name }}
            </div>

            <div class="text-caption text-medium-emphasis mb-1">Entitas Cabang / Perusahaan:</div>
            <div class="text-body-2 font-weight-semibold text-primary">
              {{ tenantStore.getActiveCompany().code }} — {{ tenantStore.getActiveCompany().name }}
            </div>
            <div class="text-caption text-medium-emphasis mt-1">
              Mata Uang Standar: {{ tenantStore.getActiveCompany().currency }} (Rupiah Indonesia)
            </div>
          </div>

          <div class="d-flex align-center justify-space-between text-caption text-medium-emphasis">
            <span>Tersedia: {{ tenantStore.companies.length }} Cabang/Entitas</span>
            <span class="text-primary cursor-pointer" @click="appStore.openCommandPalette()">
              Ganti Entitas ↵
            </span>
          </div>
        </v-card>
      </v-col>

      <!-- Card 2: System Health & Database Status -->
      <v-col cols="12" md="4">
        <v-card class="dashboard-widget pa-5 h-100" rounded="xl">
          <div class="d-flex align-center justify-space-between mb-4">
            <div class="d-flex align-center ga-2">
              <v-icon icon="mdi-heart-pulse" color="primary" size="22" />
              <span class="text-subtitle-2 font-weight-bold text-white">Status Konektivitas Core</span>
            </div>
            <v-btn
              icon="mdi-refresh"
              variant="text"
              size="x-small"
              :loading="isCheckingHealth"
              @click="checkSystemHealth"
            />
          </div>

          <div class="pa-3 mb-4 rounded-lg bg-surface-subtle">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption text-medium-emphasis">NestJS API Core:</span>
              <v-chip
                size="x-small"
                :color="healthData?.status === 'ok' || healthData?.status === 'degraded' ? 'success' : 'error'"
                variant="tonal"
                class="font-weight-bold"
              >
                {{ healthData ? 'ONLINE' : 'CONNECTING...' }}
              </v-chip>
            </div>

            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption text-medium-emphasis">PostgreSQL Database:</span>
              <v-chip
                size="x-small"
                :color="healthData?.database?.status === 'connected' ? 'success' : 'warning'"
                variant="tonal"
                class="font-weight-bold"
              >
                {{ healthData?.database?.status ? healthData.database.status.toUpperCase() : 'PENDING' }}
              </v-chip>
            </div>

            <div class="d-flex align-center justify-space-between">
              <span class="text-caption text-medium-emphasis">Latensi Query:</span>
              <span class="text-caption font-weight-medium text-white">
                {{ healthData?.database?.latencyMs ? `${healthData.database.latencyMs} ms` : '-' }}
              </span>
            </div>
          </div>

          <div class="d-flex align-center justify-space-between text-caption text-medium-emphasis">
            <span>Pembaruan: {{ lastChecked }}</span>
            <span class="text-primary cursor-pointer" @click="openHealthView">
              Detail Diagnostik →
            </span>
          </div>
        </v-card>
      </v-col>

      <!-- Card 3: Modular Monolith Manifests -->
      <v-col cols="12" md="4">
        <v-card class="dashboard-widget pa-5 h-100" rounded="xl">
          <div class="d-flex align-center justify-space-between mb-4">
            <div class="d-flex align-center ga-2">
              <v-icon icon="mdi-view-grid-plus-outline" color="primary" size="22" />
              <span class="text-subtitle-2 font-weight-bold text-white">Registry Modul Bisnis</span>
            </div>
            <v-chip size="x-small" color="secondary" variant="outlined">Manifest v1</v-chip>
          </div>

          <div class="pa-3 mb-4 rounded-lg bg-surface-subtle">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption text-medium-emphasis">Modul Terdaftar:</span>
              <span class="text-body-2 font-weight-bold text-white">
                {{ registryStore.manifests.length }} Modul
              </span>
            </div>

            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption text-medium-emphasis">Edisi:</span>
              <span class="text-caption font-weight-medium text-primary">
                Community & Enterprise Ready
              </span>
            </div>

            <div class="d-flex align-center justify-space-between">
              <span class="text-caption text-medium-emphasis">Prinsip Batasan:</span>
              <span class="text-caption text-medium-emphasis">Core Terisolasi</span>
            </div>
          </div>

          <div class="d-flex align-center justify-space-between text-caption text-medium-emphasis">
            <span>Navigasi Dinamis Otomatis</span>
            <span class="text-primary cursor-pointer" @click="openModulesView">
              Kelola Modul →
            </span>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Architecture & Core Rules Banner -->
    <v-card class="architecture-banner pa-6 rounded-xl" color="surface">
      <div class="d-flex align-center ga-3 mb-4">
        <v-icon icon="mdi-shield-check-outline" color="primary" size="26" />
        <div>
          <h2 class="text-subtitle-1 font-weight-bold mb-0 text-white">
            Fondasi Arsitektur & Kepatuhan Prinsip Antigravity
          </h2>
          <p class="text-caption text-medium-emphasis mb-0">
            Pedoman ketat yang memandu modularitas dan keandalan sistem Nusa ERP
          </p>
        </div>
      </div>

      <v-row>
        <v-col cols="12" sm="6" md="3">
          <div class="pa-3 rounded-lg rule-item">
            <div class="d-flex align-center ga-2 mb-1">
              <v-icon icon="mdi-cube-outline" size="18" color="primary" />
              <span class="text-caption font-weight-bold text-white">Modular Monolith</span>
            </div>
            <p class="text-caption text-medium-emphasis mb-0">
              Modul terpisah secara logis menggunakan manifest kontrak tanpa kompleksitas microservices.
            </p>
          </div>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <div class="pa-3 rounded-lg rule-item">
            <div class="d-flex align-center ga-2 mb-1">
              <v-icon icon="mdi-application-brackets-outline" size="18" color="secondary" />
              <span class="text-caption font-weight-bold text-white">No Permanent Sidebar</span>
            </div>
            <p class="text-caption text-medium-emphasis mb-0">
              Kombinasi Contextual Topbar, App Launcher, Workspace Desktop Tabs, dan Command Palette.
            </p>
          </div>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <div class="pa-3 rounded-lg rule-item">
            <div class="d-flex align-center ga-2 mb-1">
              <v-icon icon="mdi-account-group-outline" size="18" color="accent" />
              <span class="text-caption font-weight-bold text-white">Multi-Tenant & Multi-Company</span>
            </div>
            <p class="text-caption text-medium-emphasis mb-0">
              Isolasi data terjamin dari lapisan skema dan context interceptor untuk UMKM & Grup Bisnis.
            </p>
          </div>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <div class="pa-3 rounded-lg rule-item">
            <div class="d-flex align-center ga-2 mb-1">
              <v-icon icon="mdi-check-decagram-outline" size="18" color="success" />
              <span class="text-caption font-weight-bold text-white">KISS, DRY & YAGNI</span>
            </div>
            <p class="text-caption text-medium-emphasis mb-0">
              Menghindari abstraksi prematur dan menjaga keterbacaan serta performa maksimal.
            </p>
          </div>
        </v-col>
      </v-row>
    </v-card>
  </div>
</template>

<style scoped>
.workspace-container {
  max-width: 1440px;
  margin: 0 auto;
}

.hero-card {
  background: linear-gradient(135deg, rgba(13, 148, 136, 0.15) 0%, rgba(15, 23, 42, 0.8) 100%);
  border: 1px solid rgba(13, 148, 136, 0.3);
  box-shadow: 0 10px 30px -10px rgba(0, 0, 0, 0.5);
}

.dashboard-widget {
  background: #111827 !important;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.architecture-banner {
  background: #111827 !important;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.bg-surface-subtle {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.05);
}

.rule-item {
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(255, 255, 255, 0.05);
  height: 100%;
}
</style>
