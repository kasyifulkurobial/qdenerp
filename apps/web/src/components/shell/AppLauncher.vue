<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { useModuleRegistryStore, type LegacyModuleMetadata } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * App Launcher: every module in one compact, grouped list. Type to filter, arrow keys to move, Enter to open.
 * Modules that are not installed or not licensed are listed with their state and lead to the Apps Catalog.
 */
const appStore = useAppStore();
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const license = useLicenseStore();
const router = useRouter();

const query = ref('');
const selected = ref(0);
const search = ref<{ focus: () => void } | null>(null);
const listEl = ref<HTMLElement | null>(null);

const GROUPS: Array<{ key: string; label: string }> = [
  { key: 'core', label: 'Data utama' },
  { key: 'sales', label: 'Penjualan & CRM' },
  { key: 'supply_chain', label: 'Pengadaan & persediaan' },
  { key: 'operations', label: 'Operasional & aplikasi usaha' },
  { key: 'finance', label: 'Keuangan' },
  { key: 'system', label: 'Sistem & analitik' },
];

watch(
  () => appStore.isAppLauncherOpen,
  (open) => {
    if (!open) return;
    query.value = '';
    selected.value = 0;
    registry.fetchCatalog();
    registry.fetchNavigation();
    license.load();
    nextTick(() => setTimeout(() => search.value?.focus(), 60));
  },
);

type State = 'active' | 'installed' | 'available' | 'locked';
function stateOf(mod: LegacyModuleMetadata): State {
  if (mod.id === registry.activeModuleId) return 'active';
  if (mod.isInstalled) return mod.edition === 'enterprise' && !license.hasModule(mod.id) ? 'locked' : 'installed';
  return mod.edition === 'enterprise' && !license.hasModule(mod.id) ? 'locked' : 'available';
}
const STATE_LABEL: Record<State, string> = { active: 'Sedang dibuka', installed: '', available: 'Belum dipasang', locked: 'Perlu lisensi Enterprise' };

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  return registry.modules.filter((m) => !q || `${m.name} ${m.summary}`.toLowerCase().includes(q));
});

/** Groups in a fixed order; unknown categories go last. Installed modules first inside a group. */
const grouped = computed(() => {
  const order = (m: LegacyModuleMetadata) => (m.isInstalled ? 0 : 1);
  const groups = GROUPS.map((g) => ({ ...g, items: filtered.value.filter((m) => m.category === g.key) }));
  const rest = filtered.value.filter((m) => !GROUPS.some((g) => g.key === m.category));
  if (rest.length) groups.push({ key: 'other', label: 'Lainnya', items: rest });
  return groups.filter((g) => g.items.length).map((g) => ({ ...g, items: [...g.items].sort((a, b) => order(a) - order(b)) }));
});
const flat = computed(() => grouped.value.flatMap((g) => g.items));
watch(query, () => (selected.value = 0));

function launch(mod: LegacyModuleMetadata) {
  const state = stateOf(mod);
  appStore.closeAppLauncher();
  if (state === 'available' || state === 'locked') {
    if (auth.hasPermission('modules.read')) router.push('/admin/apps');
    return;
  }
  if (mod.id === 'workspace') {
    router.push('/');
    return;
  }
  registry.setActiveModule(mod.id);
  const first = mod.navigation[0];
  const path = first?.path || mod.defaultPath || '/';
  workspace.openTab({
    moduleId: mod.id,
    viewId: first ? first.id.replace(`${mod.id}-`, '') : 'overview',
    title: first?.label || mod.name,
    icon: first?.icon || mod.icon,
    path,
  });
  router.push(path);
}

