import { apiClient } from '@/lib/api-client';
import type {
  CancelStockOperationPayload,
  CreateLotSerialPayload,
  CreateOperationTypeConfigPayload,
  CreateReorderingRulePayload,
  CreateReturnOperationPayload,
  CreateScrapOrderPayload,
  CreateStockLocationPayload,
  CreateStockOperationPayload,
  CreateWarehousePayload,
  InventoryOverviewDto,
  LinkedOperationRef,
  LinkedOperationsSummaryDto,
  LotExpirationStatus,
  LotSerialDto,
  LotTraceabilityReportDto,
  OperationScheduleBucket,
  OperationTypeConfigDto,
  PaginatedResult,
  ProductStockSummaryDto,
  PutawayRuleDto,
  StockRevaluationDto,
  StorageAllowNewProduct,
  StorageCategoryDto,
  QueryScrapOrdersPayload,
  QueryMovesAnalysisParams,
  StockMovesAnalysisDto,
  ReorderingRuleDto,
  ReplenishmentSuggestionDto,
  RunReplenishmentPayload,
  RunReplenishmentResultDto,
  ScrapOrderDto,
  ScrapStatus,
  StockBalanceRowDto,
  StockLocationDto,
  StockLocationType,
  StockMovementDto,
  StockOperationDetailDto,
  StockOperationListItemDto,
  StockOperationStatus,
  StockOperationType,
  StockReportGroupBy,
  StockValuationLayerDto,
  StockValuationResponseDto,
  UpdateLotSerialPayload,
  UpdateOperationTypeConfigPayload,
  UpdateReorderingRulePayload,
  UpdateStockLocationPayload,
  UpdateStockOperationPayload,
  UpdateWarehousePayload,
  ValidateScrapOrderPayload,
  ValidateStockOperationPayload,
  ValidateStockOperationResult,
  WarehouseDto,
} from '@nusa-erp/core-manifest';

export interface StorageCategoryPayload {
  name: string;
  allowNewProduct: StorageAllowNewProduct;
  isActive: boolean;
  capacities: Array<{ productId: string; quantity: number }>;
}

export interface PutawayRulePayload {
  locationInId: string;
  locationOutId: string;
  productId?: string | null;
  categoryId?: string | null;
  sequence?: number;
  isActive?: boolean;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.append(key, String(value));
  }
  const s = query.toString();
  return s ? `?${s}` : '';
}

export interface OperationQuery {
  type?: StockOperationType;
  status?: StockOperationStatus;
  warehouseId?: string;
  late?: boolean;
  backorders?: boolean;
  scheduleBucket?: OperationScheduleBucket;
  search?: string;
  salesOrderId?: string;
  purchaseOrderId?: string;
  /** The returns of one operation */
  returnOfId?: string;
  productId?: string;
  page?: number;
  limit?: number;
}

