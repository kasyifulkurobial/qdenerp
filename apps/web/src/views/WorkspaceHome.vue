<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { useModuleRegistryStore, type LegacyModuleMetadata } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { LICENSE_NOTICE } from '@/features/licensing/licensing.meta';

/**
 * Workspace home: where work starts. Only real state is shown — installed modules and their menus, create actions the
 * user is allowed to use, and live system status. No business figures are invented here.
 */
const router = useRouter();
const appStore = useAppStore();
const auth = useAuthStore();
const license = useLicenseStore();
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();

const licenseNotice = computed(() => (auth.hasPermission('licensing.read') ? LICENSE_NOTICE[license.state] : undefined));
const firstName = computed(() => (auth.user?.fullName ?? '').split(/[\s(]/)[0] || 'Anda');
const today = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

/** Installed modules the user can open (Enterprise modules only with an entitlement). */
const apps = computed(() =>
  registry.modules.filter(
    (m) => m.id !== 'workspace' && m.isInstalled && m.navigation.length > 0 && (m.edition !== 'enterprise' || license.hasModule(m.id)),
  ),
);

/** Create actions, shown only when the target module is installed and the route's permission is held. */
const CREATE: Array<{ path: string; label: string; icon: string }> = [
  { path: '/sales/quotations/new', label: 'Penawaran', icon: 'mdi-file-document-edit-outline' },
  { path: '/purchase/orders/new', label: 'Pembelian', icon: 'mdi-cart-arrow-down' },
  { path: '/invoicing/invoices/new', label: 'Faktur', icon: 'mdi-receipt-text-outline' },
  { path: '/inventory/operations/new', label: 'Operasi stok', icon: 'mdi-swap-horizontal' },
  { path: '/contacts/new', label: 'Kontak', icon: 'mdi-account-plus-outline' },
  { path: '/products/new', label: 'Produk', icon: 'mdi-package-variant-plus' },
  { path: '/crm/opportunities/new', label: 'Peluang', icon: 'mdi-handshake-outline' },
  { path: '/accounting/entries/new', label: 'Jurnal manual', icon: 'mdi-book-plus-outline' },
  { path: '/projects/new', label: 'Proyek', icon: 'mdi-briefcase-plus-outline' },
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
  workspace.openTab({ moduleId, viewId, title, icon, path });
  router.push(path);
}

function openApp(mod: LegacyModuleMetadata, index = 0) {
  const nav = mod.navigation[index]!;
  openPath(mod.id, nav.id.replace(`${mod.id}-`, ''), nav.label, nav.icon || mod.icon, nav.path);
}

onMounted(() => {
  checkHealth();
  if (auth.hasPermission('licensing.read')) license.load(true);
});
</script>

<template>
  <div class="home">
    <header class="home-head">
      <div>
        <h1 class="home-title">Selamat bekerja, {{ firstName }}</h1>
        <p class="home-sub">{{ auth.activeCompany?.name ?? 'Belum ada entitas aktif' }}, {{ today }}</p>
      </div>
      <v-btn variant="outlined" prepend-icon="mdi-magnify" @click="appStore.openCommandPalette()">Cari atau buka perintah</v-btn>
    </header>

    <v-alert v-if="licenseNotice" :type="licenseNotice.type" variant="tonal" density="compact" class="mb-4">
      {{ licenseNotice.text }}
      <router-link to="/admin/license" class="link ml-1">Buka pengaturan lisensi</router-link>
    </v-alert>

    <div class="home-grid">
      <section class="apps" aria-labelledby="apps-title">
        <div class="section-head">
          <h2 id="apps-title" class="section-title">Aplikasi terpasang</h2>
          <button type="button" class="link small" @click="appStore.openAppLauncher()">Semua aplikasi</button>
        </div>
        <p v-if="!apps.length" class="muted">Belum ada aplikasi bisnis yang terpasang. Pasang aplikasi dari Apps Catalog.</p>
        <ul class="app-list">
          <li v-for="mod in apps" :key="mod.id" class="app-row">
            <button type="button" class="app-main" @click="openApp(mod)">
              <span class="app-icon"><v-icon :icon="mod.icon" size="20" /></span>
              <span class="app-name">{{ mod.name }}</span>
            </button>
            <nav class="app-links" :aria-label="`Menu ${mod.name}`">
              <button v-for="(nav, i) in mod.navigation.slice(1, 5)" :key="nav.id" type="button" class="app-link" @click="openApp(mod, i + 1)">
                {{ nav.label }}
              </button>
            </nav>
          </li>
        </ul>
      </section>

      <aside class="side">
        <section v-if="createActions.length" aria-labelledby="create-title">
          <h2 id="create-title" class="section-title">Buat baru</h2>
          <div class="create-list">
            <button
              v-for="a in createActions"
              :key="a.path"
              type="button"
              class="create-btn"
              @click="openPath(String(router.resolve(a.path).meta.moduleId ?? 'workspace'), `new-${a.path}`, `${a.label} baru`, 'mdi-plus-box-outline', a.path)"
            >
              <v-icon :icon="a.icon" size="17" />
              {{ a.label }}
            </button>
          </div>
        </section>

        <section aria-labelledby="status-title">
          <h2 id="status-title" class="section-title">Status sistem</h2>
          <dl class="status">
            <div>
              <dt>Server</dt>
              <dd>
                <span class="dot" :class="health.state" aria-hidden="true" />
                {{ health.state === 'online' ? 'Terhubung' : health.state === 'offline' ? 'Tidak terhubung' : 'Memeriksa…' }}
                <span v-if="health.latency !== null" class="muted">({{ health.latency }} ms)</span>
              </dd>
            </div>
            <div>
              <dt>Edisi</dt>
              <dd>{{ license.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }}</dd>
            </div>
            <div>
              <dt>Entitas aktif</dt>
              <dd>{{ auth.activeCompany ? `${auth.activeCompany.code}, ${auth.activeCompany.currency}` : '—' }}</dd>
            </div>
            <div>
              <dt>Aplikasi terpasang</dt>
              <dd>{{ apps.length }}</dd>
            </div>
          </dl>
          <div class="status-links">
            <router-link to="/system/health" class="link small">Diagnostik</router-link>
            <router-link v-if="auth.hasPermission('modules.read')" to="/admin/apps" class="link small">Apps Catalog</router-link>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.home {
  max-width: 1280px;
  padding: 24px var(--erp-page-pad);
}

.home-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 24px;
  margin-bottom: 20px;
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
