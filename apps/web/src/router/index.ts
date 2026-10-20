import { createRouter, createWebHistory } from 'vue-router';
import WorkspaceHome from '@/views/WorkspaceHome.vue';
import LoginView from '@/views/auth/LoginView.vue';
import UserManagementView from '@/views/admin/UserManagementView.vue';
import CompanyManagementView from '@/views/admin/CompanyManagementView.vue';
import AppsCatalogView from '@/views/admin/AppsCatalogView.vue';
import SalesOverviewView from '@/views/sales/SalesOverviewView.vue';
import QuotationsListView from '@/views/sales/QuotationsListView.vue';
import SalesOrdersListView from '@/views/sales/SalesOrdersListView.vue';
import SalesOrderDetailView from '@/views/sales/SalesOrderDetailView.vue';
import SalesOrderFormView from '@/views/sales/SalesOrderFormView.vue';
import SalesReportsView from '@/views/sales/SalesReportsView.vue';
import InventoryOverview from '@/modules/inventory-demo/InventoryOverview.vue';
import CrmOverviewView from '@/views/crm/CrmOverviewView.vue';
import LeadsListView from '@/views/crm/LeadsListView.vue';
import OpportunitiesListView from '@/views/crm/OpportunitiesListView.vue';
import PipelineKanbanView from '@/views/crm/PipelineKanbanView.vue';
import ActivitiesListView from '@/views/crm/ActivitiesListView.vue';
import CrmRecordDetailView from '@/views/crm/CrmRecordDetailView.vue';
import PipelineStagesView from '@/views/crm/PipelineStagesView.vue';
import ContactsListView from '@/views/contacts/ContactsListView.vue';
import ContactDetailView from '@/views/contacts/ContactDetailView.vue';
import ProductsListView from '@/views/products/ProductsListView.vue';
import ProductDetailView from '@/views/products/ProductDetailView.vue';
import ProductCategoriesView from '@/views/products/ProductCategoriesView.vue';
import UomListView from '@/views/products/UomListView.vue';
import ContactFormView from '@/views/contacts/ContactFormView.vue';
import ProductFormView from '@/views/products/ProductFormView.vue';
import CrmRecordFormView from '@/views/crm/CrmRecordFormView.vue';
import PurchaseOverviewView from '@/views/purchase/PurchaseOverviewView.vue';
import PurchaseOrdersListView from '@/views/purchase/PurchaseOrdersListView.vue';
import PurchaseOrderDetailView from '@/views/purchase/PurchaseOrderDetailView.vue';
import PurchaseOrderFormView from '@/views/purchase/PurchaseOrderFormView.vue';
import VendorPriceListsView from '@/views/purchase/VendorPriceListsView.vue';
import PurchasePriceComparisonView from '@/views/purchase/PurchasePriceComparisonView.vue';
import AnalyticsOverview from '@/modules/analytics-demo/AnalyticsOverview.vue';
import SystemHealthView from '@/views/SystemHealthView.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { layout: 'auth', public: true },
    },
    {
      path: '/',
      name: 'workspace-home',
      component: WorkspaceHome,
    },
    {
      path: '/admin/apps',
      name: 'admin-apps',
      component: AppsCatalogView,
      meta: { permission: 'modules.read' },
    },
    {
      path: '/admin/users',
      name: 'admin-users',
      component: UserManagementView,
      meta: { permission: 'users.read' },
    },
    {
      path: '/admin/companies',
      name: 'admin-companies',
      component: CompanyManagementView,
      meta: { permission: 'companies.read' },
    },
    // Contacts Module Routes
    {
      path: '/contacts',
      name: 'contacts-list',
      component: ContactsListView,
      meta: { moduleId: 'contacts', permission: 'contacts.read' },
    },
    {
      path: '/contacts/overview',
      redirect: '/contacts',
    },
    {
      path: '/contacts/new',
      name: 'contacts-new',
      component: ContactFormView,
      meta: { moduleId: 'contacts', permission: 'contacts.create' },
    },
    {
      path: '/contacts/:id/edit',
      name: 'contacts-edit',
      component: ContactFormView,
      meta: { moduleId: 'contacts', permission: 'contacts.update' },
    },
    {
      path: '/contacts/:id',
      name: 'contacts-detail',
      component: ContactDetailView,
      meta: { moduleId: 'contacts', permission: 'contacts.read' },
    },
    // Products Module Routes
    {
      path: '/products',
      name: 'products-list',
      component: ProductsListView,
      meta: { moduleId: 'products', permission: 'products.read' },
    },
    {
      path: '/products/categories',
      name: 'products-categories',
      component: ProductCategoriesView,
      meta: { moduleId: 'products', permission: 'products.categories.manage' },
    },
    {
      path: '/products/uom',
      name: 'products-uom',
      component: UomListView,
      meta: { moduleId: 'products', permission: 'products.uom.manage' },
    },
    {
      path: '/products/new',
      name: 'products-new',
      component: ProductFormView,
      meta: { moduleId: 'products', permission: 'products.create' },
    },
    {
      path: '/products/:id/edit',
      name: 'products-edit',
      component: ProductFormView,
      meta: { moduleId: 'products', permission: 'products.update' },
    },
    {
      path: '/products/:id',
      name: 'products-detail',
      component: ProductDetailView,
      meta: { moduleId: 'products', permission: 'products.read' },
    },
    // Sales Module Routes
    {
      path: '/sales/overview',
      name: 'sales-overview',
      component: SalesOverviewView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/quotations',
      name: 'sales-quotations',
      component: QuotationsListView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/quotations/new',
      name: 'sales-quotation-new',
      component: SalesOrderFormView,
      meta: { moduleId: 'sales', permission: 'sales.create' },
    },
    {
      path: '/sales/orders',
      name: 'sales-orders',
      component: SalesOrdersListView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/orders/:id',
      name: 'sales-order-detail',
      component: SalesOrderDetailView,
      meta: { moduleId: 'sales', permission: 'sales.read' },
    },
    {
      path: '/sales/orders/:id/edit',
      name: 'sales-order-edit',
      component: SalesOrderFormView,
      meta: { moduleId: 'sales', permission: 'sales.update' },
    },
    {
      path: '/sales/customers',
      redirect: '/contacts?filter=customer',
    },
    {
      path: '/sales/reports',
      name: 'sales-reports',
      component: SalesReportsView,
      meta: { moduleId: 'sales', permission: 'sales.reports.read' },
    },
    // Inventory Module Routes
    {
      path: '/inventory/overview',
      name: 'inventory-overview',
      component: InventoryOverview,
      meta: { moduleId: 'inventory' },
    },
    {
      path: '/inventory/products',
      name: 'inventory-products',
      component: InventoryOverview,
      meta: { moduleId: 'inventory' },
    },
    {
      path: '/inventory/stock',
      name: 'inventory-stock',
      component: InventoryOverview,
      meta: { moduleId: 'inventory' },
    },
    // CRM Module Routes
    {
      path: '/crm/overview',
      name: 'crm-overview',
      component: CrmOverviewView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/leads',
      name: 'crm-leads',
      component: LeadsListView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/leads/new',
      name: 'crm-lead-new',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.create' },
    },
    {
      path: '/crm/leads/:id/edit',
      name: 'crm-lead-edit',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.update' },
    },
    {
      path: '/crm/leads/:id',
      name: 'crm-lead-detail',
      component: CrmRecordDetailView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/pipeline',
      name: 'crm-pipeline',
      component: PipelineKanbanView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/opportunities',
      name: 'crm-opportunities',
      component: OpportunitiesListView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/opportunities/new',
      name: 'crm-opportunity-new',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.create' },
    },
    {
      path: '/crm/opportunities/:id/edit',
      name: 'crm-opportunity-edit',
      component: CrmRecordFormView,
      meta: { moduleId: 'crm', permission: 'crm.update' },
    },
    {
      path: '/crm/opportunities/:id',
      name: 'crm-opportunity-detail',
      component: CrmRecordDetailView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/activities',
      name: 'crm-activities',
      component: ActivitiesListView,
      meta: { moduleId: 'crm', permission: 'crm.read' },
    },
    {
      path: '/crm/reporting',
      name: 'crm-reporting',
      component: CrmOverviewView,
      meta: { moduleId: 'crm', permission: 'crm.reports.read' },
    },
    {
      path: '/crm/stages',
      name: 'crm-stages',
      component: PipelineStagesView,
      meta: { moduleId: 'crm', permission: 'crm.stages.manage' },
    },
    // Purchase Module Routes (Phase 9)
    {
      path: '/purchase/overview',
      name: 'purchase-overview',
      component: PurchaseOverviewView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/rfqs',
      name: 'purchase-rfqs',
      component: PurchaseOrdersListView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/rfq',
      redirect: '/purchase/rfqs',
    },
    {
      path: '/purchase/orders',
      name: 'purchase-orders',
      component: PurchaseOrdersListView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/orders/new',
      name: 'purchase-order-new',
      component: PurchaseOrderFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.create' },
    },
    {
      path: '/purchase/orders/:id/edit',
      name: 'purchase-order-edit',
      component: PurchaseOrderFormView,
      meta: { moduleId: 'purchase', permission: 'purchase.update' },
    },
    {
      path: '/purchase/orders/:id',
      name: 'purchase-order-detail',
      component: PurchaseOrderDetailView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/pricelists',
      name: 'purchase-pricelists',
      component: VendorPriceListsView,
      meta: { moduleId: 'purchase', permission: 'purchase.pricelists.manage' },
    },
    {
      path: '/purchase/comparison/:groupId?',
      name: 'purchase-comparison',
      component: PurchasePriceComparisonView,
      meta: { moduleId: 'purchase', permission: 'purchase.read' },
    },
    {
      path: '/purchase/vendors',
      redirect: '/contacts?filter=vendor',
    },
    {
      path: '/purchase/reports',
      redirect: '/purchase/overview',
    },
    // Advanced Analytics Module Routes
    {
      path: '/analytics/overview',
      name: 'analytics-overview',
      component: AnalyticsOverview,
      meta: { moduleId: 'analytics' },
    },
    {
      path: '/analytics/forecasts',
      name: 'analytics-forecasts',
      component: AnalyticsOverview,
      meta: { moduleId: 'analytics' },
    },
    {
      path: '/system/health',
      name: 'system-health',
      component: SystemHealthView,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();
  const moduleRegistry = useModuleRegistryStore();

  if (!authStore.isInitialized) {
    await authStore.fetchMe();
  }

  const isPublic = to.meta.public === true;

  if (isPublic) {
    if (authStore.isAuthenticated) {
      const redirectPath = (to.query.redirect as string) || '/';
      return redirectPath;
    }
    return true;
  }

  if (!authStore.isAuthenticated) {
    return {
      path: '/login',
      query: { redirect: to.fullPath },
    };
  }

  // Permission verification
  const requiredPermission = to.meta.permission as string | undefined;
  if (requiredPermission && !authStore.hasPermission(requiredPermission)) {
    return '/';
  }

  // Module installation state verification
  const targetModuleId = to.meta.moduleId as string | undefined;
  if (targetModuleId) {
    // If catalog is not loaded yet, fetch it
    if (moduleRegistry.catalog.length === 0) {
      await moduleRegistry.fetchCatalog();
    }
    if (!moduleRegistry.isModuleInstalled(targetModuleId)) {
      return '/';
    }
  }

  return true;
});

