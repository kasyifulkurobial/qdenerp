import type {
  StockAdjustmentReason,
  StockLocationType,
  StockOperationStatus,
  StockOperationType,
} from '@nusa-erp/core-manifest';

export interface OperationTypeMeta {
  title: string;
  singular: string;
  icon: string;
  listPath: string;
  createPermission: string;
  validatePermission: string;
}

export const OPERATION_TYPE_META: Record<StockOperationType, OperationTypeMeta> = {
  RECEIPT: {
    title: 'Receipts',
    singular: 'Receipt',
    icon: 'mdi-tray-arrow-down',
    listPath: '/inventory/receipts',
    createPermission: 'inventory.receipts.create',
    validatePermission: 'inventory.receipts.create',
  },
  DELIVERY: {
    title: 'Deliveries',
    singular: 'Delivery',
    icon: 'mdi-truck-delivery-outline',
    listPath: '/inventory/deliveries',
    createPermission: 'inventory.deliveries.create',
    validatePermission: 'inventory.deliveries.create',
  },
  INTERNAL_TRANSFER: {
    title: 'Internal Transfers',
    singular: 'Internal transfer',
    icon: 'mdi-transfer',
    listPath: '/inventory/transfers',
    createPermission: 'inventory.transfers.create',
    validatePermission: 'inventory.transfers.validate',
  },
  ADJUSTMENT: {
    title: 'Inventory Adjustments',
    singular: 'Inventory adjustment',
    icon: 'mdi-scale-balance',
    listPath: '/inventory/adjustments',
    createPermission: 'inventory.adjustments.manage',
    validatePermission: 'inventory.adjustments.manage',
  },
  PRODUCTION: {
    title: 'Production',
    singular: 'Production',
    icon: 'mdi-factory',
    listPath: '/inventory/operations',
    createPermission: 'inventory.manage',
    validatePermission: 'inventory.manage',
  },
};

export const OPERATION_TYPES = Object.keys(OPERATION_TYPE_META) as StockOperationType[];
/** Operation types that can be created manually from stock screens (PRODUCTION is posted by Manufacturing). */
export const MANUAL_OPERATION_TYPES: StockOperationType[] = ['RECEIPT', 'DELIVERY', 'INTERNAL_TRANSFER', 'ADJUSTMENT'];

export const STATUS_META: Record<StockOperationStatus, { label: string; color: string; bg: string; icon: string }> = {
  DRAFT: { label: 'Draft', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)', icon: 'mdi-file-edit-outline' },
  READY: { label: 'Ready', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)', icon: 'mdi-package-variant' },
  DONE: { label: 'Done', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)', icon: 'mdi-check-circle-outline' },
  CANCELLED: { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)', icon: 'mdi-cancel' },
};

export const ADJUSTMENT_REASON_LABELS: Record<StockAdjustmentReason, string> = {
  INITIAL_STOCK: 'Initial stock',
  COUNT_CORRECTION: 'Count correction',
  DAMAGED: 'Damaged goods',
  LOSS: 'Lost goods',
  OTHER: 'Other adjustment (authorised)',
};

export const LOCATION_TYPE_LABELS: Record<StockLocationType, string> = {
  INTERNAL: 'Internal',
  TRANSIT: 'Transit',
  SUPPLIER: 'Vendor (virtual)',
  CUSTOMER: 'Customer (virtual)',
  INVENTORY_ADJUSTMENT: 'Inventory adjustment (virtual)',
  PRODUCTION: 'Production (virtual)',
};

const qtyFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });

/** Display a decimal quantity string with Indonesian separators (max 4 decimals). */
export function formatQty(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return qtyFormatter.format(Number(value));
}

export function formatDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}
