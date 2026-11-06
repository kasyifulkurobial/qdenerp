import { Prisma, StockLocationType, StockOperationType } from '@prisma/client';

export const INVENTORY_MODULE_ID = 'inventory';

/** Location types whose balances count as owned stock (see docs/phase-10-inventory-plan.md §1). */
export const OWNED_LOCATION_TYPES: StockLocationType[] = ['INTERNAL', 'TRANSIT'];

export const QUANTITY_DECIMALS = 4;
export const BASE_QUANTITY_DECIMALS = 6;

export const VIRTUAL_LOCATIONS: Array<{ code: string; name: string; type: StockLocationType }> = [
  { code: 'VIRTUAL/SUPPLIER', name: 'Pemasok (Virtual)', type: 'SUPPLIER' },
  { code: 'VIRTUAL/CUSTOMER', name: 'Pelanggan (Virtual)', type: 'CUSTOMER' },
  { code: 'VIRTUAL/ADJUSTMENT', name: 'Penyesuaian Stok (Virtual)', type: 'INVENTORY_ADJUSTMENT' },
  { code: 'VIRTUAL/PRODUCTION', name: 'Produksi (Virtual)', type: 'PRODUCTION' },
  { code: 'VIRTUAL/SCRAP', name: 'Barang Rusak / Scrap (Virtual)', type: 'INVENTORY_ADJUSTMENT' },
];

export const OPERATION_SEQUENCE: Record<StockOperationType, { sequenceType: string; prefix: string }> = {
  RECEIPT: { sequenceType: 'STOCK_RECEIPT', prefix: 'IN' },
  DELIVERY: { sequenceType: 'STOCK_DELIVERY', prefix: 'OUT' },
  INTERNAL_TRANSFER: { sequenceType: 'STOCK_TRANSFER', prefix: 'INT' },
  ADJUSTMENT: { sequenceType: 'STOCK_ADJUSTMENT', prefix: 'ADJ' },
  PRODUCTION: { sequenceType: 'STOCK_PRODUCTION', prefix: 'PRD' },
};

export type OperationAction = 'create' | 'validate' | 'cancel';

/** Permission required per operation type and action (docs/phase-10-inventory-plan.md §7). */
export const OPERATION_PERMISSIONS: Record<StockOperationType, Record<OperationAction, string>> = {
  RECEIPT: { create: 'inventory.receipts.create', validate: 'inventory.receipts.create', cancel: 'inventory.manage' },
  DELIVERY: { create: 'inventory.deliveries.create', validate: 'inventory.deliveries.create', cancel: 'inventory.manage' },
  INTERNAL_TRANSFER: { create: 'inventory.transfers.create', validate: 'inventory.transfers.validate', cancel: 'inventory.manage' },
  ADJUSTMENT: { create: 'inventory.adjustments.manage', validate: 'inventory.adjustments.manage', cancel: 'inventory.manage' },
  PRODUCTION: { create: 'inventory.manage', validate: 'inventory.manage', cancel: 'inventory.manage' },
};

const ZERO = new Prisma.Decimal(0);
export { ZERO };

/** Convert a quantity in `lineFactor` units to the product base unit (6 dp, half-up). */
export function toBaseQuantity(
  quantity: Prisma.Decimal,
  lineFactor: Prisma.Decimal,
  baseFactor: Prisma.Decimal,
): Prisma.Decimal {
  return quantity
    .mul(lineFactor)
    .div(baseFactor)
    .toDecimalPlaces(BASE_QUANTITY_DECIMALS, Prisma.Decimal.ROUND_HALF_UP);
}

/** Convert a base-unit quantity back to `lineFactor` units (4 dp, half-up). */
export function fromBaseQuantity(
  baseQuantity: Prisma.Decimal,
  lineFactor: Prisma.Decimal,
  baseFactor: Prisma.Decimal,
): Prisma.Decimal {
  return baseQuantity
    .mul(baseFactor)
    .div(lineFactor)
    .toDecimalPlaces(QUANTITY_DECIMALS, Prisma.Decimal.ROUND_HALF_UP);
}

/** Format a decimal for user-facing messages without trailing zeros. */
export function formatQuantity(value: Prisma.Decimal): string {
  return value.toDecimalPlaces(QUANTITY_DECIMALS).toString();
}
