<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import ContextualNav from '@/components/shell/ContextualNav.vue';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * Contextual topbar: one row with the launcher (brand mark), the active module and its menu, then the company,
 * search/command palette and account. There is no notification centre yet, so no bell is shown.
 */
const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();

const activeCompany = computed(() => authStore.activeCompany);
const userDisplayName = computed(() => authStore.user?.fullName || authStore.user?.email || 'Pengguna');
const userRoleName = computed(() => {
  const roles = authStore.activeMembership?.roles;
  if (!roles || roles.length === 0) return 'Pengguna';
  return roles.map((r: { id: string; code: string; name: string }) => r.name).join(', ');
});
const initials = computed(() =>
  userDisplayName.value
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'U',
);

const adminLinks = computed(() =>
  [
    { path: '/admin/users', label: 'Pengguna', icon: 'mdi-account-group-outline', permission: 'users.read' },
    { path: '/admin/companies', label: 'Entitas Bisnis', icon: 'mdi-domain', permission: 'companies.read' },
    { path: '/admin/apps', label: 'Apps Catalog', icon: 'mdi-apps', permission: 'modules.read' },
    { path: '/admin/license', label: 'Lisensi', icon: 'mdi-license', permission: 'licensing.read' },
  ].filter((l) => authStore.hasPermission(l.permission)),
);

function openModuleHome() {
  const mod = registry.activeModule;
  const first = registry.contextualNavigation[0];
  const path = mod.id === 'workspace' ? '/' : first?.path ?? mod.defaultPath;
  if (first && mod.id !== 'workspace') {
    workspace.openTab({ moduleId: mod.id, viewId: first.id.replace(`${mod.id}-`, ''), title: first.label, icon: first.icon, path });
  }
  router.push(path);
}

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
  <header class="topbar">
    <button type="button" class="brand" aria-label="Nusa ERP: buka App Launcher" title="App Launcher" @click="appStore.toggleAppLauncher()">
      <v-icon icon="mdi-view-grid-outline" size="18" color="#FFFFFF" />
    </button>

    <button type="button" class="module-name" :title="`Buka ${registry.activeModule.name}`" @click="openModuleHome">
      {{ registry.activeModule.id === 'workspace' ? 'Nusa ERP' : registry.activeModule.name }}
    </button>

    <span class="separator" aria-hidden="true" />
    <ContextualNav />

    <div class="actions">
      <v-menu location="bottom end">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="action company" :aria-label="`Entitas bisnis aktif: ${activeCompany?.name ?? 'belum dipilih'}. Ganti entitas`">
            <v-icon icon="mdi-domain" size="17" />
            <span class="company-code">{{ activeCompany?.code ?? '—' }}</span>
            <span class="company-name">{{ activeCompany?.name ?? 'Pilih entitas' }}</span>
            <v-icon icon="mdi-chevron-down" size="16" />
          </button>
        </template>
        <v-list density="compact" class="py-1" min-width="260">
          <v-list-subheader>Entitas bisnis</v-list-subheader>
          <v-list-item
            v-for="company in authStore.companies"
            :key="company.companyId"
            :active="authStore.activeCompanyId === company.companyId"
            color="primary"
            @click="handleSwitchCompany(company.companyId)"
          >
            <v-list-item-title>{{ company.companyName }}</v-list-item-title>
            <v-list-item-subtitle>{{ company.companyCode }}, {{ company.currency }}</v-list-item-subtitle>
          </v-list-item>
          <template v-if="authStore.hasPermission('companies.read')">
            <v-divider class="my-1" />
            <v-list-item prepend-icon="mdi-cog-outline" @click="router.push('/admin/companies')">
              <v-list-item-title>Kelola entitas bisnis</v-list-item-title>
            </v-list-item>
          </template>
        </v-list>
      </v-menu>

      <button type="button" class="action search" aria-label="Cari dan perintah (Ctrl+K)" @click="appStore.openCommandPalette()">
        <v-icon icon="mdi-magnify" size="18" />
        <span class="search-label">Cari</span>
        <kbd class="kbd">Ctrl K</kbd>
      </button>

      <v-menu location="bottom end">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="action account" :aria-label="`Akun: ${userDisplayName}`">
            <span class="avatar" aria-hidden="true">{{ initials }}</span>
            <span class="account-name">{{ userDisplayName }}</span>
            <v-icon icon="mdi-chevron-down" size="16" />
          </button>
        </template>
        <v-list density="compact" class="py-1" min-width="260">
          <v-list-item :title="userDisplayName" :subtitle="`${authStore.user?.email ?? ''}, ${userRoleName}`" />
          <template v-if="adminLinks.length">
            <v-divider class="my-1" />
            <v-list-item v-for="l in adminLinks" :key="l.path" :prepend-icon="l.icon" @click="router.push(l.path)">
              <v-list-item-title>{{ l.label }}</v-list-item-title>
            </v-list-item>
          </template>
          <v-divider class="my-1" />
          <v-list-item prepend-icon="mdi-logout" base-color="error" @click="handleLogout">
            <v-list-item-title>Keluar</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--erp-topbar-h);
  padding: 0 12px 0 10px;
  background-color: var(--erp-surface);
  border-bottom: 1px solid var(--erp-border);
  flex-shrink: 0;
}

.brand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-action);
  cursor: pointer;
  flex-shrink: 0;
}

.brand:hover {
  background-color: var(--erp-action-hover);
}

.module-name {
  border: none;
  background: transparent;
  padding: 0 4px;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--erp-text-primary);
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
}

.separator {
  width: 1px;
  height: 20px;
  background-color: var(--erp-border);
  flex-shrink: 0;
}

.actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--erp-radius-md);
  background: transparent;
  color: var(--erp-text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.action:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.company-code {
  font-weight: 700;
  color: var(--erp-text-primary);
}

.company-name {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.search {
  border-color: var(--erp-border);
  min-width: 132px;
}

.search-label {
  flex: 1;
  text-align: left;
}

.kbd {
  font-family: inherit;
  font-size: 11px;
  padding: 1px 5px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  color: var(--erp-text-muted);
  background-color: var(--erp-background);
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-size: 11px;
  font-weight: 700;
}

.account-name {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--erp-text-primary);
}

@media (max-width: 1279px) {
  .account-name,
  .company-name {
    display: none;
  }
}

@media (max-width: 959px) {
  .search {
    min-width: 0;
  }
  .search-label,
  .kbd {
    display: none;
  }
}

@media (max-width: 599px) {
  .topbar {
    gap: 4px;
    padding: 0 6px;
  }
  .separator,
  .company-code {
    display: none;
  }
  .module-name {
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.brand:focus-visible,
.module-name:focus-visible,
.action:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
</style>
