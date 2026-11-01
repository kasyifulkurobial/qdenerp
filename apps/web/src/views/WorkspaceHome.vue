<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { useModuleRegistryStore, type LegacyModuleMetadata } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { LICENSE_NOTICE } from '@/features/licensing/licensing.meta';
import { useMenuSearch, type MenuEntry } from '@/composables/useMenuSearch';

/**
 * Workspace home: where work starts. Only real state is shown — installed modules and their menus, create actions the
 * user is allowed to use, and live system status.
 * Features full Odoo Enterprise-style route omni-search with breadcrumb navigation and instant app opening.
 */
const router = useRouter();
const appStore = useAppStore();
const auth = useAuthStore();
const license = useLicenseStore();
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();
const menus = useMenuSearch();

const searchQuery = ref('');
const isSearchOpen = ref(false);
const searchSelectedIndex = ref(0);
const searchInputRef = ref<HTMLInputElement | null>(null);
const searchWrapperRef = ref<HTMLElement | null>(null);

const searchResults = computed(() => {
  return menus.search(searchQuery.value, 9);
});

watch(searchQuery, () => {
  searchSelectedIndex.value = 0;
  isSearchOpen.value = true;
});

function handleSelectSearchResult(entry: MenuEntry) {
  isSearchOpen.value = false;
  searchQuery.value = '';
  menus.open(entry);
}

function handleSearchKeydown(e: KeyboardEvent) {
  const n = searchResults.value.length;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (n > 0) {
      searchSelectedIndex.value = (searchSelectedIndex.value + 1) % n;
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (n > 0) {
      searchSelectedIndex.value = (searchSelectedIndex.value - 1 + n) % n;
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const item = searchResults.value[searchSelectedIndex.value];
    if (item) {
      handleSelectSearchResult(item);
    }
  } else if (e.key === 'Escape') {
    isSearchOpen.value = false;
  }
}

function handleClickOutside(e: MouseEvent) {
  if (searchWrapperRef.value && !searchWrapperRef.value.contains(e.target as Node)) {
    isSearchOpen.value = false;
  }
}

function handleGlobalKeydown(e: KeyboardEvent) {
  const activeEl = document.activeElement;
  const isInput = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement || activeEl?.getAttribute('contenteditable');

  if (e.key === '/' && !isInput) {
    e.preventDefault();
    searchInputRef.value?.focus();
    isSearchOpen.value = true;
    return;
  }

  // Type-ahead to search if not already inside an input element
  if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
    searchInputRef.value?.focus();
    isSearchOpen.value = true;
  }
}

const licenseNotice = computed(() => (auth.hasPermission('licensing.read') ? LICENSE_NOTICE[license.state] : undefined));
const firstName = computed(() => (auth.user?.fullName ?? '').split(/[\s(]/)[0] || 'there');
const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

/** Installed modules the user can open (Enterprise modules only with an entitlement). */
const apps = computed(() =>
  registry.modules.filter(
    (m) => m.id !== 'workspace' && m.isInstalled && m.navigation.length > 0 && (m.edition !== 'enterprise' || license.hasModule(m.id)),
  ),
);

/** Create actions, shown only when the target module is installed and the route's permission is held. */
const CREATE: Array<{ path: string; label: string; icon: string }> = [
  { path: '/sales/quotations/new', label: 'Quotation', icon: 'mdi-file-document-edit-outline' },
  { path: '/purchase/orders/new', label: 'Purchase order', icon: 'mdi-cart-arrow-down' },
  { path: '/invoicing/invoices/new', label: 'Invoice', icon: 'mdi-receipt-text-outline' },
  { path: '/inventory/operations/new', label: 'Stock operation', icon: 'mdi-swap-horizontal' },
  { path: '/contacts/new', label: 'Contact', icon: 'mdi-account-plus-outline' },
  { path: '/products/new', label: 'Product', icon: 'mdi-package-variant-plus' },
  { path: '/crm/opportunities/new', label: 'Opportunity', icon: 'mdi-handshake-outline' },
  { path: '/accounting/entries/new', label: 'Journal entry', icon: 'mdi-book-plus-outline' },
  { path: '/projects/new', label: 'Project', icon: 'mdi-briefcase-plus-outline' },
];
const createActions = computed(() =>
  CREATE.filter((a) => {
    const meta = router.resolve(a.path).meta as { moduleId?: string; permission?: string };
    return (!meta.moduleId || registry.isModuleInstalled(meta.moduleId)) && (!meta.permission || auth.hasPermission(meta.permission));
  }),
);

const health = ref<{ state: 'checking' | 'online' | 'offline'; latency: number | null }>({ state: 'checking', latency: null });
async function checkHealth() {
  health.value = { state: 'checking', latency: null };
  const started = performance.now();
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    const body = res.ok ? await res.json().catch(() => null) : null;
    health.value = { state: res.ok ? 'online' : 'offline', latency: body?.database?.latencyMs ?? Math.round(performance.now() - started) };
  } catch {
    health.value = { state: 'offline', latency: null };
  }
}

