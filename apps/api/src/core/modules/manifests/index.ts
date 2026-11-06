import { ModuleManifest } from '@nusa-erp/core-manifest';
import { contactsManifest } from './contacts.manifest';
import { productsManifest } from './products.manifest';
import { crmManifest } from './crm.manifest';
import { salesManifest } from './sales.manifest';
import { purchaseManifest } from './purchase.manifest';
import { inventoryManifest } from './inventory.manifest';
import { invoicingManifest } from './invoicing.manifest';
import { accountingManifest } from './accounting.manifest';
import { posManifest } from './pos.manifest';
import { garmentManifest, restaurantManifest, retailManifest, serviceProjectsManifest } from './umkm.manifests';
import { analyticsManifest } from './analytics.manifest';
import { manufacturingManifest } from './manufacturing.manifest';

export {
  contactsManifest,
  productsManifest,
  crmManifest,
  salesManifest,
  purchaseManifest,
  inventoryManifest,
  invoicingManifest,
  accountingManifest,
  posManifest,
  retailManifest,
  restaurantManifest,
  garmentManifest,
  serviceProjectsManifest,
  analyticsManifest,
  manufacturingManifest,
};

export const BUNDLED_MANIFESTS: ModuleManifest[] = [
  contactsManifest,
  productsManifest,
  crmManifest,
  salesManifest,
  purchaseManifest,
  inventoryManifest,
  invoicingManifest,
  accountingManifest,
  posManifest,
  retailManifest,
  restaurantManifest,
  garmentManifest,
  serviceProjectsManifest,
  analyticsManifest,
  manufacturingManifest,
];
