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
    { id: 'workspace-home', label: 'Home', path: '/', icon: 'mdi-home-outline', order: 10 },
    { id: 'workspace-apps', label: 'Apps Catalog', path: '/admin/apps', icon: 'mdi-apps', order: 15, permissions: ['modules.read'] },
    { id: 'workspace-users', label: 'Users', path: '/admin/users', icon: 'mdi-account-group-outline', order: 20, permissions: ['users.read'] },
    { id: 'workspace-companies', label: 'Companies', path: '/admin/companies', icon: 'mdi-domain', order: 30, permissions: ['companies.read'] },
    { id: 'workspace-license', label: 'License', path: '/admin/license', icon: 'mdi-license', order: 35, permissions: ['licensing.read'] },
    { id: 'workspace-health', label: 'System Status', path: '/system/health', icon: 'mdi-heart-pulse', order: 40 },
  ];

  // Hardcoded fallback modules if API is temporarily unavailable
  const fallbackModules: LegacyModuleMetadata[] = [
    {
      id: 'workspace',
      name: 'Workspace',
      category: 'core',
      summary: 'Operational home, cross-module overview and system configuration',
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
      summary: 'Central directory of customers, business partners and vendors',
      icon: 'mdi-card-account-phone-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/contacts',
      navigation: [
        {
          id: 'contacts-directory',
          label: 'Contacts',
          path: '/contacts',
          icon: 'mdi-card-account-phone-outline',
          order: 10,
          permissions: ['contacts.read'],
        },
        {
          id: 'contacts-configuration',
          label: 'Configuration',
          path: '/contacts/tags',
          icon: 'mdi-cog-outline',
          order: 20,
          permissions: ['contacts.create'],
          children: [
            {
              id: 'contacts-tags',
              label: 'Contact Tags',
              path: '/contacts/tags',
              icon: 'mdi-tag-multiple-outline',
              order: 10,
              permissions: ['contacts.create'],
            },
          ],
        },
      ],
    },
    {
      id: 'products',
      name: 'Products',
      category: 'operations',
      summary: 'Product master catalog, hierarchical categories and unit of measure conversion',
      icon: 'mdi-package-variant-closed',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/products',
      navigation: [
        { id: 'products-all', label: 'All Products', path: '/products', icon: 'mdi-package-variant-closed', order: 10, permissions: ['products.read'] },
        { id: 'products-categories', label: 'Product Categories', path: '/products/categories', icon: 'mdi-shape-outline', order: 20, permissions: ['products.categories.manage'] },
        { id: 'products-uom', label: 'Units of Measure', path: '/products/uom', icon: 'mdi-scale-balance', order: 30, permissions: ['products.uom.manage'] },
      ],
    },
    {
      id: 'sales',
      name: 'Sales',
      category: 'sales',
      summary: 'Quotations, sales orders and customer invoices',
      icon: 'mdi-cart-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/sales/quotations',
      navigation: [
        {
          id: 'sales-orders-group',
          label: 'Orders',
          icon: 'mdi-cart-outline',
          path: '/sales/quotations',
          order: 10,
          permissions: ['sales.read'],
          children: [
            { id: 'sales-quotations', label: 'Quotations', path: '/sales/quotations', icon: 'mdi-file-document-outline', order: 10, permissions: ['sales.read'] },
            { id: 'sales-orders', label: 'Sales Orders', path: '/sales/orders', icon: 'mdi-clipboard-list-outline', order: 20, permissions: ['sales.read'] },
            { id: 'sales-subscriptions', label: 'Subscriptions', path: '/sales/subscriptions', icon: 'mdi-autorenew', order: 22, permissions: ['sales.read'] },
            { id: 'sales-teams-orders', label: 'Sales Teams', path: '/sales/teams', icon: 'mdi-account-group-outline', order: 25, permissions: ['sales.read'] },
            { id: 'sales-customers', label: 'Customers', path: '/sales/customers', icon: 'mdi-account-box-multiple-outline', order: 30, permissions: ['sales.read'] },
          ],
        },
        {
          id: 'sales-to-invoice-group',
          label: 'To Invoice',
          icon: 'mdi-receipt-text-outline',
          path: '/sales/orders/to-invoice',
          order: 20,
          permissions: ['sales.read'],
          children: [
            { id: 'sales-orders-to-invoice', label: 'Orders to Invoice', path: '/sales/orders/to-invoice', icon: 'mdi-receipt-text-outline', order: 10, permissions: ['sales.read'] },
            { id: 'sales-orders-upsell', label: 'Orders to Upsell', path: '/sales/orders/upsell', icon: 'mdi-trending-up', order: 20, permissions: ['sales.read'] },
          ],
        },
        {
          id: 'sales-products-group',
          label: 'Products',
          icon: 'mdi-package-variant-closed',
          path: '/products',
          order: 30,
          permissions: ['products.read'],
          children: [
            { id: 'sales-products', label: 'Products', path: '/products', icon: 'mdi-package-variant-closed', order: 10, permissions: ['products.read'] },
            { id: 'sales-product-variants', label: 'Product Variants', path: '/products/templates', icon: 'mdi-shape-plus-outline', order: 20, permissions: ['products.read'] },
            { id: 'sales-pricelists', label: 'Price Lists', path: '/retail/price-lists', icon: 'mdi-tag-outline', order: 30, permissions: ['sales.read'] },
            { id: 'sales-discount-loyalty', label: 'Discount & Loyalty', path: '/sales/discount-loyalty', icon: 'mdi-ticket-percent-outline', order: 40, permissions: ['sales.read'] },
          ],
        },
        {
          id: 'sales-reporting-group',
          label: 'Reporting',
          icon: 'mdi-chart-line',
          path: '/sales/reports/sales',
          order: 40,
          permissions: ['sales.reports.read'],
          children: [
            { id: 'sales-report-sales', label: 'Sales', path: '/sales/reports/sales', icon: 'mdi-chart-line', order: 10, permissions: ['sales.reports.read'] },
            { id: 'sales-report-salespersons', label: 'Salespersons', path: '/sales/reports/salespersons', icon: 'mdi-account-tie', order: 20, permissions: ['sales.reports.read'] },
            { id: 'sales-report-products', label: 'Products', path: '/sales/reports/products', icon: 'mdi-package-variant', order: 30, permissions: ['sales.reports.read'] },
            { id: 'sales-report-customers', label: 'Customers', path: '/sales/reports/customers', icon: 'mdi-account-group', order: 40, permissions: ['sales.reports.read'] },
          ],
        },
        {
          id: 'sales-configuration-group',
          label: 'Configuration',
          icon: 'mdi-cog-outline',
          path: '/sales/teams',
          order: 50,
          permissions: ['sales.manage'],
          children: [
            { id: 'sales-teams', label: 'Sales Teams', path: '/sales/teams', icon: 'mdi-account-group-outline', order: 10, permissions: ['sales.manage'] },
            { id: 'sales-tags', label: 'Tags', path: '/sales/tags', icon: 'mdi-tag-multiple-outline', order: 20, permissions: ['sales.manage'] },
            { id: 'sales-quotation-templates', label: 'Quotation Templates', path: '/sales/quotation-templates', icon: 'mdi-file-document-edit-outline', order: 25, permissions: ['sales.manage'] },
            { id: 'sales-subscription-plans', label: 'Subscription Plans', path: '/sales/subscription-plans', icon: 'mdi-calendar-sync-outline', order: 26, permissions: ['sales.manage'] },
            { id: 'sales-subscription-close-reasons', label: 'Subscription Close Reasons', path: '/sales/subscription-close-reasons', icon: 'mdi-close-octagon-outline', order: 27, permissions: ['sales.manage'] },
            { id: 'sales-payment-terms', label: 'Payment Terms', path: '/invoicing/payment-terms', icon: 'mdi-calendar-clock-outline', order: 30, permissions: ['sales.manage'] },
            { id: 'sales-activity-types', label: 'Activity Types', path: '/sales/activity-types', icon: 'mdi-format-list-checks', order: 35, permissions: ['sales.manage'] },
          ],
        },
      ],
    },
    {
      id: 'crm',
      name: 'CRM',
      category: 'sales',
      summary: 'Lead pipeline, sales funnel and customer interaction log',
      icon: 'mdi-account-multiple-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/crm/overview',
      navigation: [
        { id: 'crm-overview', label: 'Overview', path: '/crm/overview', icon: 'mdi-view-dashboard-outline', order: 10 },
        {
          id: 'crm-sales-group',
          label: 'Sales',
          icon: 'mdi-briefcase-outline',
          path: '/crm/pipeline',
          order: 20,
          children: [
            { id: 'crm-pipeline', label: 'Pipeline', path: '/crm/pipeline', icon: 'mdi-view-column-outline', order: 10 },
            { id: 'crm-leads', label: 'Leads', path: '/crm/leads', icon: 'mdi-account-filter-outline', order: 20 },
            { id: 'crm-opportunities', label: 'Opportunities', path: '/crm/opportunities', icon: 'mdi-handshake-outline', order: 30 },
          ],
        },
        { id: 'crm-activities', label: 'My Activities', path: '/crm/activities', icon: 'mdi-clock-check-outline', order: 30 },
        {
          id: 'crm-configuration-group',
          label: 'Configuration',
          icon: 'mdi-cog-outline',
          path: '/crm/teams',
          order: 40,
          children: [
            { id: 'crm-teams', label: 'Sales Teams', path: '/crm/teams', icon: 'mdi-account-group-outline', order: 10 },
            { id: 'crm-stages', label: 'Pipeline Stages', path: '/crm/stages', icon: 'mdi-reorder-horizontal', order: 20 },
            { id: 'crm-tags', label: 'Tags', path: '/crm/tags', icon: 'mdi-tag-multiple-outline', order: 30 },
            { id: 'crm-lost-reasons', label: 'Lost Reasons', path: '/crm/lost-reasons', icon: 'mdi-close-octagon-outline', order: 40 },
            { id: 'crm-utm', label: 'UTM Campaigns', path: '/crm/utm', icon: 'mdi-bullhorn-outline', order: 50 },
            { id: 'crm-activity-types', label: 'Activity Types', path: '/crm/activity-types', icon: 'mdi-format-list-checks', order: 60 },
          ],
        },
      ],
    },
    {
      id: 'purchase',
      name: 'Purchase',
      category: 'operations',
      summary: 'Procurement, vendor purchase orders, reference pricelists and RFQs',
      icon: 'mdi-truck-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/purchase/overview',
      navigation: [
        { id: 'purchase-overview', label: 'Overview', path: '/purchase/overview', icon: 'mdi-view-dashboard-outline', order: 10, permissions: ['purchase.read'] },
        { id: 'purchase-rfqs', label: 'Requests for Quotation', path: '/purchase/rfqs', icon: 'mdi-file-document-edit-outline', order: 20, permissions: ['purchase.read'] },
        { id: 'purchase-orders', label: 'Purchase Orders', path: '/purchase/orders', icon: 'mdi-clipboard-check-outline', order: 30, permissions: ['purchase.read'] },
        { id: 'purchase-vendors', label: 'Vendors', path: '/contacts?filter=vendor', icon: 'mdi-domain', order: 40, permissions: ['contacts.read'] },
        { id: 'purchase-pricelists', label: 'Vendor Pricelists', path: '/purchase/pricelists', icon: 'mdi-tag-multiple-outline', order: 50, permissions: ['purchase.read'] },
        { id: 'purchase-comparison', label: 'Price Comparison', path: '/purchase/comparison', icon: 'mdi-scale-balance', order: 60, permissions: ['purchase.read'] },
      ],
    },
    {
      id: 'inventory',
      name: 'Inventory',
      category: 'operations',
      summary: 'Warehouses, locations, receipts, deliveries, internal transfers and inventory adjustments',
      icon: 'mdi-warehouse',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/inventory/overview',
      navigation: [
        { id: 'inventory-overview', label: 'Overview', path: '/inventory/overview', icon: 'mdi-view-dashboard-outline', order: 10 },
        {
          id: 'inventory-operations-group',
          label: 'Operations',
          icon: 'mdi-swap-horizontal',
          path: '/inventory/operations',
          order: 20,
          children: [
            { id: 'inventory-operations', label: 'All Operations', path: '/inventory/operations', icon: 'mdi-swap-horizontal', order: 10 },
            { id: 'inventory-receipts', label: 'Receipts', path: '/inventory/receipts', icon: 'mdi-tray-arrow-down', order: 20 },
            { id: 'inventory-deliveries', label: 'Deliveries', path: '/inventory/deliveries', icon: 'mdi-truck-delivery-outline', order: 30 },
            { id: 'inventory-transfers', label: 'Internal Transfers', path: '/inventory/transfers', icon: 'mdi-transfer', order: 40 },
            { id: 'inventory-adjustments', label: 'Adjustments', path: '/inventory/adjustments', icon: 'mdi-scale-balance', order: 50 },
          ],
        },
        { id: 'inventory-products', label: 'Stock on Hand', path: '/inventory/products', icon: 'mdi-package-variant-closed', order: 30 },
        { id: 'inventory-movements', label: 'Stock Moves', path: '/inventory/movements', icon: 'mdi-history', order: 40 },
        { id: 'inventory-lots', label: 'Lots & Serials', path: '/inventory/lots', icon: 'mdi-barcode-scan', order: 42 },
        { id: 'inventory-replenishment', label: 'Replenishment', path: '/inventory/replenishment', icon: 'mdi-cart-arrow-down', order: 44 },
        { id: 'inventory-reordering-rules', label: 'Reordering Rules', path: '/inventory/reordering-rules', icon: 'mdi-repeat', order: 46 },
        { id: 'inventory-scraps', label: 'Scrap Orders', path: '/inventory/scraps', icon: 'mdi-delete-alert', order: 48 },
        {
          id: 'inventory-reporting-group',
          label: 'Reporting',
          icon: 'mdi-chart-box-outline',
          path: '/inventory/reports/moves',
          order: 49,
          children: [
            { id: 'inventory-moves-analysis', label: 'Moves Analysis', path: '/inventory/reports/moves', icon: 'mdi-chart-timeline-variant', order: 10 },
            { id: 'inventory-valuation-report', label: 'Stock Valuation', path: '/inventory/valuation', icon: 'mdi-calculator-variant-outline', order: 20 },
          ],
        },
        {
          id: 'inventory-configuration-group',
          label: 'Configuration',
          icon: 'mdi-cog-outline',
          path: '/inventory/warehouses',
          order: 50,
          children: [
            { id: 'inventory-warehouses', label: 'Warehouses', path: '/inventory/warehouses', icon: 'mdi-warehouse', order: 10 },
            { id: 'inventory-locations', label: 'Locations', path: '/inventory/locations', icon: 'mdi-map-marker-radius-outline', order: 20 },
          ],
        },
      ],
    },
    {
      id: 'invoicing',
      name: 'Invoicing',
      category: 'finance',
      summary: 'Customer invoices, payments, e-Faktur and commercial tax configuration',
      icon: 'mdi-receipt-text-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/invoicing/invoices',
      navigation: [
        { id: 'invoicing-invoices', label: 'Invoices', path: '/invoicing/invoices', icon: 'mdi-receipt-text-outline', order: 10 },
        { id: 'invoicing-payments', label: 'Payments', path: '/invoicing/payments', icon: 'mdi-cash-check', order: 20 },
        { id: 'invoicing-payment-terms', label: 'Payment Terms', path: '/invoicing/payment-terms', icon: 'mdi-calendar-clock-outline', order: 30 },
        { id: 'invoicing-tax-codes', label: 'Taxes', path: '/invoicing/tax-codes', icon: 'mdi-percent-outline', order: 40 },
        { id: 'invoicing-efaktur', label: 'E-Faktur', path: '/invoicing/efaktur', icon: 'mdi-file-certificate-outline', order: 50 },
      ],
    },
    {
      id: 'accounting',
      name: 'Accounting',
      category: 'finance',
      summary: 'General ledger, journal entries, chart of accounts and financial statements',
      icon: 'mdi-book-open-page-variant-outline',
      isInstalled: true,
      edition: 'community',
      defaultPath: '/accounting/entries',
      navigation: [
        { id: 'accounting-entries', label: 'Journal Entries', path: '/accounting/entries', icon: 'mdi-book-plus-outline', order: 10 },
        { id: 'accounting-accounts', label: 'Chart of Accounts', path: '/accounting/accounts', icon: 'mdi-format-list-bulleted-type', order: 20 },
        { id: 'accounting-ledger', label: 'General Ledger', path: '/accounting/ledger', icon: 'mdi-ledger', order: 30 },
        { id: 'accounting-balance-sheet', label: 'Balance Sheet', path: '/accounting/reports/balance-sheet', icon: 'mdi-scale-balance', order: 40 },
        { id: 'accounting-profit-loss', label: 'Profit & Loss', path: '/accounting/reports/profit-loss', icon: 'mdi-finance', order: 50 },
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
        summary: 'Operational home, cross-module overview and system configuration',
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
        error.value = body?.message || 'Could not load the module catalog.';
      }
    } catch (err: any) {
      error.value = err.message || 'Could not connect to the server.';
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
      throw new Error(body?.message || 'Could not compute the installation plan.');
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
        throw new Error(data.message || 'Could not install the module.');
      }

      // Refresh all state after successful installation
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Module ${moduleId} installed.`,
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
        throw new Error(data.message || 'Could not disable the module.');
      }

      // Invalidate and close open tabs for this module
      closeTabsForModule(moduleId);

      // Refresh state
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Module ${moduleId} disabled.`,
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
        throw new Error(data.message || 'Could not enable the module.');
      }

      // Refresh state
      await Promise.all([fetchCatalog(), fetchInstalled(), fetchNavigation()]);

      return {
        success: true,
        message: data.message || `Module ${moduleId} enabled.`,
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