function onKey(e: KeyboardEvent) {
  const n = flat.value.length;
  if (!n) return;
  const columns = window.matchMedia('(min-width: 720px)').matches ? 2 : 1;
  const move = (d: number) => {
    e.preventDefault();
    selected.value = (selected.value + d + n) % n;
    nextTick(() => listEl.value?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  };
  if (e.key === 'ArrowDown') move(columns);
  else if (e.key === 'ArrowUp') move(-columns);
  else if (e.key === 'ArrowRight' && columns > 1) move(1);
  else if (e.key === 'ArrowLeft' && columns > 1) move(-1);
  else if (e.key === 'Enter') {
    e.preventDefault();
    launch(flat.value[selected.value]!);
  }
}
const indexOf = (mod: LegacyModuleMetadata) => flat.value.indexOf(mod);
</script>

<template>
  <v-dialog v-model="appStore.isAppLauncherOpen" max-width="760" scrollable>
    <div class="launcher" role="dialog" aria-label="App Launcher" @keydown="onKey">
      <div class="launcher-head">
        <v-text-field
          ref="search"
          v-model="query"
          placeholder="Cari aplikasi"
          prepend-inner-icon="mdi-magnify"
          density="compact"
          hide-details
          autocomplete="off"
          aria-label="Cari aplikasi"
          aria-controls="launcher-list"
        />
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="Tutup App Launcher" @click="appStore.closeAppLauncher()" />
      </div>

      <div id="launcher-list" ref="listEl" class="launcher-body" role="listbox" aria-label="Aplikasi">
        <p v-if="!flat.length" class="empty">Tidak ada aplikasi yang cocok dengan "{{ query }}".</p>
        <section v-for="group in grouped" :key="group.key" class="group">
          <h3 class="group-title">{{ group.label }}</h3>
          <div class="grid">
            <button
              v-for="mod in group.items"
              :key="mod.id"
              type="button"
              role="option"
              class="app"
              :class="[stateOf(mod), { selected: indexOf(mod) === selected }]"
              :data-selected="indexOf(mod) === selected"
              :aria-selected="indexOf(mod) === selected"
              @click="launch(mod)"
              @mousemove="selected = indexOf(mod)"
            >
              <span class="app-icon"><v-icon :icon="mod.icon" size="20" /></span>
              <span class="app-text">
                <span class="app-name">
                  {{ mod.id === 'workspace' ? 'Beranda' : mod.name }}
                  <v-icon v-if="stateOf(mod) === 'locked'" icon="mdi-lock-outline" size="14" class="ml-1" />
                </span>
                <span class="app-summary">{{ STATE_LABEL[stateOf(mod)] || mod.summary }}</span>
              </span>
            </button>
          </div>
        </section>
      </div>

      <div class="launcher-foot">
        <span class="hint"><kbd>↑</kbd><kbd>↓</kbd> pilih, <kbd>Enter</kbd> buka</span>
        <v-btn v-if="auth.hasPermission('modules.read')" variant="text" size="small" color="primary" prepend-icon="mdi-apps" @click="appStore.closeAppLauncher(); router.push('/admin/apps')">
          Kelola di Apps Catalog
        </v-btn>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.launcher {
  display: flex;
  flex-direction: column;
  max-height: min(680px, 86vh);
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
}

.launcher-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px 10px 16px;
  border-bottom: 1px solid var(--erp-divider);
}

.launcher-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 8px 12px 12px;
}

.group + .group {
  margin-top: 10px;
}

.group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  margin: 6px 6px 4px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 8px;
}

@media (max-width: 719px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.app {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  padding: 6px 8px;
  border: none;
  border-radius: var(--erp-radius-md);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.app.selected {
  background-color: var(--erp-hover);
}

.app.active .app-icon {
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}

.app-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  color: var(--erp-text-primary);
}

.app.available .app-icon,
.app.locked .app-icon {
  color: var(--erp-text-muted);
  border-style: dashed;
}

.app-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.app-name {
  display: inline-flex;
  align-items: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.app.available .app-name,
.app.locked .app-name {
  color: var(--erp-text-secondary);
}

.app-summary {
  font-size: 12px;
  color: var(--erp-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app.active .app-summary {
  color: var(--erp-link);
  font-weight: 500;
}

.launcher-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px 6px 16px;
  border-top: 1px solid var(--erp-divider);
  background-color: var(--erp-background);
}

.hint {
  font-size: 12px;
  color: var(--erp-text-muted);
}

kbd {
  font-family: inherit;
  font-size: 11px;
  padding: 0 4px;
  margin-right: 2px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  background-color: var(--erp-surface);
}

.empty {
  padding: 24px 8px;
  margin: 0;
  color: var(--erp-text-secondary);
}

@media (max-width: 599px) {
  .hint {
    display: none;
  }
}
</style>
