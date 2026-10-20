import { ModuleManifest } from '@nusa-erp/core-manifest';
import { contactsManifest } from './contacts.manifest';
import { productsManifest } from './products.manifest';
import { crmManifest } from './crm.manifest';
import { salesManifest } from './sales.manifest';
import { purchaseManifest } from './purchase.manifest';
import { inventoryManifest } from './inventory.manifest';
import { analyticsManifest } from './analytics.manifest';

export {
  contactsManifest,
  productsManifest,
  crmManifest,
  salesManifest,
  purchaseManifest,
  inventoryManifest,
  analyticsManifest,
};

export const BUNDLED_MANIFESTS: ModuleManifest[] = [
  contactsManifest,
  productsManifest,
  crmManifest,
  salesManifest,
  purchaseManifest,
  inventoryManifest,
  analyticsManifest,
];