function openPath(moduleId: string, viewId: string, title: string, icon: string, path: string) {
  if (moduleId !== 'workspace') registry.setActiveModule(moduleId);
  workspace.openTab({ moduleId, viewId, title, icon, path }, { root: true });
  router.push(path);
}

function openApp(mod: LegacyModuleMetadata, index = 0) {
  const nav = mod.navigation[index]!;
  openPath(mod.id, nav.id.replace(`${mod.id}-`, ''), nav.label, nav.icon || mod.icon, nav.path);
}

onMounted(() => {
  checkHealth();
  registry.fetchCatalog();
  registry.fetchNavigation();
  if (auth.hasPermission('licensing.read')) license.load(true);
  window.addEventListener('click', handleClickOutside);
  window.addEventListener('keydown', handleGlobalKeydown);
});

onUnmounted(() => {
  window.removeEventListener('click', handleClickOutside);
  window.removeEventListener('keydown', handleGlobalKeydown);
});
</script>

<template>
  <div class="home">
    <!-- Top Bar with Search (Odoo Enterprise Parity) -->
    <header class="home-head">
      <div>
        <h1 class="home-title">Hello, {{ firstName }}</h1>
        <p class="home-sub">{{ auth.activeCompany?.name ?? 'No active company' }}, {{ today }}</p>
      </div>

      <!-- Odoo-Style Route Omni-Search Bar (Gambar 1 Parity) -->
      <div ref="searchWrapperRef" class="home-search-container">
        <div class="home-search-box" :class="{ 'has-focus': isSearchOpen }">
          <span class="search-prefix">/</span>
          <input
            ref="searchInputRef"
            v-model="searchQuery"
            type="text"
            placeholder="Search apps, menus, operations... (press /)"
            class="home-search-input"
            autocomplete="off"
            spellcheck="false"
            @focus="isSearchOpen = true"
            @keydown="handleSearchKeydown"
          />
          <v-icon icon="mdi-magnify" size="20" class="search-icon" />
        </div>

        <!-- Live Dropdown Results -->
        <div
          v-if="isSearchOpen && (searchQuery.trim().length > 0 || searchResults.length > 0)"
          class="home-search-dropdown"
          role="listbox"
        >
          <div v-if="searchResults.length === 0" class="empty-results">
            No menus matching "{{ searchQuery }}"
          </div>
          <div
            v-for="(res, idx) in searchResults"
            :key="res.key"
            class="search-result-row"
            :class="{ 'is-selected': idx === searchSelectedIndex }"
            role="option"
            :aria-selected="idx === searchSelectedIndex"
            @mouseenter="searchSelectedIndex = idx"
            @click="handleSelectSearchResult(res)"
          >
            <div class="result-main">
              <span class="result-breadcrumb">{{ res.breadcrumb }}</span>
            </div>
            <div v-if="res.isHome" class="result-badge">
              <span>App Home</span>
            </div>
            <div v-else-if="idx === searchSelectedIndex" class="result-enter">
              <kbd>↵</kbd>
            </div>
          </div>

          <!-- Odoo tip footer -->
          <div class="search-dropdown-footer">
            <span class="tip-text">TIP — open me anywhere with <kbd>CONTROL + K</kbd></span>
          </div>
        </div>
      </div>
    </header>

    <v-alert v-if="licenseNotice" :type="licenseNotice.type" variant="tonal" density="compact" class="mb-4">
      {{ licenseNotice.text }}
      <router-link to="/admin/license" class="link ml-1">Open license settings</router-link>
    </v-alert>

    <div class="home-grid">
      <section class="apps" aria-labelledby="apps-title">
        <div class="section-head">
          <h2 id="apps-title" class="section-title">Installed apps</h2>
          <button type="button" class="link small" @click="appStore.openAppLauncher()">All apps</button>
        </div>
        <p v-if="!apps.length" class="muted">No business apps are installed yet. Install apps from the Apps Catalog.</p>
        <ul class="app-list">
          <li v-for="mod in apps" :key="mod.id" class="app-row">
            <button type="button" class="app-main" @click="openApp(mod)">
              <span class="app-icon"><v-icon :icon="mod.icon" size="20" /></span>
              <span class="app-name">{{ mod.name }}</span>
            </button>
            <nav class="app-links" :aria-label="`${mod.name} menu`">
              <button v-for="(nav, i) in mod.navigation.slice(1, 5)" :key="nav.id" type="button" class="app-link" @click="openApp(mod, i + 1)">
                {{ nav.label }}
              </button>
            </nav>
          </li>
        </ul>
      </section>

      <aside class="side">
        <section v-if="createActions.length" aria-labelledby="create-title">
          <h2 id="create-title" class="section-title">Create new</h2>
          <div class="create-list">
            <button
              v-for="a in createActions"
              :key="a.path"
              type="button"
              class="create-btn"
              @click="openPath(String(router.resolve(a.path).meta.moduleId ?? 'workspace'), `new-${a.path}`, `New ${a.label.toLowerCase()}`, 'mdi-plus-box-outline', a.path)"
            >
              <v-icon :icon="a.icon" size="17" />
              {{ a.label }}
            </button>
          </div>
        </section>

        <section aria-labelledby="status-title">
          <h2 id="status-title" class="section-title">System status</h2>
          <dl class="status">
            <div>
              <dt>Server</dt>
              <dd>
                <span class="dot" :class="health.state" aria-hidden="true" />
                {{ health.state === 'online' ? 'Connected' : health.state === 'offline' ? 'Not connected' : 'Checking…' }}
                <span v-if="health.latency !== null" class="muted">({{ health.latency }} ms)</span>
              </dd>
            </div>
            <div>
              <dt>Edition</dt>
              <dd>{{ license.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }}</dd>
            </div>
            <div>
              <dt>Active company</dt>
              <dd>{{ auth.activeCompany ? `${auth.activeCompany.code}, ${auth.activeCompany.currency}` : '—' }}</dd>
            </div>
            <div>
              <dt>Installed apps</dt>
              <dd>{{ apps.length }}</dd>
            </div>
          </dl>
          <div class="status-links">
            <router-link to="/system/health" class="link small">Diagnostics</router-link>
            <router-link v-if="auth.hasPermission('modules.read')" to="/admin/apps" class="link small">Apps Catalog</router-link>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.home {
  width: 100%;
  padding: 24px var(--erp-page-pad);
}

