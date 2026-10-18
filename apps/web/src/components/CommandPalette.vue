<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTenantStore } from '@/stores/tenant';
import type { NavigationItem } from '@nusa-erp/core-manifest';

const appStore = useAppStore();
const registryStore = useModuleRegistryStore();
const workspaceStore = useWorkspaceStore();
const tenantStore = useTenantStore();

const query = ref('');
const selectedIndex = ref(0);

interface CommandOption {
  id: string;
  category: 'Navigasi' | 'Aksi' | 'Entitas';
  title: string;
  subtitle: string;
  icon: string;
  action: () => void;
}

const commandOptions = computed<CommandOption[]>(() => {
  const options: CommandOption[] = [];

  // 1. Navigation items from registered modules
  const navItems = registryStore.getAllNavigation();
  for (const nav of navItems) {
    options.push({
      id: `nav-${nav.id}`,
      category: 'Navigasi',
      title: nav.label,
      subtitle: `Buka halaman ${nav.path}`,
      icon: nav.icon,
      action: () => {
        workspaceStore.openTab({
          id: `tab-${nav.id}`,
          title: nav.label,
          icon: nav.icon,
          path: nav.path,
        });
        appStore.closeCommandPalette();
      },
    });
  }

  // 2. Business Companies Switcher
  for (const c of tenantStore.companies) {
    options.push({
      id: `company-${c.id}`,
      category: 'Entitas',
      title: `Beralih ke: ${c.name}`,
      subtitle: `Kode ${c.code} (${c.currency})`,
      icon: 'mdi-office-building-outline',
      action: () => {
        tenantStore.switchCompany(c.id);
        appStore.closeCommandPalette();
      },
    });
  }

  // 3. Quick System Actions
  options.push({
    id: 'action-health-check',
    category: 'Aksi',
    title: 'Periksa Status Kesehatan Sistem',
    subtitle: 'Buka monitor koneksi backend dan database',
    icon: 'mdi-heart-pulse',
    action: () => {
      workspaceStore.openTab({
        id: 'tab-system-health',
        title: 'Status Sistem & Database',
        icon: 'mdi-heart-pulse',
        path: '/system/health',
      });
      appStore.closeCommandPalette();
    },
  });

  options.push({
    id: 'action-open-app-launcher',
    category: 'Aksi',
    title: 'Buka Nusa App Launcher',
    subtitle: 'Tampilkan semua modul bisnis',
    icon: 'mdi-apps',
    action: () => {
      appStore.closeCommandPalette();
      appStore.openAppLauncher();
    },
  });

  const q = query.value.trim().toLowerCase();
  if (!q) return options;

  return options.filter(
    (opt) =>
      opt.title.toLowerCase().includes(q) ||
      opt.subtitle.toLowerCase().includes(q) ||
      opt.category.toLowerCase().includes(q),
  );
});

function handleKeydown(e: KeyboardEvent) {
  // Global shortcut: Ctrl+K or Cmd+K
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    appStore.toggleCommandPalette();
  }

  if (!appStore.isCommandPaletteOpen) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (selectedIndex.value < commandOptions.value.length - 1) {
      selectedIndex.value++;
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (selectedIndex.value > 0) {
      selectedIndex.value--;
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const opt = commandOptions.value[selectedIndex.value];
    if (opt) opt.action();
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
    max-width="640"
    transition="dialog-top-transition"
    class="command-palette-dialog"
  >
    <v-card class="palette-card pa-0" color="surface" rounded="xl">
      <!-- Search Input -->
      <div class="px-4 py-3 d-flex align-center border-bottom-subtle">
        <v-icon icon="mdi-magnify" color="primary" size="24" class="mr-3" />
        <input
          v-model="query"
          type="text"
          placeholder="Ketik perintah atau cari modul bisnis..."
          class="palette-input text-body-1"
          autofocus
        />
        <kbd class="shortcut-kbd ml-2">ESC</kbd>
      </div>

      <!-- Results List -->
      <div class="palette-results py-2">
        <div
          v-if="commandOptions.length === 0"
          class="pa-8 text-center text-medium-emphasis text-caption"
        >
          Tidak ada hasil untuk "{{ query }}"
        </div>

        <div
          v-for="(item, idx) in commandOptions"
          :key="item.id"
          class="palette-item px-4 py-2 d-flex align-center cursor-pointer"
          :class="{ 'is-selected': idx === selectedIndex }"
          @click="item.action()"
          @mouseenter="selectedIndex = idx"
        >
          <div class="item-icon-box d-flex align-center justify-center mr-3">
            <v-icon :icon="item.icon" size="20" />
          </div>

          <div class="flex-grow-1">
            <div class="d-flex align-center ga-2">
              <span class="text-body-2 font-weight-medium text-white">{{ item.title }}</span>
              <v-chip size="x-small" variant="tonal" color="surface-variant" class="text-caption">
                {{ item.category }}
              </v-chip>
            </div>
            <span class="text-caption text-medium-emphasis">{{ item.subtitle }}</span>
          </div>

          <v-icon
            v-if="idx === selectedIndex"
            icon="mdi-keyboard-return"
            size="16"
            color="primary"
          />
        </div>
      </div>

      <!-- Quick Guidance Footer -->
      <div class="palette-footer px-4 py-2 d-flex align-center justify-space-between text-caption text-medium-emphasis border-top-subtle">
        <div class="d-flex align-center ga-3">
          <span><kbd class="shortcut-kbd">↑</kbd> <kbd class="shortcut-kbd">↓</kbd> Navigasi</span>
          <span><kbd class="shortcut-kbd">↵</kbd> Jalankan</span>
        </div>
        <span>Nusa ERP Command Center</span>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.palette-card {
  background: #111827 !important;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7);
  overflow: hidden;
}

.palette-input {
  width: 100%;
  background: transparent;
  border: none;
  outline: none;
  color: #F8FAFC;
}

.palette-input::placeholder {
  color: #64748B;
}

.palette-results {
  max-height: 380px;
  overflow-y: auto;
}

.palette-item {
  transition: all 0.15s ease;
  border-left: 3px solid transparent;
}

.palette-item.is-selected {
  background: rgba(13, 148, 136, 0.12);
  border-left-color: #0D9488;
}

.item-icon-box {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  color: #0D9488;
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

.border-bottom-subtle {
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.border-top-subtle {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
</style>
