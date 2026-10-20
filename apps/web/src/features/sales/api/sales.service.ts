import { apiClient } from '@/lib/api-client';
import type {
  SalesOrderListItemDto,
  SalesOrderDetailDto,
  PaginatedSalesOrdersResponse,
  SalesDashboardMetricsDto,
  CreateSalesOrderInput,
  UpdateSalesOrderInput,
  CancelSalesOrderInput,
} from '@nusa-erp/core-manifest';

export interface SalesQueryParams {
  search?: string;
  status?: string;
  customerId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export const salesApiService = {
  // -------------------------------------------------------------
  // DASHBOARD METRICS
  // -------------------------------------------------------------
  async getDashboard(): Promise<SalesDashboardMetricsDto> {
    return apiClient.get<SalesDashboardMetricsDto>('/sales/dashboard');
  },

  // -------------------------------------------------------------
  // QUOTATIONS
  // -------------------------------------------------------------
  async getQuotations(params?: SalesQueryParams): Promise<PaginatedSalesOrdersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.customerId) query.append('customerId', params.customerId);
      if (params.startDate) query.append('startDate', params.startDate);
      if (params.endDate) query.append('endDate', params.endDate);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedSalesOrdersResponse>(`/sales/quotations${qs ? `?${qs}` : ''}`);
  },

  // -------------------------------------------------------------
  // ORDERS
  // -------------------------------------------------------------
  async getOrders(params?: SalesQueryParams): Promise<PaginatedSalesOrdersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.customerId) query.append('customerId', params.customerId);
      if (params.startDate) query.append('startDate', params.startDate);
      if (params.endDate) query.append('endDate', params.endDate);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedSalesOrdersResponse>(`/sales/orders${qs ? `?${qs}` : ''}`);
  },

  async getOrderById(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.get<SalesOrderDetailDto>(`/sales/orders/${id}`);
  },

  async createOrder(payload: CreateSalesOrderInput): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>('/sales/orders', payload);
  },

  async updateOrder(id: string, payload: UpdateSalesOrderInput): Promise<SalesOrderDetailDto> {
    return apiClient.patch<SalesOrderDetailDto>(`/sales/orders/${id}`, payload);
  },

  async markAsSent(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/mark-sent`);
  },

  async confirmOrder(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/confirm`);
  },

  async cancelOrder(id: string, payload: CancelSalesOrderInput): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/cancel`, payload);
  },
};
