<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import ContextualNav from '@/components/shell/ContextualNav.vue';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { collaborationApi } from '@/features/collaboration/api';
import type { ActivitySummaryDto } from '@nusa-erp/core-manifest';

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
const userDisplayName = computed(() => authStore.user?.fullName || authStore.user?.email || 'User');
const userRoleName = computed(() => {
  const roles = authStore.activeMembership?.roles;
  if (!roles || roles.length === 0) return 'User';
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
    { path: '/admin/users', label: 'Users', icon: 'mdi-account-group-outline', permission: 'users.read' },
    { path: '/admin/companies', label: 'Companies', icon: 'mdi-domain', permission: 'companies.read' },
    { path: '/admin/apps', label: 'Apps Catalog', icon: 'mdi-apps', permission: 'modules.read' },
    { path: '/admin/license', label: 'License', icon: 'mdi-license', permission: 'licensing.read' },
  ].filter((l) => authStore.hasPermission(l.permission)),
);

function openModuleHome() {
  const mod = registry.activeModule;
  const first = registry.contextualNavigation[0];
  const path = mod.id === 'workspace' ? '/' : first?.path ?? mod.defaultPath;
  if (first && mod.id !== 'workspace') {
    workspace.openTab({ moduleId: mod.id, viewId: first.id.replace(`${mod.id}-`, ''), title: first.label, icon: first.icon, path }, { root: true });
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

const activitySummary = ref<ActivitySummaryDto | null>(null);

async function fetchActivitySummary() {
  if (!authStore.isAuthenticated) return;
  try {
    activitySummary.value = await collaborationApi.getActivitySummary(true);
  } catch {
    // Non-critical, ignore
  }
}

let activityTimer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  fetchActivitySummary();
  activityTimer = setInterval(fetchActivitySummary, 60000);
});
onUnmounted(() => {
  if (activityTimer) clearInterval(activityTimer);
});

watch(() => authStore.activeCompanyId, () => {
  fetchActivitySummary();
});

const totalPendingActivities = computed(() => {
  if (!activitySummary.value) return 0;
  return activitySummary.value.overdue + activitySummary.value.today;
});

function openActivitiesPage() {
  workspace.openTab(
    { moduleId: 'workspace', viewId: 'my-activities', title: 'My Activities', icon: 'mdi-clock-check-outline', path: '/activities/my' },
    { root: true },
  );
  router.push('/activities/my');
}
</script>

<template>
  <header class="topbar">
    <button type="button" class="brand" aria-label="Nusa ERP: open the App Launcher" title="App Launcher" @click="appStore.toggleAppLauncher()">
      <v-icon icon="mdi-view-grid-outline" size="18" color="#FFFFFF" />
    </button>

    <button type="button" class="module-name" :title="`Open ${registry.activeModule.name}`" @click="openModuleHome">
      {{ registry.activeModule.id === 'workspace' ? 'Nusa ERP' : registry.activeModule.name }}
    </button>

    <span class="separator" aria-hidden="true" />
    <ContextualNav />

    <div class="actions">
      <v-menu location="bottom end">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="action company" :aria-label="`Active company: ${activeCompany?.name ?? 'none selected'}. Switch company`">
            <v-icon icon="mdi-domain" size="17" />
            <span class="company-code">{{ activeCompany?.code ?? '—' }}</span>
            <span class="company-name">{{ activeCompany?.name ?? 'Select company' }}</span>
            <v-icon icon="mdi-chevron-down" size="16" />
          </button>
        </template>
        <v-list density="compact" class="py-1" min-width="260">
          <v-list-subheader>Companies</v-list-subheader>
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
              <v-list-item-title>Manage companies</v-list-item-title>
            </v-list-item>
          </template>
        </v-list>
      </v-menu>

      <!-- Activities Quick Indicator & Menu -->
      <v-menu location="bottom end" :close-on-content-click="false">
        <template #activator="{ props }">
          <button
            v-bind="props"
            type="button"
            class="action activities-btn"
            :title="`${totalPendingActivities} pending activities`"
            aria-label="Activities"
          >
            <v-badge
              v-if="totalPendingActivities > 0"
              :content="totalPendingActivities > 99 ? '99+' : String(totalPendingActivities)"
              :color="activitySummary?.overdue ? 'error' : 'warning'"
              offset-x="-2"
              offset-y="-2"
            >
              <v-icon icon="mdi-clock-check-outline" size="18" />
            </v-badge>
            <v-icon v-else icon="mdi-clock-check-outline" size="18" />
          </button>
        </template>
        <v-card min-width="260" max-width="300" class="activity-popup-card">
          <div class="d-flex align-center justify-space-between px-3 py-2 border-b">
            <span class="text-caption font-weight-bold text-uppercase" style="letter-spacing: 0.5px;">Activities</span>
            <v-btn
              variant="text"
              density="compact"
              size="small"
              color="primary"
              class="text-caption font-weight-medium px-1 text-none"
              @click="openActivitiesPage"
            >
              View all
            </v-btn>
          </div>
          <div class="px-3 py-2">
            <div class="d-flex align-center justify-space-between mb-2">
              <div class="d-flex align-center ga-1 text-caption text-error font-weight-medium">
                <v-icon icon="mdi-alert-circle-outline" size="14" color="error" />
                <span>Overdue</span>
              </div>
              <v-chip size="x-small" color="error" variant="flat">{{ activitySummary?.overdue ?? 0 }}</v-chip>
            </div>
            <div class="d-flex align-center justify-space-between mb-2">
              <div class="d-flex align-center ga-1 text-caption text-warning font-weight-medium">
                <v-icon icon="mdi-clock-alert-outline" size="14" color="warning" />
                <span>Today</span>
              </div>
              <v-chip size="x-small" color="warning" variant="flat">{{ activitySummary?.today ?? 0 }}</v-chip>
            </div>
            <div class="d-flex align-center justify-space-between">
              <div class="d-flex align-center ga-1 text-caption text-success font-weight-medium">
                <v-icon icon="mdi-calendar-clock" size="14" color="success" />
                <span>Future</span>
              </div>
              <v-chip size="x-small" color="success" variant="flat">{{ activitySummary?.future ?? 0 }}</v-chip>
            </div>
          </div>
          <v-divider />
          <div class="pa-2">
            <v-btn
              block
              variant="tonal"
              color="primary"
              size="small"
              class="text-none"
              prepend-icon="mdi-format-list-checks"
              @click="openActivitiesPage"
            >
              Open Activity Dashboard
            </v-btn>
          </div>
        </v-card>
      </v-menu>

      <button type="button" class="action search" aria-label="Search and commands (Ctrl+K)" @click="appStore.openCommandPalette()">
        <v-icon icon="mdi-magnify" size="18" />
        <span class="search-label">Search</span>
        <kbd class="kbd">Ctrl K</kbd>
      </button>

      <v-menu location="bottom end">
        <template #activator="{ props }">
          <button v-bind="props" type="button" class="action account" :aria-label="`Account: ${userDisplayName}`">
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
            <v-list-item-title>Log out</v-list-item-title>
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

.activities-btn {
  padding: 0 6px;
  position: relative;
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
