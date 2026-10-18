<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAppStore } from '@/stores/app';
import { useTenantStore } from '@/stores/tenant';

const appStore = useAppStore();
const tenantStore = useTenantStore();

const healthStatus = ref<'checking' | 'connected' | 'degraded'>('checking');
const dbLatency = ref<number | null>(null);

async function checkHealth() {
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'ok') {
        healthStatus.value = 'connected';
        dbLatency.value = data.database?.latencyMs ?? null;
      } else {
        healthStatus.value = 'degraded';
      }
    } else {
      healthStatus.value = 'degraded';
    }
  } catch {
    healthStatus.value = 'degraded';
  }
}

onMounted(() => {
  checkHealth();
  setInterval(checkHealth, 30000);
});
</script>

<template>
  <header class="contextual-topbar d-flex align-center px-4 ga-3">
    <!-- App Launcher Trigger -->
    <v-tooltip text="App Launcher (Semua Modul)" location="bottom">
      <template #activator="{ props }">
        <v-btn
          v-bind="props"
          icon="mdi-apps"
          variant="tonal"
          color="primary"
          size="small"
          class="app-launcher-btn"
          @click="appStore.toggleAppLauncher()"
        />
      </template>
    </v-tooltip>

    <!-- Brand Identity -->
    <div class="d-flex align-center ga-2 cursor-pointer brand-block">
      <div class="logo-box d-flex align-center justify-center">
        <v-icon icon="mdi-layers-triple-outline" color="primary" size="20" />
      </div>
      <div class="d-flex flex-column">
        <span class="text-subtitle-2 font-weight-bold brand-text">Nusa ERP</span>
        <span class="text-caption text-medium-emphasis lh-1 edition-badge">Community</span>
      </div>
    </div>

    <v-divider vertical class="mx-1" />

    <!-- Contextual Company Switcher -->
    <v-menu location="bottom start">
      <template #activator="{ props }">
        <v-btn
          v-bind="props"
          variant="outlined"
          size="small"
          color="surface-variant"
          class="company-switcher-btn text-none px-3"
        >
          <v-icon icon="mdi-office-building-outline" size="16" class="mr-2 text-primary" />
          <span class="font-weight-medium text-truncate company-label">
            {{ tenantStore.getActiveCompany().code }} — {{ tenantStore.getActiveCompany().name }}
          </span>
          <v-icon icon="mdi-chevron-down" size="16" class="ml-1" />
        </v-btn>
      </template>

      <v-list density="compact" bg-color="surface" class="company-menu-list">
        <v-list-subheader class="text-caption font-weight-bold">
          PILIH ENTITAS BISNIS
        </v-list-subheader>
        <v-list-item
          v-for="company in tenantStore.companies"
          :key="company.id"
          :value="company.id"
          :active="tenantStore.activeCompanyId === company.id"
          active-color="primary"
          @click="tenantStore.switchCompany(company.id)"
        >
          <template #prepend>
            <v-icon
              :icon="company.isDefault ? 'mdi-domain' : 'mdi-storefront-outline'"
              size="18"
              class="mr-2"
            />
          </template>
          <v-list-item-title class="text-body-2 font-weight-medium">
            {{ company.name }}
          </v-list-item-title>
          <v-list-item-subtitle class="text-caption">
            Kode: {{ company.code }} | Mata Uang: {{ company.currency }}
          </v-list-item-subtitle>
        </v-list-item>
      </v-list>
    </v-menu>

    <!-- Global Command Palette Search Trigger -->
    <div class="flex-grow-1 d-flex justify-center px-4">
      <button
        type="button"
        class="command-palette-trigger d-flex align-center justify-space-between px-3 py-1"
        @click="appStore.openCommandPalette()"
      >
        <span class="d-flex align-center ga-2 text-medium-emphasis text-caption">
          <v-icon icon="mdi-magnify" size="16" />
          <span>Cari modul, menu navigasi, aksi cepat...</span>
        </span>
        <kbd class="shortcut-kbd">Ctrl K</kbd>
      </button>
    </div>

    <!-- System Status & Health Chip -->
    <v-chip
      size="small"
      variant="tonal"
      :color="healthStatus === 'connected' ? 'success' : 'warning'"
      class="health-chip font-weight-medium"
      @click="checkHealth"
    >
      <v-icon
        start
        :icon="healthStatus === 'connected' ? 'mdi-check-circle' : 'mdi-alert-circle-outline'"
        size="14"
      />
      {{ healthStatus === 'connected' ? `API Siap ${dbLatency ? `(${dbLatency}ms)` : ''}` : 'API Terhubung (Offline DB)' }}
    </v-chip>

    <!-- User Profile Dropdown -->
    <div class="d-flex align-center ga-2">
      <v-avatar color="primary" size="30" class="cursor-pointer text-caption font-weight-bold">
        AD
      </v-avatar>
    </div>
  </header>
</template>

<style scoped>
.contextual-topbar {
  height: 52px;
  background: #0B0F19;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  position: relative;
  z-index: 20;
}

.brand-text {
  letter-spacing: -0.02em;
  color: #F8FAFC;
}

.edition-badge {
  font-size: 0.65rem;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #0D9488;
}

.logo-box {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(13, 148, 136, 0.12);
  border: 1px solid rgba(13, 148, 136, 0.3);
}

.company-switcher-btn {
  max-width: 280px;
  border-color: rgba(255, 255, 255, 0.12) !important;
}

.company-label {
  max-width: 210px;
}

.command-palette-trigger {
  width: 100%;
  max-width: 480px;
  height: 32px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  color: #94A3B8;
  cursor: pointer;
  transition: all 0.2s ease;
}

.command-palette-trigger:hover {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(13, 148, 136, 0.5);
  color: #F8FAFC;
}

.shortcut-kbd {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 0.7rem;
  font-family: inherit;
  color: #94A3B8;
}

.lh-1 {
  line-height: 1;
}
</style>