router.afterEach((to) => {
  try {
    const workspaceStore = useWorkspaceStore();
    const moduleRegistry = useModuleRegistryStore();

    if (to.name === 'workspace-home' || to.path === '/') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'home',
        title: 'Beranda',
        icon: 'mdi-home-outline',
        path: '/',
        closable: false,
      });
    } else if (to.name === 'admin-apps') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-apps',
        title: 'Apps Catalog',
        icon: 'mdi-apps',
        path: to.fullPath,
      });
    } else if (to.name === 'admin-users') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-users',
        title: 'Manajemen Pengguna',
        icon: 'mdi-account-group-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'admin-companies') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'admin-companies',
        title: 'Manajemen Entitas',
        icon: 'mdi-domain',
        path: to.fullPath,
      });
    } else if (to.name === 'contacts-list') {
      moduleRegistry.setActiveModule('contacts');
      const filter = to.query.filter;
      const tabTitle = filter === 'customer' ? 'Pelanggan' : filter === 'vendor' ? 'Vendor' : 'Semua Kontak';
      const tabViewId = filter === 'customer' ? 'customers' : filter === 'vendor' ? 'vendors' : 'all';
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: tabViewId,
        title: tabTitle,
        icon: 'mdi-card-account-phone-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'contacts-new') {
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-new',
        title: 'Kontak Baru',
        icon: 'mdi-account-plus-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'contacts-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-edit',
        recordId: id,
        title: 'Edit Kontak',
        icon: 'mdi-account-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'contacts-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('contacts');
      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-detail',
        recordId: id,
        title: 'Detail Kontak',
        icon: 'mdi-card-account-phone-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'products-list') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'all',
        title: 'Semua Produk',
        icon: 'mdi-package-variant-closed',
        path: to.fullPath,
      });
    } else if (to.name === 'products-new') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-new',
        title: 'Produk Baru',
        icon: 'mdi-plus-box-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'products-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-edit',
        recordId: id,
        title: 'Edit Produk',
        icon: 'mdi-pencil-box-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'products-categories') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'categories',
        title: 'Kategori Produk',
        icon: 'mdi-shape-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'products-uom') {
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'uom',
        title: 'Satuan Ukuran (UoM)',
        icon: 'mdi-scale-balance',
        path: to.fullPath,
      });
    } else if (to.name === 'products-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('products');
      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-detail',
        recordId: id,
        title: 'Detail Produk',
        icon: 'mdi-package-variant-closed',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-order-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-detail',
        recordId: id,
        title: id ? `Pesanan: ${id}` : 'Detail Dokumen',
        icon: 'mdi-file-document-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-order-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-edit',
        recordId: id,
        title: `Edit Pesanan`,
        icon: 'mdi-file-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-quotation-new') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'quotation-new',
        title: 'Penawaran Baru',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'sales-orders') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'orders',
        title: 'Pesanan Penjualan',
        icon: 'mdi-clipboard-list-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-overview') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'overview',
        title: 'Ikhtisar Penjualan',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-quotations') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'quotations',
        title: 'Penawaran Harga',
        icon: 'mdi-file-document-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-reports') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'reports',
        title: 'Laporan Penjualan',
        icon: 'mdi-chart-box-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'inventory-overview' || to.name === 'inventory-products' || to.name === 'inventory-stock') {
      moduleRegistry.setActiveModule('inventory');
      workspaceStore.openTab({
        moduleId: 'inventory',
        viewId: 'overview',
        title: 'Inventory Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-overview') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'overview',
        title: 'CRM Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-leads') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'leads',
        title: 'Leads & Prospek',
        icon: 'mdi-account-filter-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-lead-new') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-new',
        title: 'Lead Baru',
        icon: 'mdi-account-plus-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-lead-edit') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-edit',
        title: 'Edit Lead',
        icon: 'mdi-account-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-lead-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'lead-detail',
        recordId: id,
        title: 'Detail Lead',
        icon: 'mdi-account-filter-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-pipeline') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'pipeline',
        title: 'Pipeline Penjualan',
        icon: 'mdi-view-column-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-opportunities') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunities',
        title: 'Daftar Peluang',
        icon: 'mdi-handshake-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-opportunity-new') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-new',
        title: 'Peluang Baru',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-opportunity-edit') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-edit',
        title: 'Edit Peluang',
        icon: 'mdi-pencil-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-opportunity-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'opportunity-detail',
        recordId: id,
        title: 'Detail Peluang',
        icon: 'mdi-handshake-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'crm-activities') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'activities',
        title: 'Aktivitas CRM',
        icon: 'mdi-calendar-check-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'crm-stages') {
      moduleRegistry.setActiveModule('crm');
      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: 'stages',
        title: 'Tahap Pipeline',
        icon: 'mdi-tune-variant',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-overview') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'overview',
        title: 'Ikhtisar Pengadaan',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-rfqs') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'rfqs',
        title: 'Permintaan Penawaran (RFQ)',
        icon: 'mdi-file-document-edit-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-orders') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'orders',
        title: 'Pesanan Pembelian (PO)',
        icon: 'mdi-clipboard-check-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-order-new') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-new',
        title: 'Dokumen Pengadaan Baru',
        icon: 'mdi-plus-circle-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-order-edit') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-edit',
        recordId: id,
        title: 'Edit Pengadaan',
        icon: 'mdi-file-edit-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-order-detail') {
      const id = (to.params.id as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: id,
        title: id ? `Pengadaan: ${id}` : 'Detail Pengadaan',
        icon: 'mdi-truck-outline',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'purchase-pricelists') {
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'pricelists',
        title: 'Daftar Harga Vendor',
        icon: 'mdi-tag-multiple-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'purchase-comparison') {
      const groupId = (to.params.groupId as string) || '';
      moduleRegistry.setActiveModule('purchase');
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'comparison',
        recordId: groupId,
        title: 'Bandingkan Harga Vendor',
        icon: 'mdi-scale-balance',
        path: to.fullPath,
        closable: true,
      });
    } else if (to.name === 'analytics-overview' || to.name === 'analytics-forecasts') {
      moduleRegistry.setActiveModule('analytics');
      workspaceStore.openTab({
        moduleId: 'analytics',
        viewId: 'overview',
        title: 'Analytics Overview',
        icon: 'mdi-chart-areaspline',
        path: to.fullPath,
      });
    } else if (to.name === 'system-health') {
      moduleRegistry.setActiveModule('workspace');
      workspaceStore.openTab({
        moduleId: 'workspace',
        viewId: 'health',
        title: 'Diagnostik Core',
        icon: 'mdi-heart-pulse',
        path: to.fullPath,
      });
    }
  } catch {
    // safe guard
  }
});

export default router;