.home-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px 24px;
  margin-bottom: 24px;
}

.home-search-container {
  position: relative;
  flex: 1 1 420px;
  max-width: 540px;
}

.home-search-box {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 42px;
  padding: 0 14px;
  background-color: var(--erp-surface);
  border: 1.5px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-sm);
  transition: all 0.15s ease;
}

.home-search-box:hover {
  border-color: var(--erp-border-strong);
}

.home-search-box.has-focus {
  border-color: var(--erp-link);
  box-shadow: 0 0 0 3px var(--erp-focus-ring);
  background-color: var(--erp-surface);
}

.search-prefix {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-muted);
  user-select: none;
}

.home-search-input {
  flex: 1;
  min-width: 0;
  border: none !important;
  background: transparent !important;
  outline: none !important;
  box-shadow: none !important;
  font-size: 14px;
  color: var(--erp-text-primary);
}

.home-search-input::placeholder {
  color: var(--erp-text-muted);
}

.search-icon {
  color: var(--erp-text-muted);
  flex-shrink: 0;
}

.home-search-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 100;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-lg);
  overflow: hidden;
  max-height: 420px;
  display: flex;
  flex-direction: column;
}

.empty-results {
  padding: 20px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--erp-text-muted);
}

.search-result-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--erp-divider);
  cursor: pointer;
  transition: background-color 0.1s ease;
}

