<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';

const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();

const activeCompany = computed(() => authStore.activeCompany);
const userDisplayName = computed(() => authStore.user?.fullName || authStore.user?.email || 'Pengguna');
const userEmail = computed(() => authStore.user?.email || '');
const userRoleName = computed(() => {
  const roles = authStore.activeMembership?.roles;
  if (!roles || roles.length === 0) return 'Pengguna';
  return roles.map((r: { id: string; code: string; name: string }) => r.name).join(', ');
});

async function handleSwitchCompany(companyId: string) {
  if (companyId === authStore.activeCompanyId) return;
  await authStore.switchCompany(companyId);
}

async function handleLogout() {
  await authStore.logout();
  router.push('/login');
}
</script>

<template>
  <header class="global-topbar d-flex align-center justify-space-between px-4 px-md-6 pt-4 pt-md-5 pb-3">
    <!-- Left: App Launcher & Workspace Brand -->
    <div class="d-flex align-center ga-3">
      <!-- App Launcher Trigger (2x2 Grid Icon in Sage Rounded Box) -->
      <button
        type="button"
        class="launcher-trigger-box d-flex align-center justify-center cursor-pointer"
        aria-label="Buka App Launcher"
        title="App Launcher"
        @click="appStore.toggleAppLauncher()"
      >
        <v-icon icon="mdi-view-grid-outline" size="20" color="#FFFFFF" />
      </button>

      <!-- Workspace Title & Active Business Entity Subtitle -->
      <div class="d-flex flex-column">
        <router-link to="/" class="text-decoration-none" title="Ke Beranda ERP">
          <h1 class="topbar-title mb-0 cursor-pointer">ERP Workspace</h1>
        </router-link>
        <v-menu location="bottom start">
          <template #activator="{ props }">
            <button
              v-bind="props"
              type="button"
              class="company-selector-btn text-start d-flex align-center cursor-pointer"
              title="Ganti Entitas Bisnis"
            >
              <span class="company-name font-weight-medium">
                {{ activeCompany?.name || 'Pilih Entitas' }}
              </span>
              <v-icon icon="mdi-chevron-down" size="14" class="ml-1 text-muted" />
            </button>
          </template>

          <v-list density="compact" class="company-dropdown-menu pa-1" elevation="2" min-width="220">
            <v-list-subheader class="text-caption font-weight-bold text-muted px-3">
              ENTITAS BISNIS AKTIF
            </v-list-subheader>
            <v-list-item
              v-for="company in authStore.companies"
              :key="company.companyId"
              :active="authStore.activeCompanyId === company.companyId"
              rounded="md"
              class="mb-1 cursor-pointer"
              @click="handleSwitchCompany(company.companyId)"
            >
              <template #prepend>
                <v-icon icon="mdi-domain" size="16" class="mr-2 text-primary" />
              </template>
              <v-list-item-title class="text-caption font-weight-semibold">
                {{ company.companyName }}
              </v-list-item-title>
              <v-list-item-subtitle class="text-caption text-muted">
                Kode: {{ company.companyCode }} &bull; {{ company.currency }}
              </v-list-item-subtitle>
            </v-list-item>

            <v-divider v-if="authStore.hasPermission('companies.read')" class="my-1" />
            <v-list-item
              v-if="authStore.hasPermission('companies.read')"
              rounded="md"
              prepend-icon="mdi-domain-plus"
              class="cursor-pointer"
              @click="router.push('/admin/companies')"
            >
              <v-list-item-title class="text-caption text-primary font-weight-medium">
                Kelola Entitas Bisnis
              </v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </div>
    </div>

    <!-- Right: Global Actions (Search, Notification, Profile) -->
    <div class="d-flex align-center ga-3">
      <!-- Global Search / Command Palette Trigger -->
      <button
        type="button"
        class="icon-action-btn"
        aria-label="Cari atau Buka Command Palette (Ctrl+K)"
        title="Cari (Ctrl+K)"
        @click="appStore.openCommandPalette()"
      >
        <v-icon icon="mdi-magnify" size="22" />
      </button>

      <!-- Notification Bell -->
      <button
        type="button"
        class="icon-action-btn"
        aria-label="Pemberitahuan Sistem"
        title="Pemberitahuan"
      >
        <v-icon icon="mdi-bell-outline" size="22" />
      </button>

      <!-- User Profile -->
      <v-menu location="bottom end">
        <template #activator="{ props }">
          <button
            v-bind="props"
            type="button"
            class="user-profile-btn d-flex align-center ga-2 pa-1 cursor-pointer"
            aria-label="Menu Profil Pengguna"
            title="Profil Pengguna"
          >
            <div class="user-avatar-mini d-flex align-center justify-center font-weight-bold">
              {{ userDisplayName.charAt(0).toUpperCase() }}
            </div>
            <div class="d-none d-sm-flex flex-column text-start">
              <span class="user-name-label">{{ userDisplayName }}</span>
              <span class="user-role-label">{{ userRoleName }}</span>
            </div>
            <v-icon icon="mdi-chevron-down" size="14" class="text-muted d-none d-sm-block" />
          </button>
        </template>
        <v-list density="compact" class="profile-dropdown-menu pa-1" elevation="2" min-width="220">
          <v-list-item class="mb-1">
            <v-list-item-title class="text-caption font-weight-bold text-primary">
              {{ userDisplayName }}
            </v-list-item-title>
            <v-list-item-subtitle class="text-caption text-muted">
              {{ userEmail }}
            </v-list-item-subtitle>
            <v-list-item-subtitle class="text-caption font-weight-medium text-primary mt-1">
              Peran: {{ userRoleName }}
            </v-list-item-subtitle>
          </v-list-item>
          <v-divider class="my-1" />

          <!-- Switch Company within Profile Menu -->
          <v-list-subheader class="text-caption font-weight-bold text-muted px-3">
            GANTI PERUSAHAAN
          </v-list-subheader>
          <v-list-item
            v-for="company in authStore.companies"
            :key="'profile-' + company.companyId"
            :active="authStore.activeCompanyId === company.companyId"
            rounded="md"
            class="mb-1 cursor-pointer"
            @click="handleSwitchCompany(company.companyId)"
          >
            <template #prepend>
              <v-icon
                :icon="authStore.activeCompanyId === company.companyId ? 'mdi-check-circle' : 'mdi-domain'"
                size="16"
                class="mr-2"
                :color="authStore.activeCompanyId === company.companyId ? '#79A88B' : undefined"
              />
            </template>
            <v-list-item-title class="text-caption font-weight-semibold">
              {{ company.companyName }}
            </v-list-item-title>
            <v-list-item-subtitle class="text-caption text-muted">
              Kode: {{ company.companyCode }} &bull; {{ company.currency }}
            </v-list-item-subtitle>
          </v-list-item>

          <v-divider class="my-1" />

          <v-list-item
            v-if="authStore.hasPermission('users.read')"
            rounded="md"
            prepend-icon="mdi-account-group-outline"
            class="cursor-pointer"
            @click="router.push('/admin/users')"
          >
            <v-list-item-title class="text-caption">Manajemen Pengguna</v-list-item-title>
          </v-list-item>

          <v-list-item
            v-if="authStore.hasPermission('companies.read')"
            rounded="md"
            prepend-icon="mdi-domain"
            class="cursor-pointer"
            @click="router.push('/admin/companies')"
          >
            <v-list-item-title class="text-caption">Manajemen Entitas</v-list-item-title>
          </v-list-item>

          <v-divider class="my-1" />
          <v-list-item
            rounded="md"
            prepend-icon="mdi-logout"
            class="cursor-pointer text-error"
            @click="handleLogout()"
          >
            <v-list-item-title class="text-caption font-weight-medium text-error">
              Keluar
            </v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </div>
  </header>
  <div class="topbar-divider-inset mx-4 mx-md-6" />
