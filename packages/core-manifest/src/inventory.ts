// =============================================================
// INVENTORY MODULE CONTRACTS (Phase 10)
// Quantities are serialized as decimal strings to preserve precision.
// =============================================================

export type StockLocationType = 'INTERNAL' | 'TRANSIT' | 'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT';
export type StockOperationType = 'RECEIPT' | 'DELIVERY' | 'INTERNAL_TRANSFER' | 'ADJUSTMENT';
export type StockOperationStatus = 'DRAFT' | 'READY' | 'DONE' | 'CANCELLED';
export type StockAdjustmentReason = 'INITIAL_STOCK' | 'COUNT_CORRECTION' | 'DAMAGED' | 'LOSS' | 'OTHER';
export type StockReportGroupBy = 'product' | 'warehouse' | 'location';

/** Location types whose balances count as stock owned by the company. */
export const OWNED_STOCK_LOCATION_TYPES: readonly StockLocationType[] = ['INTERNAL', 'TRANSIT'];

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface WarehouseDto {
  id: string;
  name: string;
  code: string;
  address: string | null;
  isActive: boolean;
  stockLocationId: string | null;
  stockLocationCode: string | null;
  locationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWarehousePayload {
  name: string;
  code: string;
  address?: string | null;
}

export interface UpdateWarehousePayload {
  name?: string;
  address?: string | null;
  isActive?: boolean;
}

export interface StockLocationDto {
  id: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  parentId: string | null;
  parentCode: string | null;
  name: string;
  code: string;
  type: StockLocationType;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStockLocationPayload {
  name: string;
  /** Short segment; the stored code is prefixed with the parent or warehouse code. */
  code: string;
  type: StockLocationType;
  warehouseId?: string | null;
  parentId?: string | null;
}

export interface UpdateStockLocationPayload {
  name?: string;
  parentId?: string | null;
  isActive?: boolean;
}

export interface StockOperationLineDto {
  id: string;
  sequence: number;
  productId: string;
  productName: string;
  productSku: string | null;
  uomId: string;
  uomSymbol: string;
  plannedQuantity: string;
  doneQuantity: string;
  countedQuantity: string | null;
  /** Reserved quantity expressed in the line UoM (0 when not reserved). */
  reservedQuantity: string;
  /**
   * Posted base quantity once validated (null before). Signed for adjustments:
   * positive adds stock to the counted location, negative removes it.
   */
  postedBaseQuantity: string | null;
  baseUomSymbol: string;
  purchaseOrderLineId: string | null;
  salesOrderLineId: string | null;
}

export interface StockOperationListItemDto {
  id: string;
  documentNumber: string;
  type: StockOperationType;
  status: StockOperationStatus;
  sourceLocationId: string;
  sourceLocationCode: string;
  destinationLocationId: string;
  destinationLocationCode: string;
  partnerName: string | null;
  originDocumentNumber: string | null;
  scheduledDate: string;
  validatedAt: string | null;
  lineCount: number;
  createdAt: string;
}

export interface LinkedOperationRef {
  id: string;
  documentNumber: string;
  status: StockOperationStatus;
  type: StockOperationType;
}

export interface StockOperationDetailDto extends StockOperationListItemDto {
  warehouseId: string | null;
  partnerId: string | null;
  purchaseOrderId: string | null;
  salesOrderId: string | null;
  backorderOf: LinkedOperationRef | null;
  backorders: LinkedOperationRef[];
  adjustmentReason: StockAdjustmentReason | null;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  version: number;
  createdByName: string | null;
  validatedByName: string | null;
  isReserved: boolean;
  lines: StockOperationLineDto[];
}

export interface StockOperationLinePayload {
  productId: string;
  uomId: string;
  plannedQuantity: number;
  doneQuantity?: number;
  countedQuantity?: number;
}

export interface CreateStockOperationPayload {
  type: StockOperationType;
  sourceLocationId?: string;
  destinationLocationId?: string;
  partnerId?: string | null;
  scheduledDate?: string;
  adjustmentReason?: StockAdjustmentReason;
  notes?: string | null;
  lines: StockOperationLinePayload[];
}

export interface UpdateStockOperationPayload {
  version: number;
  sourceLocationId?: string;
  destinationLocationId?: string;
  partnerId?: string | null;
  scheduledDate?: string;
  adjustmentReason?: StockAdjustmentReason;
  notes?: string | null;
  lines?: StockOperationLinePayload[];
}

export interface ValidateStockOperationPayload {
  version: number;
  /** Done quantities to post, keyed by line id. Omitted lines keep their stored done quantity. */
  lines?: Array<{ lineId: string; doneQuantity: number }>;
  createBackorder?: boolean;
}

export interface StockOperationVersionPayload {
  version: number;
}

export interface CancelStockOperationPayload {
  version: number;
  reason: string;
}

export interface ValidateStockOperationResult {
  operation: StockOperationDetailDto;
  backorder: LinkedOperationRef | null;
}

export interface StockMovementDto {
  id: string;
  effectiveAt: string;
  productId: string;
  productName: string;
  productSku: string | null;
  sourceLocationCode: string;
  destinationLocationCode: string;
  quantity: string;
  uomSymbol: string;
  baseQuantity: string;
  baseUomSymbol: string;
  operationId: string;
  operationNumber: string;
  operationType: StockOperationType;
}

export interface StockBalanceRowDto {
  key: string;
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  baseUomSymbol: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  locationId: string | null;
  locationCode: string | null;
  onHand: string;
  reserved: string;
  available: string;
}

export interface ProductStockSummaryDto {
  productId: string;
  isStockable: boolean;
  baseUomSymbol: string;
  onHand: string;
  reserved: string;
  available: string;
  movementCount: number;
}

export interface LinkedOperationsSummaryDto {
  count: number;
  open: number;
  done: number;
  cancelled: number;
  operations: LinkedOperationRef[];
}

export interface InventoryOverviewDto {
  warehouseCount: number;
  stockedProductCount: number;
  pendingReceipts: number;
  pendingDeliveries: number;
  pendingTransfers: number;
  pendingAdjustments: number;
  recentMovements: StockMovementDto[];
}
