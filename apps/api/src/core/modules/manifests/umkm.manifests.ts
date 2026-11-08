import { ModuleManifest } from '@nusa-erp/core-manifest';

/**
 * Phase 14 optional UMKM business applications. None is installed by bootstrap: a tenant enables what it
 * needs from the module registry. Each extends existing modules instead of duplicating their data.
 */

export const retailManifest: ModuleManifest = {
  id: 'retail',
  name: 'Retail',
  version: '1.0.0',
  summary: 'Retail catalog, product variants, pricelists and barcode lookup for stores',
  description: 'Pricelists with deterministic priority, applied automatically by POS, and a variant catalog with stock and current prices.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 90,
  isCore: false,
  dependencies: ['products', 'inventory', 'pos'],
  capabilities: ['retail.catalog', 'retail.pricelists'],
  icon: 'mdi-shopping-outline',
  color: '#79A88B',
  permissions: [
    { code: 'retail.read', name: 'View Retail', description: 'View the retail catalog and pricelists', category: 'Retail' },
    { code: 'retail.pricelists.manage', name: 'Manage Pricelists', description: 'Create and edit pricelists', category: 'Retail' },
  ],
  navigation: [
    { id: 'retail-catalog', label: 'Catalog', icon: 'mdi-view-grid-outline', path: '/retail/catalog', order: 10, permissions: ['retail.read'] },
    { id: 'retail-variants', label: 'Product Variants', icon: 'mdi-shape-outline', path: '/retail/templates', order: 20, permissions: ['retail.read'] },
    { id: 'retail-pricelists', label: 'Pricelists', icon: 'mdi-tag-multiple-outline', path: '/retail/price-lists', order: 30, permissions: ['retail.read'] },
  ],
};

export const restaurantManifest: ModuleManifest = {
  id: 'restaurant',
  name: 'Restaurant',
  version: '1.0.0',
  summary: 'Tables, dine-in/takeaway orders, kitchen tickets and payment through POS',
  description: 'Restaurant orders are sent to the kitchen as tickets and paid at the POS register. Stock is reduced only through POS for goods-type menu items; recipes and raw materials are not supported yet.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 91,
  isCore: false,
  dependencies: ['pos', 'products'],
  // The bill posts through the same ledger the POS uses
  optionalDependencies: ['invoicing'],
  capabilities: ['restaurant.tables', 'restaurant.orders', 'restaurant.kitchen'],
  icon: 'mdi-silverware-fork-knife',
  color: '#79A88B',
  permissions: [
    { code: 'restaurant.read', name: 'View Restaurant', description: 'View tables, orders and kitchen tickets', category: 'Restaurant' },
    { code: 'restaurant.orders.manage', name: 'Manage Restaurant Orders', description: 'Create orders, send them to the kitchen and charge them', category: 'Restaurant' },
    { code: 'restaurant.kitchen', name: 'Kitchen Display', description: 'Update the preparation status of kitchen tickets', category: 'Restaurant' },
    { code: 'restaurant.config.manage', name: 'Manage Tables & Areas', description: 'Configure dining areas and tables', category: 'Restaurant' },
  ],
  navigation: [
    { id: 'restaurant-floor', label: 'Tables', icon: 'mdi-table-furniture', path: '/restaurant/floor', order: 10, permissions: ['restaurant.read'] },
    { id: 'restaurant-orders', label: 'Orders', icon: 'mdi-receipt-text-outline', path: '/restaurant/orders', order: 20, permissions: ['restaurant.read'] },
    { id: 'restaurant-kitchen', label: 'Kitchen', icon: 'mdi-chef-hat', path: '/restaurant/kitchen', order: 30, permissions: ['restaurant.read'] },
    { id: 'restaurant-configuration', label: 'Configuration', icon: 'mdi-cog-outline', path: '/restaurant/configuration', order: 40, permissions: ['restaurant.read'] },
  ],
};

export const garmentManifest: ModuleManifest = {
  id: 'garment',
  name: 'Garment',
  version: '1.0.0',
  summary: 'Garment models, size matrix, garment orders and production work orders',
  description: 'A size × color matrix on top of product variants to create sales quotations, plus production work orders. Production progress is operational tracking only: no stock is posted for materials or finished goods.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'operations',
  sequence: 92,
  isCore: false,
  dependencies: ['products', 'sales', 'inventory'],
  // The production cost reads the ledger
  optionalDependencies: ['invoicing'],
  capabilities: ['garment.models', 'garment.matrix', 'garment.production'],
  icon: 'mdi-tshirt-crew-outline',
  color: '#79A88B',
  permissions: [
    { code: 'garment.read', name: 'View Garment', description: 'View models and production work orders', category: 'Garment' },
    { code: 'garment.models.manage', name: 'Manage Garment Models', description: 'Create garment models', category: 'Garment' },
    { code: 'garment.orders.create', name: 'Create Matrix Orders', description: 'Create sales quotations from the size matrix', category: 'Garment' },
    { code: 'garment.production.manage', name: 'Manage Production', description: 'Create and update production work orders', category: 'Garment' },
  ],
  navigation: [
    { id: 'garment-models', label: 'Models', icon: 'mdi-tshirt-crew-outline', path: '/garment/models', order: 10, permissions: ['garment.read'] },
    { id: 'garment-work-orders', label: 'Production', icon: 'mdi-factory', path: '/garment/work-orders', order: 20, permissions: ['garment.read'] },
  ],
};

export const serviceProjectsManifest: ModuleManifest = {
  id: 'service-projects',
  name: 'Service Projects',
  version: '1.0.0',
  summary: 'Customer projects, tasks, milestones and timesheets',
  description: 'Service projects with tasks (list/kanban), milestones and time tracking with approval. Related quotations and invoices are read from the linked sales order; timesheets are not invoiced automatically.',
  author: 'Nusa ERP Services Team',
  edition: 'community',
  category: 'operations',
  sequence: 93,
  isCore: false,
  dependencies: ['contacts'],
  capabilities: ['projects.tasks', 'projects.milestones', 'projects.timesheets'],
  icon: 'mdi-briefcase-check-outline',
  color: '#79A88B',
  permissions: [
    { code: 'projects.read', name: 'View Projects', description: 'View projects, tasks and timesheets', category: 'Projects' },
    { code: 'projects.manage', name: 'Manage Projects', description: 'Create projects, milestones and tasks', category: 'Projects' },
    { code: 'projects.tasks.update', name: 'Update Tasks', description: 'Change task status and content', category: 'Projects' },
    { code: 'projects.time.log', name: 'Log Time', description: 'Log your own timesheets', category: 'Projects' },
    { code: 'projects.time.approve', name: 'Approve Timesheets', description: 'Approve or reject timesheets', category: 'Projects' },
  ],
  navigation: [
    { id: 'projects-list', label: 'Projects', icon: 'mdi-briefcase-outline', path: '/projects', order: 10, permissions: ['projects.read'] },
    { id: 'projects-tasks', label: 'My Tasks', icon: 'mdi-checkbox-marked-circle-outline', path: '/projects/tasks', order: 20, permissions: ['projects.read'] },
    { id: 'projects-timesheets', label: 'Timesheets', icon: 'mdi-timer-outline', path: '/projects/timesheets', order: 30, permissions: ['projects.read'] },
  ],
};
