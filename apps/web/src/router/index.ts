import { createRouter, createWebHistory } from 'vue-router';
import SalesOrdersList from '@/modules/sales-demo/SalesOrdersList.vue';
import SalesOrderDetail from '@/modules/sales-demo/SalesOrderDetail.vue';
import SalesOverview from '@/modules/sales-demo/SalesOverview.vue';
import QuotationsList from '@/modules/sales-demo/QuotationsList.vue';
import CustomersList from '@/modules/sales-demo/CustomersList.vue';
import SalesReports from '@/modules/sales-demo/SalesReports.vue';
import InventoryOverview from '@/modules/inventory-demo/InventoryOverview.vue';
import CrmOverview from '@/modules/crm-demo/CrmOverview.vue';
import SystemHealthView from '@/views/SystemHealthView.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/sales/orders',
    },
    {
      path: '/sales/orders',
      name: 'sales-orders',
      component: SalesOrdersList,
    },
    {
      path: '/sales/orders/:id',
      name: 'sales-order-detail',
      component: SalesOrderDetail,
    },
    {
      path: '/sales/overview',
      name: 'sales-overview',
      component: SalesOverview,
    },
    {
      path: '/sales/quotations',
      name: 'sales-quotations',
      component: QuotationsList,
    },
    {
      path: '/sales/customers',
      name: 'sales-customers',
      component: CustomersList,
    },
    {
      path: '/sales/reports',
      name: 'sales-reports',
      component: SalesReports,
    },
    {
      path: '/inventory/overview',
      name: 'inventory-overview',
      component: InventoryOverview,
    },
    {
      path: '/crm/overview',
      name: 'crm-overview',
      component: CrmOverview,
    },
    {
      path: '/system/health',
      name: 'system-health',
      component: SystemHealthView,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/sales/orders',
    },
  ],
});

import { useWorkspaceStore } from '@/stores/workspace';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';

router.afterEach((to) => {
  try {
    const workspaceStore = useWorkspaceStore();
    const moduleRegistry = useModuleRegistryStore();

    if (to.name === 'sales-order-detail') {
      const id = (to.params.id as string) || 'SO-001';
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-detail',
        recordId: id,
        title: id,
        icon: 'mdi-file-document-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-orders') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'orders',
        title: 'Orders',
        icon: 'mdi-clipboard-list-outline',
        path: to.fullPath,
      });
    } else if (to.name === 'sales-overview') {
      moduleRegistry.setActiveModule('sales');
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'overview',
        title: 'Sales Overview',
        icon: 'mdi-view-dashboard-outline',
        path: to.fullPath,
      });
    }
  } catch {
    // safe guard
  }
});

export default router;
