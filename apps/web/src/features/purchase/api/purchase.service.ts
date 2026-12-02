import { apiClient } from '@/lib/api-client';
import type {
  PurchaseOrderListItemDto,
  PurchaseOrderDetailDto,
  PurchaseOverviewKpiDto,
  VendorProductPriceDto,
  PriceComparisonGroupDto,
  CreatePurchaseOrderPayload,
  UpdatePurchaseOrderPayload,
  ConfirmPurchaseOrderPayload,
  CreateVendorProductPricePayload,
  CreateAlternativeRfqPayload,
  PurchaseSettingsDto,
  PurchaseBulkAction,
  PurchaseBulkActionResultDto,
  PurchaseAnalysisDto,
  PurchaseAnalysisGroupBy,
} from '@nusa-erp/core-manifest';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');

export interface PurchaseQueryParams {
  search?: string;
  status?: string;
  /** RFQ stage (DRAFT + RFQ_SENT); the API accepts one status value only */
  isRfq?: boolean;
  /** Comma-separated statuses, e.g. PENDING,PARTIAL */
  receiptStatus?: string;
  invoiceStatus?: string;
  vendorId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedPurchaseOrdersResponse {
  items: PurchaseOrderListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const purchaseApiService = {
  // -------------------------------------------------------------
  // KPIS
  // -------------------------------------------------------------
  async getKpis(): Promise<PurchaseOverviewKpiDto> {
    return apiClient.get<PurchaseOverviewKpiDto>('/purchase/kpis');
  },

  // -------------------------------------------------------------
  // ORDERS & RFQS
  // -------------------------------------------------------------
  async getOrders(params?: PurchaseQueryParams): Promise<PaginatedPurchaseOrdersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.isRfq !== undefined) query.append('isRfq', String(params.isRfq));
      if (params.receiptStatus) query.append('receiptStatus', params.receiptStatus);
      if (params.invoiceStatus) query.append('invoiceStatus', params.invoiceStatus);
      if (params.vendorId) query.append('vendorId', params.vendorId);
      if (params.startDate) query.append('startDate', params.startDate);
      if (params.endDate) query.append('endDate', params.endDate);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedPurchaseOrdersResponse>(`/purchase/orders${qs ? `?${qs}` : ''}`);
  },

  async getOrderById(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.get<PurchaseOrderDetailDto>(`/purchase/orders/${id}`);
  },

  async createOrder(payload: CreatePurchaseOrderPayload): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>('/purchase/orders', payload);
  },

  async updateOrder(id: string, payload: UpdatePurchaseOrderPayload): Promise<PurchaseOrderDetailDto> {
    return apiClient.put<PurchaseOrderDetailDto>(`/purchase/orders/${id}`, payload);
  },

  async deleteOrder(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete<{ success: boolean; message: string }>(`/purchase/orders/${id}`);
  },

  // -------------------------------------------------------------
  // WORKFLOW LIFECYCLE
  // -------------------------------------------------------------
  async markAsSent(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/send`);
  },

  async confirmOrder(id: string, payload?: ConfirmPurchaseOrderPayload): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/confirm`, payload);
  },

  async approveOrder(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/approve`);
  },

  async lockOrder(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/lock`);
  },

  async unlockOrder(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/unlock`);
  },

  async resetToDraft(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/reset-to-draft`);
  },

  async duplicateOrder(id: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/duplicate`);
  },

  async bulkAction(action: PurchaseBulkAction, ids: string[], reason?: string): Promise<PurchaseBulkActionResultDto> {
    return apiClient.post<PurchaseBulkActionResultDto>(`/purchase/orders-bulk/${action}`, { ids, reason });
  },

  async getSettings(): Promise<PurchaseSettingsDto> {
    return apiClient.get<PurchaseSettingsDto>('/purchase/settings');
  },

  async saveSettings(payload: { doubleValidation: boolean; doubleValidationAmount: number; lockConfirmedOrders?: boolean }): Promise<PurchaseSettingsDto> {
    return apiClient.put<PurchaseSettingsDto>('/purchase/settings', payload);
  },

  async getAnalysis(params: { groupBy: PurchaseAnalysisGroupBy; startDate?: string; endDate?: string }): Promise<PurchaseAnalysisDto> {
    const q = new URLSearchParams({ groupBy: params.groupBy });
    if (params.startDate) q.append('startDate', params.startDate);
    if (params.endDate) q.append('endDate', params.endDate);
    return apiClient.get<PurchaseAnalysisDto>(`/purchase/reports/analysis?${q.toString()}`);
  },

  async cancelOrder(id: string, reason: string): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>(`/purchase/orders/${id}/cancel`, { reason });
  },

  // -------------------------------------------------------------
  // VENDOR PRICELISTS
  // -------------------------------------------------------------
  async getPricelists(params?: { vendorId?: string; productId?: string }): Promise<VendorProductPriceDto[]> {
    const query = new URLSearchParams();
    if (params?.vendorId) query.append('vendorId', params.vendorId);
    if (params?.productId) query.append('productId', params.productId);
    const qs = query.toString();
    return apiClient.get<VendorProductPriceDto[]>(`/purchase/pricelists${qs ? `?${qs}` : ''}`);
  },

  async createPricelist(payload: CreateVendorProductPricePayload): Promise<VendorProductPriceDto> {
    return apiClient.post<VendorProductPriceDto>('/purchase/pricelists', payload);
  },

  async updatePricelist(
    id: string,
    payload: Partial<CreateVendorProductPricePayload>,
  ): Promise<VendorProductPriceDto> {
    return apiClient.put<VendorProductPriceDto>(`/purchase/pricelists/${id}`, payload);
  },

  async deletePricelist(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete<{ success: boolean; message: string }>(`/purchase/pricelists/${id}`);
  },

  /** The vendor price for a line: its unit price is per the unit given (the product's own unit when none) */
  async getSuggestedVendorPrice(
    vendorId: string,
    productId: string,
    quantity?: number,
    uomId?: string,
    currencyCode?: string,
  ): Promise<VendorProductPriceDto | null> {
    const query = new URLSearchParams({ vendorId, productId });
    if (quantity) query.append('quantity', String(quantity));
    if (uomId) query.append('uomId', uomId);
    if (currencyCode) query.append('currencyCode', currencyCode);
    return apiClient.get<VendorProductPriceDto | null>(`/purchase/pricelists/suggest?${query.toString()}`);
  },

  // -------------------------------------------------------------
  // ALTERNATIVES & PRICE COMPARISON
  // -------------------------------------------------------------
  async createAlternative(payload: CreateAlternativeRfqPayload): Promise<PurchaseOrderDetailDto> {
    return apiClient.post<PurchaseOrderDetailDto>('/purchase/alternatives', payload);
  },

  async getPriceComparison(groupId: string): Promise<PriceComparisonGroupDto> {
    return apiClient.get<PriceComparisonGroupDto>(`/purchase/comparison/${groupId}`);
  },

  // -------------------------------------------------------------
  // PDF REPORT STREAMING
  // -------------------------------------------------------------
  getPdfDownloadUrl(id: string, type: 'rfq' | 'po' = 'po'): string {
    return `${API_BASE_URL}/purchase/orders/${id}/pdf?type=${type}`;
  },
};
