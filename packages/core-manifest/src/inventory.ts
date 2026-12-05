export type ReceptionSteps = 'one_step' | 'two_steps' | 'three_steps';
export type DeliverySteps = 'ship_only' | 'pick_ship' | 'pick_pack_ship';

// =============================================================
// INVENTORY MODULE CONTRACTS (Phase 10)
// Quantities are serialized as decimal strings to preserve precision.
// =============================================================

export type StockLocationType = 'INTERNAL' | 'TRANSIT' | 'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT' | 'PRODUCTION';
/** PRODUCTION is posted only by the Manufacturing module; it cannot be created from the stock screens */
export type StockOperationType = 'RECEIPT' | 'DELIVERY' | 'INTERNAL_TRANSFER' | 'ADJUSTMENT' | 'PRODUCTION';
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
  receptionSteps: ReceptionSteps;
  deliverySteps: DeliverySteps;
  inputLocationId: string | null;
  inputLocationCode?: string | null;
  qualityLocationId: string | null;
  qualityLocationCode?: string | null;
  packingLocationId: string | null;
  packingLocationCode?: string | null;
  outputLocationId: string | null;
  outputLocationCode?: string | null;
  locationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWarehousePayload {
  name: string;
  code: string;
  address?: string | null;
  receptionSteps?: ReceptionSteps;
  deliverySteps?: DeliverySteps;
}

export interface UpdateWarehousePayload {
  name?: string;
  address?: string | null;
  isActive?: boolean;
  receptionSteps?: ReceptionSteps;
  deliverySteps?: DeliverySteps;
}

export interface StockLocationDto {
  id: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  parentId: string | null;
  parentCode: string | null;
  /** Odoo storage category: what the location may hold */
  storageCategoryId?: string | null;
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
  storageCategoryId?: string | null;
}

export interface UpdateStockLocationPayload {
  name?: string;
  parentId?: string | null;
  storageCategoryId?: string | null;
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
  returnOfLineId?: string | null;
  /** Quantity already returned by non-cancelled return operations (in the line UoM) */
  returnedQuantity?: string;
  /** Product tracking metadata so the detail view knows whether lot/serial & expiry inputs apply */
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';
  useExpirationDate?: boolean;
  lotId?: string | null;
  lotNumberSnapshot?: string | null;
  unitCost?: string | null;
  totalValue?: string | null;
  /** The location a putaway rule stored the goods at (null = the destination of the operation) */
  destinationLocationId?: string | null;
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
  partnerId?: string | null;
  partnerName: string | null;
  originDocumentNumber: string | null;
  origin?: string | null;
  returnOfId?: string | null;
  scheduledDate: string;
  validatedAt: string | null;
  lineCount: number;
  /** A draft that asked for stock and could not reserve all of it: it reserves again when stock arrives */
  isWaiting: boolean;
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
  operationTypeId?: string | null;
  backorderPolicy?: BackorderPolicy;
  partnerId: string | null;
  purchaseOrderId: string | null;
  salesOrderId: string | null;
  backorderOf: LinkedOperationRef | null;
  backorders: LinkedOperationRef[];
  returnOf?: LinkedOperationRef | null;
  returns?: LinkedOperationRef[];
  chainedPredecessorId?: string | null;
  chainedPredecessor?: LinkedOperationRef | null;
  chainedSuccessors?: LinkedOperationRef[];
  stepNumber?: number;
  totalSteps?: number;
  adjustmentReason: StockAdjustmentReason | null;
  notes: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  version: number;
  createdByName: string | null;
  validatedByName: string | null;
  isReserved: boolean;
  journalEntryId?: string | null;
  journalEntryNumber?: string | null;
  totalValuation?: string | null;
  lines: StockOperationLineDto[];
}

export interface StockOperationLinePayload {
  productId: string;
  uomId: string;
  plannedQuantity: number;
  doneQuantity?: number;
  countedQuantity?: number;
  lotId?: string | null;
  lotNumber?: string | null;
  expirationDate?: string | null;
}

