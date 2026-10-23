import { apiClient } from '@/lib/api-client';
import type {
  CancelStockOperationPayload,
  CreateStockLocationPayload,
  CreateStockOperationPayload,
  CreateWarehousePayload,
  InventoryOverviewDto,
  LinkedOperationRef,
  LinkedOperationsSummaryDto,
  PaginatedResult,
  ProductStockSummaryDto,
  StockBalanceRowDto,
  StockLocationDto,
  StockLocationType,
  StockMovementDto,
  StockOperationDetailDto,
  StockOperationListItemDto,
  StockOperationStatus,
  StockOperationType,
  StockReportGroupBy,
  UpdateStockLocationPayload,
  UpdateStockOperationPayload,
  UpdateWarehousePayload,
  ValidateStockOperationPayload,
  ValidateStockOperationResult,
  WarehouseDto,
} from '@nusa-erp/core-manifest';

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
  search?: string;
  salesOrderId?: string;
  purchaseOrderId?: string;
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
  markReady: (id: string, version: number) => apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/ready`, { version }),
  unreserve: (id: string, version: number) => apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/unreserve`, { version }),
  validate: (id: string, payload: ValidateStockOperationPayload) =>
    apiClient.post<ValidateStockOperationResult>(`/inventory/operations/${id}/validate`, payload),
  cancel: (id: string, payload: CancelStockOperationPayload) =>
    apiClient.post<StockOperationDetailDto>(`/inventory/operations/${id}/cancel`, payload),

  // Reporting
  getMovements: (params: MovementQuery = {}) =>
    apiClient.get<PaginatedResult<StockMovementDto>>(`/inventory/movements${qs({ ...params })}`),
  getStock: (params: StockQuery = {}) => apiClient.get<PaginatedResult<StockBalanceRowDto>>(`/inventory/stock${qs({ ...params })}`),
  getProductStockSummary: (productId: string) =>
    apiClient.get<ProductStockSummaryDto>(`/inventory/products/${productId}/stock-summary`),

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