.search-result-row:hover,
.search-result-row.is-selected {
  background-color: var(--erp-hover);
}

.result-main {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.result-breadcrumb {
  font-size: 13.5px;
  color: var(--erp-text-primary);
  letter-spacing: -0.005em;
}

.search-result-row.is-selected .result-breadcrumb {
  color: var(--erp-link);
  font-weight: 600;
}

.result-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
  flex-shrink: 0;
}

.result-enter kbd {
  font-family: inherit;
  font-size: 11px;
  padding: 2px 6px;
  border: 1px solid var(--erp-border);
  border-radius: 4px;
  background-color: var(--erp-surface);
  color: var(--erp-text-secondary);
}

.search-dropdown-footer {
  padding: 8px 14px;
  background-color: var(--erp-background);
  border-top: 1px solid var(--erp-divider);
  text-align: center;
}

.tip-text {
  font-size: 11.5px;
  color: var(--erp-text-muted);
}

.tip-text kbd {
  font-family: inherit;
  font-size: 11px;
  padding: 1px 5px;
  border: 1px solid var(--erp-border);
  border-radius: 4px;
  background-color: var(--erp-surface);
  color: var(--erp-text-secondary);
}

.home-title {
  margin: 0;
  font-size: var(--erp-fs-title);
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--erp-text-primary);
}

.home-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.home-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 32px;
  align-items: start;
}

@media (max-width: 1023px) {
  .home-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.section-title {
  margin: 0 0 8px;
  font-size: var(--erp-fs-section);
  font-weight: 600;
  color: var(--erp-text-primary);
}

.app-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--erp-border);
}

.app-row {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  align-items: center;
  gap: 4px 16px;
  min-height: 48px;
  border-bottom: 1px solid var(--erp-divider);
}

@media (max-width: 719px) {
  .app-row {
    grid-template-columns: minmax(0, 1fr);
    padding: 6px 0;
  }
}

.app-main {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 4px;
  border: none;
  border-radius: var(--erp-radius-md);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.app-main:hover .app-name {
  color: var(--erp-link);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.app-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}

.app-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.app-links {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 4px;
}

.app-link {
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: var(--erp-radius-md);
  background: transparent;
  color: var(--erp-text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.app-link:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.side {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.create-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.create-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.create-btn .v-icon {
  color: var(--erp-link);
}

.create-btn:hover {
  border-color: var(--erp-border-strong);
  background-color: var(--erp-hover);
}

.status {
  margin: 0;
  border-top: 1px solid var(--erp-border);
}

.status > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--erp-divider);
  font-size: 13px;
}

.status dt {
  color: var(--erp-text-secondary);
}

.status dd {
  margin: 0;
  font-weight: 500;
  color: var(--erp-text-primary);
  text-align: right;
}

.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 50%;
  background-color: var(--erp-text-muted);
}

.dot.online {
  background-color: var(--erp-status-success);
}

.dot.offline {
  background-color: var(--erp-status-error);
}

.status-links {
  display: flex;
  gap: 16px;
  margin-top: 8px;
}

.link {
  border: none;
  background: none;
  padding: 0;
  font-weight: 600;
  color: var(--erp-link);
  cursor: pointer;
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.link.small {
  font-size: 13px;
}

.muted {
  color: var(--erp-text-muted);
  font-size: 13px;
}

.app-main:focus-visible,
.app-link:focus-visible,
.create-btn:focus-visible,
.link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