export interface CreateStockOperationPayload {
  type: StockOperationType;
  warehouseId?: string | null;
  operationTypeId?: string | null;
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
  lines?: Array<{
    lineId: string;
    doneQuantity: number;
    lotId?: string | null;
    lotNumber?: string | null;
    expirationDate?: string | null;
  }>;
  createBackorder?: boolean;
  /** Confirms delivering expired lots or lots past their removal date */
  confirmExpired?: boolean;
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
  lotId?: string | null;
  lotNumberSnapshot?: string | null;
  unitCost?: string;
  totalValue?: string;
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
  incoming?: string;
  outgoing?: string;
  forecasted?: string;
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

/**
 * Scheduled-date buckets used by the operation dashboard graph
 * (Odoo 19 parity: stock.picking calculate_date_category).
 */
export type OperationScheduleBucket = 'before' | 'yesterday' | 'today' | 'day_1' | 'day_2' | 'after';
export const OPERATION_SCHEDULE_BUCKETS: readonly OperationScheduleBucket[] = ['before', 'yesterday', 'today', 'day_1', 'day_2', 'after'];

export interface OperationGraphPointDto {
  bucket: OperationScheduleBucket;
  label: string;
  /** Past buckets are overdue, present is today, future is upcoming. */
  kind: 'past' | 'present' | 'future';
  count: number;
}

export interface OperationTypeCardDto {
  id: string;
  operationTypeId?: string | null;
  warehouseId: string | null;
  warehouseName: string;
  warehouseCode: string;
  type: StockOperationType;
  title: string;
  code: string;
  actionLabel: string;
  toProcessCount: number;
  readyCount: number;
  waitingCount: number;
  lateCount: number;
  backordersCount: number;
  /** Open operations per scheduled-date bucket, always 6 points in bucket order. */
  graph: OperationGraphPointDto[];
}

export interface InventoryOverviewDto {
  warehouseCount: number;
  stockedProductCount: number;
  pendingReceipts: number;
  pendingDeliveries: number;
  pendingTransfers: number;
  pendingAdjustments: number;
  recentMovements: StockMovementDto[];
  operationCards: OperationTypeCardDto[];
}

export interface StockValuationRowDto {
  productId: string;
  productName: string;
  productSku: string | null;
  categoryId: string | null;
  categoryName: string | null;
  costingMethod: 'AVCO' | 'FIFO' | 'STANDARD';
  valuationMode: 'AUTOMATED' | 'MANUAL';
  baseUomSymbol: string;
  onHand: string;
  unitCost: string;
  totalValue: string;
}

export interface StockValuationResponseDto {
  items: StockValuationRowDto[];
  totalInventoryValue: string;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface StockValuationLayerDto {
  id: string;
  createdAt: string;
  productId: string;
  productName: string;
  productSku: string | null;
  baseUomSymbol: string;
  operationId: string;
  operationNumber: string;
  operationType: StockOperationType;
  quantity: string;
  remainingQty: string;
  unitCost: string;
  totalValue: string;
  journalEntryId: string | null;
  journalEntryNumber: string | null;
  description: string | null;
}

// -------------------------------------------------------------
// Lots and Serial Numbers (Phase 18.5a)
// -------------------------------------------------------------
export type LotExpirationStatus = 'GOOD' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_EXPIRY';

export interface LotLocationBreakdownDto {
  locationId: string;
  locationCode: string;
  locationName: string;
  quantity: string;
  uomSymbol: string;
}

export interface LotSerialDto {
  id: string;
  companyId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  baseUomSymbol: string;
  lotNumber: string;
  expirationDate: string | null;
  useDate: string | null;
  removalDate: string | null;
  alertDate: string | null;
  notes: string | null;
  onHandQuantity: string;
  expirationStatus: LotExpirationStatus;
  locations?: LotLocationBreakdownDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateLotSerialPayload {
  productId: string;
  lotNumber: string;
  expirationDate?: string | null;
  useDate?: string | null;
  removalDate?: string | null;
  alertDate?: string | null;
  notes?: string | null;
}

export interface UpdateLotSerialPayload {
  expirationDate?: string | null;
  useDate?: string | null;
  removalDate?: string | null;
  alertDate?: string | null;
  notes?: string | null;
}

export interface LotTraceabilityRowDto {
  movementId: string;
  effectiveAt: string;
  operationId: string;
  operationNumber: string;
  operationType: StockOperationType;
  sourceLocationCode: string;
  destinationLocationCode: string;
  quantity: string;
  uomSymbol: string;
  originDocumentNumber: string | null;
  partnerName: string | null;
  /** IN = received from a supplier, OUT = delivered to a customer, INTERNAL = moved inside the company */
  direction?: 'IN' | 'OUT' | 'INTERNAL';
}

/** One end of the chain of a lot: where it came from, or where it went (Odoo traceability upstream / downstream). */
export interface LotTraceEventDto {
  operationId: string;
  operationNumber: string;
  effectiveAt: string;
  /** Vendor (upstream) or customer (downstream) */
  partnerName: string | null;
  /** Purchase order (upstream) or sales order (downstream) */
  originDocumentNumber: string | null;
  quantity: string;
  uomSymbol: string;
  /** Where it was put away (upstream) or taken from (downstream) */
  locationCode: string;
}

export interface LotTraceabilityReportDto {
  lot: LotSerialDto;
  movements: LotTraceabilityRowDto[];
  upstream?: LotTraceEventDto[];
  downstream?: LotTraceEventDto[];
}

// -------------------------------------------------------------
// Reordering Rules & Automated Replenishment (Phase 18.5b)
// -------------------------------------------------------------
export interface ReorderingRuleDto {
  id: string;
  companyId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  baseUomSymbol: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  vendorId: string | null;
  vendorName: string | null;
  minQuantity: string;
  maxQuantity: string;
  multipleQuantity: string;
  leadTimeDays: number;
  currentOnHand: string;
  currentForecasted: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateReorderingRulePayload {
  productId: string;
  locationId: string;
  warehouseId?: string | null;
  vendorId?: string | null;
  minQuantity: number | string;
  maxQuantity: number | string;
  multipleQuantity?: number | string;
  leadTimeDays?: number;
}

export interface UpdateReorderingRulePayload {
  vendorId?: string | null;
  minQuantity?: number | string;
  maxQuantity?: number | string;
  multipleQuantity?: number | string;
  leadTimeDays?: number;
  isActive?: boolean;
}

export interface ReplenishmentSuggestionDto {
  ruleId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  baseUomSymbol: string;
  locationId: string;
  locationCode: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  vendorId: string | null;
  vendorName: string | null;
  minQuantity: string;
  maxQuantity: string;
  multipleQuantity: string;
  leadTimeDays: number;
  onHandQuantity: string;
  reservedQuantity: string;
  incomingQuantity: string;
  forecastedQuantity: string;
  toOrderQuantity: string;
}

export interface RunReplenishmentItemPayload {
  ruleId: string;
  quantity?: number | string;
  vendorId?: string | null;
}

export interface RunReplenishmentPayload {
  items: RunReplenishmentItemPayload[];
}

export interface GeneratedRfqRef {
  purchaseOrderId: string;
  documentNumber: string;
  vendorName: string;
  itemCount: number;
}

export interface RunReplenishmentResultDto {
  generatedRfqs: GeneratedRfqRef[];
}

// -------------------------------------------------------------
// SCRAP ORDERS (Phase 18.5c)
// -------------------------------------------------------------

export type ScrapStatus = 'DRAFT' | 'VALIDATED' | 'CANCELLED';

export interface ScrapOrderDto {
  id: string;
  companyId: string;
  scrapNumber: string;
  productId: string;
  productName: string;
  productSku: string | null;
  lotId: string | null;
  lotNumber: string | null;
  sourceLocationId: string;
  sourceLocationCode: string;
  sourceLocationName: string;
  scrapLocationId: string;
  scrapLocationCode: string;
  scrapLocationName: string;
  quantity: string;
  uomId: string;
  uomSymbol: string;
  /** Null for a user who may not see costs (inventory.reports.read or inventory.manage) */
  unitCost: string | null;
  totalCost: string | null;
  reason: string | null;
  status: ScrapStatus;
  origin: string | null;
  stockOperationId: string | null;
  stockMovementId: string | null;
  createdById: string | null;
  validatedById: string | null;
  validatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateScrapOrderPayload {
  productId: string;
  lotId?: string | null;
  sourceLocationId?: string | null;
  scrapLocationId?: string | null;
  quantity: number | string;
  uomId?: string | null;
  reason?: string | null;
  origin?: string | null;
  autoValidate?: boolean;
}

export interface ValidateScrapOrderPayload {
  reason?: string | null;
}

export interface QueryScrapOrdersPayload {
  search?: string;
  status?: ScrapStatus;
  productId?: string;
  locationId?: string;
  page?: number;
  limit?: number;
}

export interface CreateReturnLinePayload {
  lineId: string;
  quantity: number;
  lotNumber?: string | null;
}

export interface CreateReturnOperationPayload {
  lines: CreateReturnLinePayload[];
  notes?: string | null;
}

// -------------------------------------------------------------
// OPERATION TYPES CONFIGURATION (Odoo 19 stock.picking.type parity)
// -------------------------------------------------------------

export type BackorderPolicy = 'ASK' | 'ALWAYS' | 'NEVER';
export type ReservationMethod = 'AT_CONFIRM' | 'MANUAL' | 'BY_DATE';

export interface OperationTypeConfigDto {
  id: string;
  warehouseId: string | null;
  warehouseName: string | null;
  warehouseCode: string | null;
  type: StockOperationType;
  name: string;
  sequencePrefix: string;
  defaultSourceLocationId: string | null;
  defaultSourceLocationCode: string | null;
  defaultSourceLocationName: string | null;
  defaultDestinationLocationId: string | null;
  defaultDestinationLocationCode: string | null;
  defaultDestinationLocationName: string | null;
  createBackorder: BackorderPolicy;
  reservationMethod: ReservationMethod;
  reservationDaysBefore: number;
  useCreateLots: boolean;
  useExistingLots: boolean;
  showOnDashboard: boolean;
  isActive: boolean;
  sequence: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOperationTypeConfigPayload {
  warehouseId?: string | null;
  type: StockOperationType;
  name: string;
  sequencePrefix: string;
  defaultSourceLocationId?: string | null;
  defaultDestinationLocationId?: string | null;
  createBackorder?: BackorderPolicy;
  reservationMethod?: ReservationMethod;
  reservationDaysBefore?: number;
  useCreateLots?: boolean;
  useExistingLots?: boolean;
  showOnDashboard?: boolean;
  isActive?: boolean;
  sequence?: number;
}

export interface UpdateOperationTypeConfigPayload {
  name?: string;
  sequencePrefix?: string;
  defaultSourceLocationId?: string | null;
  defaultDestinationLocationId?: string | null;
  createBackorder?: BackorderPolicy;
  reservationMethod?: ReservationMethod;
  reservationDaysBefore?: number;
  useCreateLots?: boolean;
  useExistingLots?: boolean;
  showOnDashboard?: boolean;
  isActive?: boolean;
  sequence?: number;
}

// Stock Moves Analysis & Reporting (Odoo 19 stock parity)
export interface QueryMovesAnalysisParams {
  startDate?: string;
  endDate?: string;
  warehouseId?: string;
  categoryId?: string;
  groupBy?: 'month' | 'category' | 'warehouse' | 'product';
}

export interface InventoryAnalysisKpis {
  totalMovements: number;
  totalInQty: number;
  totalOutQty: number;
  netChangeQty: number;
  turnoverRate: number;
}

export interface InventoryTrajectoryPoint {
  period: string; // e.g. "2026-06"
  inQty: number;
  outQty: number;
  netQty: number;
}

export interface InventoryCategoryBreakdown {
  categoryId: string;
  categoryName: string;
  totalMovements: number;
  inQty: number;
  outQty: number;
  totalQty: number;
  percentage: number;
}

export interface InventoryProductBreakdown {
  productId: string;
  productName: string;
  sku: string | null;
  inQty: number;
  outQty: number;
  netQty: number;
}

export interface InventoryWarehouseBreakdown {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  totalMovements: number;
  inQty: number;
  outQty: number;
}

export interface StockMovesAnalysisDto {
  kpis: InventoryAnalysisKpis;
  monthlyTrajectory: InventoryTrajectoryPoint[];
  categoryBreakdown: InventoryCategoryBreakdown[];
  productBreakdown: InventoryProductBreakdown[];
  warehouseBreakdown: InventoryWarehouseBreakdown[];
}

/** Odoo putaway rule: goods arriving at `locationIn` (or below it) are stored at `locationOut` */
export interface PutawayRuleDto {
  id: string;
  locationInId: string;
  locationInCode: string;
  locationOutId: string;
  locationOutCode: string;
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  categoryId: string | null;
  categoryName: string | null;
  sequence: number;
  isActive: boolean;
}

/** A revaluation of the stock on hand (standard price or costing method changed) */
export interface StockRevaluationDto {
  id: string;
  createdAt: string;
  productId: string;
  productName: string;
  productSku: string | null;
  trigger: 'STANDARD_PRICE' | 'COSTING_METHOD' | 'MANUAL';
  quantity: string;
  bookValue: string;
  newValue: string;
  difference: string;
  reason: string;
  journalEntryId: string | null;
  journalEntryNumber: string | null;
}

export type StorageAllowNewProduct = 'EMPTY' | 'SAME' | 'MIXED';

/** Odoo storage category: capacity per product and whether products may be mixed at a location */
export interface StorageCategoryDto {
  id: string;
  name: string;
  allowNewProduct: StorageAllowNewProduct;
  isActive: boolean;
  /** Capacity in the base unit of each product */
  capacities: Array<{ productId: string; productName: string; productSku: string | null; baseUomSymbol: string; quantity: string }>;
  locationCount: number;
}
