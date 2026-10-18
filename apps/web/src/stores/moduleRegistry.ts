import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

export interface ContextualMenuItem {
  id: string;
  label: string;
  icon?: string;
  path: string;
  badge?: string;
  children?: ContextualMenuItem[];
}

export interface ErpModuleMetadata {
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
  const activeModuleId = ref<string>('sales');

  const modules = ref<ErpModuleMetadata[]>([
    {
      id: 'workspace',
      name: 'Workspace',
      category: 'Sistem',
      summary: 'Beranda operasional, ringkasan lintas modul, dan diagnostik sistem',
      icon: 'mdi-view-dashboard-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/',
      navigation: [
        { id: 'workspace-home', label: 'Beranda', path: '/', icon: 'mdi-home-outline' },
        { id: 'workspace-users', label: 'Pengguna', path: '/admin/users', icon: 'mdi-account-group-outline' },
        { id: 'workspace-companies', label: 'Entitas Bisnis', path: '/admin/companies', icon: 'mdi-domain' },
        { id: 'workspace-health', label: 'Diagnostik Core', path: '/system/health', icon: 'mdi-heart-pulse' },
      ],
    },
    {
      id: 'sales',
      name: 'Sales',
      category: 'Komersial',
      summary: 'Manajemen penawaran, pesanan penjualan, dan faktur pelanggan',
      icon: 'mdi-cart-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/sales/orders',
      navigation: [
        { id: 'sales-overview', label: 'Overview', path: '/sales/overview', icon: 'mdi-view-dashboard-outline' },
        { id: 'sales-quotations', label: 'Quotations', path: '/sales/quotations', icon: 'mdi-file-document-outline' },
        { id: 'sales-orders', label: 'Orders', path: '/sales/orders', icon: 'mdi-clipboard-list-outline' },
        { id: 'sales-customers', label: 'Customers', path: '/sales/customers', icon: 'mdi-account-group-outline' },
        { id: 'sales-reports', label: 'Reports', path: '/sales/reports', icon: 'mdi-chart-box-outline' },
      ],
    },
    {
      id: 'inventory',
      name: 'Inventory',
      category: 'Operasional',
      summary: 'Pelacakan stok multi-gudang, mutasi barang, dan barcode penerimaan',
      icon: 'mdi-package-variant-closed',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/inventory/overview',
      navigation: [
        { id: 'inv-overview', label: 'Overview', path: '/inventory/overview', icon: 'mdi-view-dashboard-outline' },
        { id: 'inv-products', label: 'Products', path: '/inventory/products', icon: 'mdi-barcode' },
        { id: 'inv-operations', label: 'Operations', path: '/inventory/operations', icon: 'mdi-swap-horizontal' },
        { id: 'inv-stock', label: 'Stock', path: '/inventory/stock', icon: 'mdi-warehouse' },
        { id: 'inv-reports', label: 'Reporting', path: '/inventory/reports', icon: 'mdi-chart-line' },
      ],
    },
    {
      id: 'crm',
      name: 'CRM',
      category: 'Komersial',
      summary: 'Pipeline prospek bisnis, funnel penjualan, dan log interaksi klien',
      icon: 'mdi-account-multiple-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/crm/overview',
      navigation: [
        { id: 'crm-overview', label: 'Overview', path: '/crm/overview', icon: 'mdi-view-dashboard-outline' },
        { id: 'crm-leads', label: 'Leads', path: '/crm/leads', icon: 'mdi-account-filter-outline' },
        { id: 'crm-pipeline', label: 'Pipeline', path: '/crm/pipeline', icon: 'mdi-view-column-outline' },
        { id: 'crm-customers', label: 'Customers', path: '/crm/customers', icon: 'mdi-card-account-details-outline' },
      ],
    },
    {
      id: 'purchase',
      name: 'Purchase',
      category: 'Operasional',
      summary: 'Pengadaan barang, purchase order vendor, dan tagihan masuk',
      icon: 'mdi-truck-outline',
      isInstalled: false, // Explicitly uninstalled placeholder as per spec
      edition: 'enterprise',
      defaultPath: '/purchase/overview',
      navigation: [
        { id: 'po-overview', label: 'Overview', path: '/purchase/overview' },
        { id: 'po-orders', label: 'Purchase Orders', path: '/purchase/orders' },
        { id: 'po-vendors', label: 'Vendors', path: '/purchase/vendors' },
      ],
    },
  ]);

  const activeModule = computed(() => {
    return modules.value.find((m) => m.id === activeModuleId.value) || modules.value[0]!;
  });

  const contextualNavigation = computed(() => {
    return activeModule.value.navigation;
  });

  function setActiveModule(moduleId: string) {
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

  return {
    modules,
    activeModuleId,
    activeModule,
    contextualNavigation,
    setActiveModule,
    getModuleById,
  };
});
