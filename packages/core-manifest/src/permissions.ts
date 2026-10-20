export interface PermissionDefinition {
  code: string;
  name: string;
  description: string;
  category?: string;
}

export const CORE_PERMISSIONS = {
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  COMPANIES_READ: 'companies.read',
  COMPANIES_MANAGE: 'companies.manage',
  ROLES_READ: 'roles.read',
  ROLES_MANAGE: 'roles.manage',
  MODULES_READ: 'modules.read',
  MODULES_MANAGE: 'modules.manage',
  CONTACTS_READ: 'contacts.read',
  CONTACTS_CREATE: 'contacts.create',
  CONTACTS_UPDATE: 'contacts.update',
  CONTACTS_ARCHIVE: 'contacts.archive',
  PRODUCTS_READ: 'products.read',
  PRODUCTS_CREATE: 'products.create',
  PRODUCTS_UPDATE: 'products.update',
  PRODUCTS_ARCHIVE: 'products.archive',
  PRODUCTS_CATEGORIES_MANAGE: 'products.categories.manage',
  PRODUCTS_UOM_MANAGE: 'products.uom.manage',
  CRM_READ: 'crm.read',
  CRM_CREATE: 'crm.create',
  CRM_UPDATE: 'crm.update',
  CRM_ARCHIVE: 'crm.archive',
  CRM_MANAGE: 'crm.manage',
  CRM_STAGES_MANAGE: 'crm.stages.manage',
  CRM_ACTIVITIES_MANAGE: 'crm.activities.manage',
  CRM_REPORTS_READ: 'crm.reports.read',
  SALES_READ: 'sales.read',
  SALES_CREATE: 'sales.create',
  SALES_UPDATE: 'sales.update',
  SALES_CONFIRM: 'sales.confirm',
  SALES_CANCEL: 'sales.cancel',
  SALES_MANAGE: 'sales.manage',
  SALES_REPORTS_READ: 'sales.reports.read',
  PURCHASE_READ: 'purchase.read',
  PURCHASE_CREATE: 'purchase.create',
  PURCHASE_UPDATE: 'purchase.update',
  PURCHASE_CONFIRM: 'purchase.confirm',
  PURCHASE_CANCEL: 'purchase.cancel',
  PURCHASE_MANAGE: 'purchase.manage',
  PURCHASE_PRICELISTS_MANAGE: 'purchase.pricelists.manage',
  PURCHASE_REPORTS_READ: 'purchase.reports.read',
} as const;

export type CorePermission = typeof CORE_PERMISSIONS[keyof typeof CORE_PERMISSIONS];

