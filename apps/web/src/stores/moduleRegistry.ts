import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { ModuleManifest, NavigationItem } from '@nusa-erp/core-manifest';
import { useAppStore } from './app';

export const useModuleRegistryStore = defineStore('moduleRegistry', () => {
  const appStore = useAppStore();

  const manifests = ref<ModuleManifest[]>([
    {
      id: 'core.system',
      name: 'Sistem & Konfigurasi',
      version: '1.0.0',
      summary: 'Manajemen konfigurasi, status platform, dan audit log',
      author: 'Nusa ERP Core Team',
      edition: 'community',
      category: 'system',
      sequence: 1,
      isCore: true,
      dependencies: [],
      permissions: [
        {
          code: 'system:view',
          name: 'Lihat Konfigurasi Sistem',
          description: 'Akses melihat status dan konfigurasi sistem',
          category: 'Sistem',
        },
      ],
      navigation: [
        {
          id: 'nav.system.overview',
          label: 'Ringkasan Sistem',
          icon: 'mdi-monitor-dashboard',
          path: '/system/overview',
          order: 10,
        },
        {
          id: 'nav.system.modules',
          label: 'Modul Terpasang',
          icon: 'mdi-view-grid-plus-outline',
          path: '/system/modules',
          order: 20,
        },
      ],
      icon: 'mdi-cog-outline',
      color: '#0D9488',
    },
    {
      id: 'core.company',
      name: 'Struktur Perusahaan & Cabang',
      version: '1.0.0',
      summary: 'Pengelolaan multi-perusahaan, divisi cabang, dan mata uang',
      author: 'Nusa ERP Core Team',
      edition: 'community',
      category: 'core',
      sequence: 2,
      isCore: true,
      dependencies: ['core.system'],
      permissions: [
        {
          code: 'company:view',
          name: 'Lihat Data Perusahaan',
          description: 'Akses melihat profil dan cabang perusahaan',
          category: 'Perusahaan',
        },
      ],
      navigation: [
        {
          id: 'nav.company.list',
          label: 'Daftar Entitas',
          icon: 'mdi-domain',
          path: '/company/list',
          order: 10,
        },
      ],
      icon: 'mdi-domain',
      color: '#38BDF8',
    },
  ]);

  const isLoading = ref(false);

  async function syncWithBackend() {
    isLoading.value = true;
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/health/modules`);
      if (res.ok) {
        const data = await res.json();
        if (data.modules && Array.isArray(data.modules)) {
          manifests.value = data.modules;
        }
      }
    } catch {
      // Fallback to local default manifests if API is unreachable
    } finally {
      isLoading.value = false;
    }
  }

  function getAllNavigation(): NavigationItem[] {
    const list: NavigationItem[] = [];
    for (const m of manifests.value) {
      list.push(...m.navigation);
    }
    return list.sort((a, b) => a.order - b.order);
  }

  return {
    manifests,
    isLoading,
    syncWithBackend,
    getAllNavigation,
  };
});
