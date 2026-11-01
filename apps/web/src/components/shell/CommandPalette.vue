<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useMenuSearch } from '@/composables/useMenuSearch';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTenantStore } from '@/stores/tenant';
import { useRouter } from 'vue-router';

const appStore = useAppStore();
const moduleRegistry = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();
const tenantStore = useTenantStore();
const router = useRouter();

const query = ref('');
const selectedIndex = ref(0);

interface CommandAction {
  id: string;
  category: 'App' | 'Menu' | 'Company' | 'Action';
  title: string;
  subtitle: string;
  icon: string;
  action: () => void;
}

const menus = useMenuSearch();

function openApp(mod: (typeof moduleRegistry.modules)[number]) {
  moduleRegistry.setActiveModule(mod.id);
  const first = mod.navigation[0];
  if (!first) return;
  workspaceStore.openTab(
    { moduleId: mod.id, viewId: first.id.replace(`${mod.id}-`, ''), title: first.label, icon: first.icon, path: first.path },
    { root: true },
  );
  router.push(first.path);
}

const actions = computed<CommandAction[]>(() => {
  const list: CommandAction[] = [];

  for (const mod of moduleRegistry.modules) {
    if (!mod.isInstalled || mod.id === 'workspace' || !mod.navigation.length) continue;
    list.push({
      id: `app-${mod.id}`,
      category: 'App',
      title: mod.name,
      subtitle: mod.summary,
      icon: mod.icon,
      action: () => {
        openApp(mod);
        appStore.closeCommandPalette();
      },
    });
  }

  for (const comp of tenantStore.companies) {
    list.push({
      id: `comp-${comp.id}`,
      category: 'Company',
      title: `Switch to ${comp.name}`,
      subtitle: `Company code ${comp.code}, currency ${comp.currency}`,
      icon: 'mdi-domain',
      action: () => {
        tenantStore.switchCompany(comp.id);
        appStore.closeCommandPalette();
      },
    });
  }

  list.push({
    id: 'quick-new-quotation',
    category: 'Action',
    title: 'New quotation',
    subtitle: 'Sales / Quotations',
    icon: 'mdi-plus-circle-outline',
    action: () => {
      workspaceStore.openTab(
        { moduleId: 'sales', viewId: 'quotation-new', title: 'New quotation', icon: 'mdi-plus-box-outline', path: '/sales/quotations/new' },
        { root: true },
      );
      router.push('/sales/quotations/new');
      appStore.closeCommandPalette();
    },
  });

  const q = query.value.trim().toLowerCase();
  // Without a query: apps and actions. With one: matching menus of every app first ("warehouse" → Inventory / Warehouses)
  if (!q) return list.filter((i) => i.category !== 'Company' || tenantStore.companies.length > 1);
  const menuItems: CommandAction[] = menus.search(q).map((m) => ({
    id: `menu-${m.key}`,
    category: m.isHome ? 'App' : 'Menu',
    title: m.isHome ? m.module.name : m.item.label,
    subtitle: m.isHome ? `${m.item.label} · app home` : m.breadcrumb,
    icon: m.isHome ? m.module.icon : m.item.icon || m.module.icon,
    action: () => {
      menus.open(m);
      appStore.closeCommandPalette();
    },
  }));
  const homes = new Set(menus.search(q).filter((m) => m.isHome).map((m) => `app-${m.module.id}`));
  return [
    ...menuItems,
    ...list.filter((item) => !homes.has(item.id) && (item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))),
  ];
});

watch(query, () => (selectedIndex.value = 0));

function handleKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    appStore.toggleCommandPalette();
  }

  if (!appStore.isCommandPaletteOpen) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (selectedIndex.value < actions.value.length - 1) {
      selectedIndex.value++;
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (selectedIndex.value > 0) {
      selectedIndex.value--;
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const target = actions.value[selectedIndex.value];
    if (target) target.action();
  } else if (e.key === 'Escape') {
    appStore.closeCommandPalette();
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <v-dialog
    v-model="appStore.isCommandPaletteOpen"
    max-width="600"
    transition="fade-transition"
    class="command-palette-modal"
  >
    <div class="palette-card pa-0">
      <!-- Search Input Line -->
      <div class="search-line px-4 py-3 d-flex align-center">
        <v-icon icon="mdi-magnify" size="20" color="var(--erp-text-muted)" class="mr-3" />
        <input
          v-model="query"
          type="text"
          placeholder="Search apps, menus and companies"
          class="palette-input"
          spellcheck="false"
          autocomplete="off"
          autofocus
        />
        <kbd class="esc-kbd">ESC</kbd>
      </div>

      <!-- Action Items List -->
      <div class="results-list py-2" role="listbox">
        <div v-if="actions.length === 0" class="pa-6 text-center text-caption text-muted">
          No results for "{{ query }}"
        </div>

        <div
          v-for="(item, idx) in actions"
          :key="item.id"
          role="option"
          :aria-selected="idx === selectedIndex"
          class="palette-item px-4 py-2 d-flex align-center justify-space-between cursor-pointer"
          :class="{ 'is-selected': idx === selectedIndex }"
          tabindex="0"
          @click="item.action()"
          @mouseenter="selectedIndex = idx"
        >
          <div class="d-flex align-center ga-3">
            <div class="item-icon-box d-flex align-center justify-center">
              <v-icon :icon="item.icon" size="18" />
            </div>
            <div class="d-flex flex-column">
              <span class="item-title font-weight-semibold">{{ item.title }}</span>
              <span class="item-subtitle text-caption text-muted">{{ item.subtitle }}</span>
            </div>
          </div>

          <span class="category-chip">{{ item.category }}</span>
        </div>
      </div>

      <!-- Footer Help -->
      <div class="palette-footer px-4 py-2 d-flex align-center justify-space-between text-caption text-muted">
        <span>Use <kbd class="key-hint">↑</kbd> <kbd class="key-hint">↓</kbd> to select, <kbd class="key-hint">↵</kbd> to open</span>
        <span>Nusa ERP</span>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.palette-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-lg);
  overflow: hidden;
}

.search-line {
  border-bottom: 1px solid var(--erp-divider);
}

.palette-input {
  width: 100%;
  border: none !important;
  background: transparent;
  outline: none !important;
  box-shadow: none !important;
  font-size: 14px;
  color: var(--erp-text-primary);
}

.palette-input:focus,
.palette-input:focus-visible {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.palette-input::placeholder {
  color: var(--erp-text-muted);
}

.palette-item:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.esc-kbd, .key-hint {
  font-family: inherit;
  font-size: 11px;
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: 4px;
  padding: 1px 5px;
  color: var(--erp-text-muted);
}

.results-list {
  max-height: 340px;
  overflow-y: auto;
}

.palette-item {
  transition: background-color 0.15s ease;
}

.palette-item:hover,
.palette-item.is-selected {
  background-color: var(--erp-primary-soft);
}

.item-icon-box {
  width: 32px;
  height: 32px;
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
  border-radius: var(--erp-radius-md);
}

.is-selected .item-icon-box {
  background-color: var(--erp-action);
  color: #FFFFFF;
}

.item-title {
  font-size: 13px;
  color: var(--erp-text-primary);
}

.category-chip {
  font-size: 11px;
  color: var(--erp-text-muted);
  background-color: var(--erp-hover);
  padding: 2px 8px;
  border-radius: 10px;
}

.palette-footer {
  border-top: 1px solid var(--erp-divider);
  background-color: var(--erp-hover);
}
</style>
