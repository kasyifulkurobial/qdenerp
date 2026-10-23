import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type {
  ModuleCatalogItem,
  ModuleInstallationPlan,
  ContextualMenuItem,
} from '@nusa-erp/core-manifest';
import { useAppStore } from './app';
import { useWorkspaceStore } from './workspace';

export type { ContextualMenuItem };

export interface LegacyModuleMetadata {
  id: string;
  name: string;
  category: string;
  summary: string;
  icon: string;
  isInstalled: boolean;
  edition: 'community' | 'enterprise';
  defaultPath: string;
  navigation: ContextualMenuItem[];
}

export const useModuleRegistryStore = defineStore('moduleRegistry', () => {
  const appStore = useAppStore();

  const activeModuleId = ref<string>('workspace');
  const catalog = ref<ModuleCatalogItem[]>([]);
  const installedModules = ref<ModuleCatalogItem[]>([]);
  const dynamicNavigation = ref<ContextualMenuItem[]>([]);
  const isLoading = ref<boolean>(false);
  const error = ref<string | null>(null);

  // Fallback core workspace navigation
  const workspaceNavigation: ContextualMenuItem[] = [
    { id: 'workspace-home', label: 'Beranda', path: '/', icon: 'mdi-home-outline', order: 10 },
    { id: 'workspace-apps', label: 'Apps Catalog', path: '/admin/apps', icon: 'mdi-apps', order: 15, permissions: ['modules.read'] },
    { id: 'workspace-users', label: 'Pengguna', path: '/admin/users', icon: 'mdi-account-group-outline', order: 20, permissions: ['users.read'] },
    { id: 'workspace-companies', label: 'Entitas Bisnis', path: '/admin/companies', icon: 'mdi-domain', order: 30, permissions: ['companies.read'] },
    { id: 'workspace-license', label: 'Lisensi', path: '/admin/license', icon: 'mdi-license', order: 35, permissions: ['licensing.read'] },
    { id: 'workspace-health', label: 'Status Sistem', path: '/system/health', icon: 'mdi-heart-pulse', order: 40 },
  ];

  // Hardcoded fallback modules if API is temporarily unavailable
  const fallbackModules: LegacyModuleMetadata[] = [
    {
      id: 'workspace',
      name: 'Workspace',
      category: 'core',
      summary: 'Beranda operasional, ringkasan lintas modul, dan konfigurasi sistem',
      icon: 'mdi-view-dashboard-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/',
      navigation: workspaceNavigation,
    },
    {
      id: 'contacts',
      name: 'Contacts',
      category: 'core',
      summary: 'Direktori terpusat kontak pelanggan, rekan bisnis, dan vendor',
      icon: 'mdi-card-account-phone-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/contacts',
      navigation: [
        { id: 'contacts-all', label: 'Semua Kontak', path: '/contacts', icon: 'mdi-account-multiple-outline', order: 10, permissions: ['contacts.read'] },
        { id: 'contacts-customers', label: 'Pelanggan', path: '/contacts?filter=customer', icon: 'mdi-account-cash-outline', order: 20, permissions: ['contacts.read'] },
        { id: 'contacts-vendors', label: 'Vendor', path: '/contacts?filter=vendor', icon: 'mdi-truck-outline', order: 30, permissions: ['contacts.read'] },
      ],
    },
    {
      id: 'products',
      name: 'Products',
      category: 'operations',
      summary: 'Katalog master produk, kategori hierarkis, dan konversi satuan ukuran (UoM)',
      icon: 'mdi-package-variant-closed',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/products',
      navigation: [
        { id: 'products-all', label: 'Semua Produk', path: '/products', icon: 'mdi-package-variant-closed', order: 10, permissions: ['products.read'] },
        { id: 'products-categories', label: 'Kategori Produk', path: '/products/categories', icon: 'mdi-shape-outline', order: 20, permissions: ['products.categories.manage'] },
        { id: 'products-uom', label: 'Satuan Ukuran (UoM)', path: '/products/uom', icon: 'mdi-scale-balance', order: 30, permissions: ['products.uom.manage'] },
      ],
    },
    {
      id: 'sales',
      name: 'Sales',
      category: 'sales',
      summary: 'Manajemen penawaran harga, pesanan penjualan, dan faktur pelanggan',
      icon: 'mdi-cart-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/sales/overview',
      navigation: [
        { id: 'sales-overview', label: 'Ringkasan', path: '/sales/overview', icon: 'mdi-view-dashboard-outline', order: 10, permissions: ['sales.read'] },
        { id: 'sales-quotations', label: 'Penawaran', path: '/sales/quotations', icon: 'mdi-file-document-outline', order: 20, permissions: ['sales.read'] },
        { id: 'sales-orders', label: 'Pesanan', path: '/sales/orders', icon: 'mdi-clipboard-list-outline', order: 30, permissions: ['sales.read'] },
        { id: 'sales-customers', label: 'Pelanggan', path: '/sales/customers', icon: 'mdi-account-group-outline', order: 40, permissions: ['contacts.read'] },
        { id: 'sales-reports', label: 'Laporan', path: '/sales/reports', icon: 'mdi-chart-box-outline', order: 50, permissions: ['sales.reports.read'] },
      ],
    },
    {
      id: 'crm',
      name: 'CRM',
      category: 'sales',
      summary: 'Pipeline prospek bisnis, funnel penjualan, dan log interaksi klien',
      icon: 'mdi-account-multiple-outline',
      isInstalled: false,
      edition: 'community',
      defaultPath: '/crm/overview',
      navigation: [
        { id: 'crm-overview', label: 'Ringkasan', path: '/crm/overview', icon: 'mdi-view-dashboard-outline', order: 10 },
        { id: 'crm-leads', label: 'Prospek', path: '/crm/leads', icon: 'mdi-account-filter-outline', order: 20 },
        { id: 'crm-pipeline', label: 'Pipeline', path: '/crm/pipeline', icon: 'mdi-view-column-outline', order: 30 },
      ],
    },
    {
      id: 'purchase',
      name: 'Purchase',
      category: 'operations',
      summary: 'Pengadaan barang operasional, purchase order vendor, daftar harga acuan, dan penawaran RFQ',
      icon: 'mdi-truck-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/purchase/overview',
      navigation: [
        { id: 'purchase-overview', label: 'Ringkasan', path: '/purchase/overview', icon: 'mdi-view-dashboard-outline', order: 10, permissions: ['purchase.read'] },
        { id: 'purchase-rfqs', label: 'Permintaan Penawaran (RFQ)', path: '/purchase/rfqs', icon: 'mdi-file-document-edit-outline', order: 20, permissions: ['purchase.read'] },
        { id: 'purchase-orders', label: 'Pesanan Pembelian (PO)', path: '/purchase/orders', icon: 'mdi-clipboard-check-outline', order: 30, permissions: ['purchase.read'] },
        { id: 'purchase-vendors', label: 'Vendor', path: '/contacts?filter=vendor', icon: 'mdi-domain', order: 40, permissions: ['contacts.read'] },
        { id: 'purchase-pricelists', label: 'Daftar Harga Vendor', path: '/purchase/pricelists', icon: 'mdi-tag-multiple-outline', order: 50, permissions: ['purchase.read'] },
        { id: 'purchase-comparison', label: 'Perbandingan Harga', path: '/purchase/comparison', icon: 'mdi-scale-balance', order: 60, permissions: ['purchase.read'] },
      ],
    },
    {
      id: 'inventory',
      name: 'Inventory',
      category: 'operations',
      summary: 'Gudang, lokasi stok, penerimaan, pengiriman, transfer internal, dan penyesuaian stok',
      icon: 'mdi-warehouse',
      isInstalled: false,
      edition: 'community',
      defaultPath: '/inventory/overview',
      navigation: [
        { id: 'inventory-overview', label: 'Ringkasan', path: '/inventory/overview', icon: 'mdi-view-dashboard-outline', order: 10 },
        { id: 'inventory-operations', label: 'Operasi', path: '/inventory/operations', icon: 'mdi-swap-horizontal', order: 20 },
        { id: 'inventory-warehouses', label: 'Gudang', path: '/inventory/warehouses', icon: 'mdi-warehouse', order: 100 },
      ],
    },
    {
      id: 'analytics',
      name: 'Advanced Analytics',
      category: 'system',
      summary: 'Dasbor eksekutif penjualan terkonfirmasi dan proyeksi tren pendapatan',
      icon: 'mdi-chart-areaspline',
      isInstalled: false,
      edition: 'enterprise',
      defaultPath: '/analytics/overview',
      navigation: [
        { id: 'analytics-overview', label: 'Ringkasan', path: '/analytics/overview', icon: 'mdi-view-dashboard-outline', order: 10 },
        { id: 'analytics-forecasts', label: 'Proyeksi Pendapatan', path: '/analytics/forecasts', icon: 'mdi-trending-up', order: 20 },
      ],
    },
  ];

  // Combined modules for App Launcher and backward compatibility
  const modules = computed<LegacyModuleMetadata[]>(() => {
    if (catalog.value.length === 0) {
      return fallbackModules;
    }

    const result: LegacyModuleMetadata[] = [
      {
        id: 'workspace',
        name: 'Workspace',
        category: 'core',
        summary: 'Beranda operasional, ringkasan lintas modul, dan konfigurasi sistem',
        icon: 'mdi-view-dashboard-outline',
        isInstalled: true,
        edition: 'community',
        defaultPath: '/',
        navigation: workspaceNavigation,
      },
    ];

    for (const item of catalog.value) {
      const isInst = item.status === 'INSTALLED';
      const navItems = dynamicNavigation.value.filter((n: ContextualMenuItem) => n.id.startsWith(`${item.id}-`));

      result.push({
        id: item.id,
        name: item.name,
        category: item.category,
        summary: item.summary,
        icon: item.icon || 'mdi-puzzle-outline',
        isInstalled: isInst,
        edition: item.edition,
        defaultPath: navItems[0]?.path || `/${item.id}/overview`,
        navigation: navItems.length > 0 ? navItems : (fallbackModules.find((f) => f.id === item.id)?.navigation || []),
      });
    }

    return result;
  });

  const activeModule = computed(() => {
    return modules.value.find((m) => m.id === activeModuleId.value) || modules.value[0]!;
  });

  const contextualNavigation = computed(() => {
    if (activeModuleId.value === 'workspace') {
      return workspaceNavigation;
    }

    // Match navigation items starting with current active moduleId
    const prefix = `${activeModuleId.value}-`;
    const matched = dynamicNavigation.value.filter((n: ContextualMenuItem) => n.id.startsWith(prefix));
    if (matched.length > 0) {
      return matched;
    }

    return activeModule.value?.navigation || [];
  });

  function isModuleInstalled(moduleId: string): boolean {
    if (moduleId === 'workspace') return true;
    const item = catalog.value.find((c) => c.id === moduleId);
    if (item) return item.status === 'INSTALLED';
    const fallback = fallbackModules.find((f) => f.id === moduleId);
    return Boolean(fallback?.isInstalled);
  }

  function setActiveModule(moduleId: string) {
    if (moduleId === 'workspace') {
      activeModuleId.value = 'workspace';
      return;
    }
    const target = modules.value.find((m) => m.id === moduleId);
    if (target && target.isInstalled) {
      activeModuleId.value = moduleId;
      return target;
    }
    return null;
  }

  function getModuleById(moduleId: string) {
    return modules.value.find((m) => m.id === moduleId);
  }

  /**
   * Fetch full module catalog from backend
   */
  async function fetchCatalog(): Promise<void> {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        catalog.value = await res.json();
      } else {
        const body = await res.json().catch(() => null);
        error.value = body?.message || 'Gagal memuat katalog modul.';
      }
    } catch (err: any) {
      error.value = err.message || 'Koneksi ke server gagal.';
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Fetch installed modules for current tenant
   */
  async function fetchInstalled(): Promise<void> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/installed`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        installedModules.value = await res.json();
      }
    } catch {
      // safe fallback
    }
  }

  /**
   * Fetch user navigation items based on installed modules and permissions
   */
  async function fetchNavigation(): Promise<void> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/navigation`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        dynamicNavigation.value = await res.json();
      }
    } catch {
      // safe fallback
    }
  }

  /**
   * Request installation plan for a module
   */
  async function getPlan(moduleId: string): Promise<ModuleInstallationPlan | null> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/${moduleId}/plan`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        return await res.json();
      }
      const body = await res.json().catch(() => null);
      throw new Error(body?.message || 'Gagal menghitung rencana instalasi.');
    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Install a module along with its required dependencies
   */
  async function installModule(moduleId: string): Promise<{ success: boolean; message: string; installedModules?: string[] }> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/${moduleId}/install`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Gagal memasang modul.');
      }

      // Refresh all state after successful installation
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Modul ${moduleId} berhasil dipasang.`,
        installedModules: data.installedModules,
      };
    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Disable an installed module safely
   */
  async function disableModule(moduleId: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/${moduleId}/disable`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Gagal menonaktifkan modul.');
      }

      // Invalidate and close open tabs for this module
      closeTabsForModule(moduleId);

      // Refresh state
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Modul ${moduleId} berhasil dinonaktifkan.`,
      };
    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Re-enable a disabled module
   */
  async function enableModule(moduleId: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/modules/${moduleId}/enable`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Gagal mengaktifkan modul.');
      }

      // Refresh state
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Modul ${moduleId} berhasil diaktifkan.`,
      };
    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Close all tabs belonging to a deactivated module and switch to workspace home if needed
   */
  function closeTabsForModule(moduleId: string) {
    try {
      const workspaceStore = useWorkspaceStore();
      const tabsToClose = workspaceStore.tabs.filter((t) => t.moduleId === moduleId);
      for (const tab of tabsToClose) {
        workspaceStore.closeTab(tab.id);
      }
      if (activeModuleId.value === moduleId) {
        activeModuleId.value = 'workspace';
      }
    } catch {
      // safe fallback
    }
  }

  return {
    catalog,
    installedModules,
    dynamicNavigation,
    modules,
    activeModuleId,
    activeModule,
    contextualNavigation,
    isLoading,
    error,
    isModuleInstalled,
    setActiveModule,
    getModuleById,
    fetchCatalog,
    fetchInstalled,
    fetchNavigation,
    getPlan,
    installModule,
    disableModule,
    enableModule,
    closeTabsForModule,
  };
});