</template>

<style scoped>
.global-topbar {
  min-height: 64px;
  background-color: var(--erp-surface);
}

.topbar-divider-inset {
  height: 1px;
  background-color: var(--erp-divider);
}

.user-profile-btn {
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--erp-radius-md);
  transition: all 0.15s ease;
}

.user-profile-btn:hover {
  background-color: var(--erp-hover);
  border-color: var(--erp-border);
}

.user-avatar-mini {
  width: 28px;
  height: 28px;
  background-color: #EAF3EB;
  color: var(--erp-primary);
  border-radius: 50%;
  font-size: 12px;
  border: 1px solid #D5E4D8;
}

.user-name-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
  line-height: 1.2;
}

.user-role-label {
  font-size: 10px;
  color: var(--erp-text-secondary);
  line-height: 1.1;
}

.launcher-trigger-box {
  width: 36px;
  height: 36px;
  background-color: var(--erp-primary);
  border: none;
  border-radius: var(--erp-radius-md);
  transition: background-color 0.15s ease;
}

.launcher-trigger-box:hover {
  background-color: var(--erp-primary-hover);
}

.launcher-trigger-box:focus-visible,
.company-selector-btn:focus-visible,
.icon-action-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.topbar-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
  letter-spacing: -0.01em;
  line-height: 1.2;
}

.company-selector-btn {
  background: transparent;
  border: none;
  padding: 0;
  color: var(--erp-text-secondary);
  font-size: 12px;
  cursor: pointer;
  line-height: 1.2;
  margin-top: 2px;
}

.company-selector-btn:hover .company-name {
  color: var(--erp-text-primary);
  text-decoration: underline;
}

.company-dropdown-menu,
.profile-dropdown-menu,
.notification-card {
  background-color: var(--erp-surface) !important;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-md);
}

.icon-action-btn {
  width: 36px;
  height: 36px;
  background: transparent;
  border: none;
  border-radius: var(--erp-radius-md);
  color: var(--erp-text-primary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.icon-action-btn:hover {
  background-color: var(--erp-hover);
  color: var(--erp-primary-active);
}

.notification-indicator {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 7px;
  height: 7px;
  background-color: var(--erp-primary);
  border-radius: 50%;
  border: 1px solid var(--erp-surface);
}

.bg-hover {
  background-color: var(--erp-hover);
}
</style>