export interface MovementQuery {
  productId?: string;
  locationId?: string;
  warehouseId?: string;
  operationId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface StockQuery {
  groupBy?: StockReportGroupBy;
  warehouseId?: string;
  locationId?: string;
  productId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface ValuationQuery {
  categoryId?: string;
  costingMethod?: 'AVCO' | 'FIFO' | 'STANDARD';
  search?: string;
  page?: number;
  limit?: number;
}

export interface ValuationLayersQuery {
  productId?: string;
  operationId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface LotQuery {
  productId?: string;
  search?: string;
  expirationStatus?: LotExpirationStatus;
  page?: number;
  limit?: number;
}

export interface ReorderingRuleQuery {
  productId?: string;
  locationId?: string;
  warehouseId?: string;
  search?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export const inventoryApi = {
  getOverview: () => apiClient.get<InventoryOverviewDto>('/inventory/overview'),

  // Warehouses & locations
  getWarehouses: (includeInactive = false) =>
    apiClient.get<WarehouseDto[]>(`/inventory/warehouses${qs({ includeInactive: includeInactive || undefined })}`),
  getWarehouse: (id: string) => apiClient.get<WarehouseDto>(`/inventory/warehouses/${id}`),
  createWarehouse: (payload: CreateWarehousePayload) => apiClient.post<WarehouseDto>('/inventory/warehouses', payload),
  updateWarehouse: (id: string, payload: UpdateWarehousePayload) => apiClient.put<WarehouseDto>(`/inventory/warehouses/${id}`, payload),

  getLocations: (params: { type?: StockLocationType; warehouseId?: string; search?: string; includeInactive?: boolean } = {}) =>
    apiClient.get<StockLocationDto[]>(`/inventory/locations${qs(params)}`),
  getLocation: (id: string) => apiClient.get<StockLocationDto>(`/inventory/locations/${id}`),
  createLocation: (payload: CreateStockLocationPayload) => apiClient.post<StockLocationDto>('/inventory/locations', payload),
  updateLocation: (id: string, payload: UpdateStockLocationPayload) => apiClient.put<StockLocationDto>(`/inventory/locations/${id}`, payload),

  // Operations
  getOperations: (params: OperationQuery = {}) =>
    apiClient.get<PaginatedResult<StockOperationListItemDto>>(`/inventory/operations${qs({ ...params })}`),
  getOperation: (id: string) => apiClient.get<StockOperationDetailDto>(`/inventory/operations/${id}`),
  createOperation: (payload: CreateStockOperationPayload) => apiClient.post<StockOperationDetailDto>('/inventory/operations', payload),
  updateOperation: (id: string, payload: UpdateStockOperationPayload) =>
    apiClient.put<StockOperationDetailDto>(`/inventory/operations/${id}`, payload),
  deleteOperation: (id: string) => apiClient.delete<void>(`/inventory/operations/${id}`),
  getOperationPdfUrl: (id: string, format: 'delivery' | 'picking' = 'delivery') => {
    const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
    return `${base}/inventory/operations/${id}/pdf?format=${format}`;
  },
  reserveDueOperations: () => apiClient.post<{ reserved: number }>('/inventory/operations/reserve-due', {}),
  markReady: (id: string, version: number) => apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/ready`, { version }),
  unreserve: (id: string, version: number) => apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/unreserve`, { version }),
  validate: (id: string, payload: ValidateStockOperationPayload) =>
    apiClient.post<ValidateStockOperationResult>(`/inventory/operations/${id}/validate`, payload),
  cancel: (id: string, payload: CancelStockOperationPayload) =>
    apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/cancel`, payload),
  createReturn: (id: string, payload: CreateReturnOperationPayload) =>
    apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/return`, payload),

  // Lots & Serial Numbers (Phase 18.5a)
  getLots: (params: LotQuery = {}) =>
    apiClient.get<PaginatedResult<LotSerialDto>>(`/inventory/lots${qs({ ...params })}`),
  getLot: (id: string) => apiClient.get<LotSerialDto>(`/inventory/lots/${id}`),
  createLot: (payload: CreateLotSerialPayload) => apiClient.post<LotSerialDto>('/inventory/lots', payload),
  updateLot: (id: string, payload: UpdateLotSerialPayload) =>
    apiClient.patch<LotSerialDto>(`/inventory/lots/${id}`, payload),
  getLotTraceability: (id: string) =>
    apiClient.get<LotTraceabilityReportDto>(`/inventory/lots/${id}/traceability`),

  // Reordering Rules & Replenishment (Phase 18.5b)
  getReorderingRules: (params: ReorderingRuleQuery = {}) =>
    apiClient.get<PaginatedResult<ReorderingRuleDto>>(`/inventory/reordering-rules${qs({ ...params })}`),
  getReorderingRule: (id: string) => apiClient.get<ReorderingRuleDto>(`/inventory/reordering-rules/${id}`),
  createReorderingRule: (payload: CreateReorderingRulePayload) =>
    apiClient.post<ReorderingRuleDto>('/inventory/reordering-rules', payload),
  updateReorderingRule: (id: string, payload: UpdateReorderingRulePayload) =>
    apiClient.put<ReorderingRuleDto>(`/inventory/reordering-rules/${id}`, payload),
  deleteReorderingRule: (id: string) =>
    apiClient.delete<{ success: boolean; message: string }>(`/inventory/reordering-rules/${id}`),
  getReplenishmentSuggestions: () =>
    apiClient.get<ReplenishmentSuggestionDto[]>('/inventory/replenishment'),
  runReplenishment: (payload: RunReplenishmentPayload) =>
    apiClient.post<RunReplenishmentResultDto>('/inventory/replenishment/order', payload),

  // Putaway rules (Odoo stock.putaway.rule)
  getPutawayRules: (params: { search?: string; locationInId?: string; productId?: string; includeInactive?: boolean; page?: number; limit?: number } = {}) =>
    apiClient.get<PaginatedResult<PutawayRuleDto>>(`/inventory/putaway-rules${qs({ ...params })}`),
  getPutawayRule: (id: string) => apiClient.get<PutawayRuleDto>(`/inventory/putaway-rules/${id}`),
  createPutawayRule: (payload: PutawayRulePayload) => apiClient.post<PutawayRuleDto>('/inventory/putaway-rules', payload),
  updatePutawayRule: (id: string, payload: Partial<PutawayRulePayload>) => apiClient.put<PutawayRuleDto>(`/inventory/putaway-rules/${id}`, payload),
  deletePutawayRule: (id: string) => apiClient.delete<{ deleted: true }>(`/inventory/putaway-rules/${id}`),

  // Storage categories (capacity per product, mixing)
  getStorageCategories: (includeInactive = false) => apiClient.get<StorageCategoryDto[]>(`/inventory/storage-categories${qs({ includeInactive })}`),
  getStorageCategory: (id: string) => apiClient.get<StorageCategoryDto>(`/inventory/storage-categories/${id}`),
  createStorageCategory: (payload: StorageCategoryPayload) => apiClient.post<StorageCategoryDto>('/inventory/storage-categories', payload),
  updateStorageCategory: (id: string, payload: StorageCategoryPayload) => apiClient.put<StorageCategoryDto>(`/inventory/storage-categories/${id}`, payload),
  deleteStorageCategory: (id: string) => apiClient.delete<{ deleted: true }>(`/inventory/storage-categories/${id}`),

  // Revaluations of the stock on hand (standard price or costing method changed)
  createRevaluation: (payload: { productId: string; newValue: number; reason: string }) => apiClient.post<StockRevaluationDto>('/inventory/valuation/revaluations', payload),
  getRevaluations: (params: { search?: string; productId?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<PaginatedResult<StockRevaluationDto>>(`/inventory/valuation/revaluations${qs({ ...params })}`),

  // Scrap Orders (Phase 18.5c)
  getScraps: (params: QueryScrapOrdersPayload = {}) =>
    apiClient.get<PaginatedResult<ScrapOrderDto>>(`/inventory/scraps${qs({ ...params })}`),
  getScrap: (id: string) => apiClient.get<ScrapOrderDto>(`/inventory/scraps/${id}`),
  createScrap: (payload: CreateScrapOrderPayload) => apiClient.post<ScrapOrderDto>('/inventory/scraps', payload),
  validateScrap: (id: string, payload: ValidateScrapOrderPayload = {}) =>
    apiClient.post<ScrapOrderDto>(`/inventory/scraps/${id}/validate`, payload),
  cancelScrap: (id: string) => apiClient.post<ScrapOrderDto>(`/inventory/scraps/${id}/cancel`),
  deleteScrap: (id: string) => apiClient.delete<void>(`/inventory/scraps/${id}`),

  // Operation Types Configuration (Odoo 19 stock.picking.type parity)
  getOperationTypes: (params: { warehouseId?: string; type?: StockOperationType; search?: string; includeInactive?: boolean } = {}) =>
    apiClient.get<OperationTypeConfigDto[]>(`/inventory/operation-types${qs({ ...params })}`),
  getOperationType: (id: string) => apiClient.get<OperationTypeConfigDto>(`/inventory/operation-types/${id}`),
  createOperationType: (payload: CreateOperationTypeConfigPayload) =>
    apiClient.post<OperationTypeConfigDto>('/inventory/operation-types', payload),
  updateOperationType: (id: string, payload: UpdateOperationTypeConfigPayload) =>
    apiClient.put<OperationTypeConfigDto>(`/inventory/operation-types/${id}`, payload),

  // Reporting
  getMovesAnalysis: (params: QueryMovesAnalysisParams = {}) =>
    apiClient.get<StockMovesAnalysisDto>(`/inventory/reports/moves-analysis${qs({ ...params })}`),
  getMovements: (params: MovementQuery = {}) =>
    apiClient.get<PaginatedResult<StockMovementDto>>(`/inventory/movements${qs({ ...params })}`),
  getStock: (params: StockQuery = {}) => apiClient.get<PaginatedResult<StockBalanceRowDto>>(`/inventory/stock${qs({ ...params })}`),
  getProductStockSummary: (productId: string) =>
    apiClient.get<ProductStockSummaryDto>(`/inventory/products/${productId}/stock-summary`),
  getValuation: (params: ValuationQuery = {}) =>
    apiClient.get<StockValuationResponseDto>(`/inventory/valuation${qs({ ...params })}`),
  getValuationLayers: (params: ValuationLayersQuery = {}) =>
    apiClient.get<PaginatedResult<StockValuationLayerDto>>(`/inventory/valuation/layers${qs({ ...params })}`),

  // Sales / Purchase integration
  getSalesOrderOperations: (salesOrderId: string) =>
    apiClient.get<LinkedOperationsSummaryDto>(`/inventory/integrations/sales-orders/${salesOrderId}`),
  getPurchaseOrderOperations: (purchaseOrderId: string) =>
    apiClient.get<LinkedOperationsSummaryDto>(`/inventory/integrations/purchase-orders/${purchaseOrderId}`),
  createDeliveryForSalesOrder: (salesOrderId: string) =>
    apiClient.post<{ operation: LinkedOperationRef | null; created: boolean }>(`/inventory/integrations/sales-orders/${salesOrderId}/delivery`),
  createReceiptForPurchaseOrder: (purchaseOrderId: string) =>
    apiClient.post<{ operation: LinkedOperationRef | null; created: boolean }>(`/inventory/integrations/purchase-orders/${purchaseOrderId}/receipt`),
};
