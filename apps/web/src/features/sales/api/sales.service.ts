import { apiClient } from '@/lib/api-client';
import type {
  SalesOrderListItemDto,
  SalesOrderDetailDto,
  PaginatedSalesOrdersResponse,
  SalesDashboardMetricsDto,
  CreateSalesOrderInput,
  UpdateSalesOrderInput,
  CancelSalesOrderInput,
  SubscriptionPlanDto,
  SubscriptionCloseReasonDto,
  SubscriptionListItemDto,
  SubscriptionSummaryKpiDto,
  ProcessRecurringInvoicesResultDto,
  CreateSubscriptionPlanPayload,
  UpdateSubscriptionPlanPayload,
  CreateSubscriptionCloseReasonPayload,
  UpdateSubscriptionCloseReasonPayload,
} from '@nusa-erp/core-manifest';

export interface SalesQueryParams {
  search?: string;
  status?: string;
  customerId?: string;
  opportunityId?: string;
  /** Quotations created from a CRM opportunity only (quotations list). */
  fromOpportunity?: boolean;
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
      if (params.opportunityId) query.append('opportunityId', params.opportunityId);
      if (params.fromOpportunity) query.append('fromOpportunity', 'true');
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
      if (params.opportunityId) query.append('opportunityId', params.opportunityId);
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

  // -------------------------------------------------------------
  // TO INVOICE & WORKFLOW (Phase 18.2)
  // -------------------------------------------------------------
  async getOrdersToInvoice(params?: SalesQueryParams): Promise<PaginatedSalesOrdersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.customerId) query.append('customerId', params.customerId);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedSalesOrdersResponse>(`/sales/orders/to-invoice${qs ? `?${qs}` : ''}`);
  },

  async lockOrder(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/lock`);
  },

  async unlockOrder(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/unlock`);
  },

  async setToQuotation(id: string): Promise<SalesOrderDetailDto> {
    return apiClient.post<SalesOrderDetailDto>(`/sales/orders/${id}/set-to-quotation`);
  },

  async sendOrderEmail(id: string, payload: any): Promise<any> {
    return apiClient.post<any>(`/sales/orders/${id}/send-email`, payload);
  },

  async getWhatsAppShare(id: string): Promise<any> {
    return apiClient.get<any>(`/sales/orders/${id}/whatsapp-share`);
  },

  // -------------------------------------------------------------
  // QUOTATION TEMPLATES (Phase 18.2)
  // -------------------------------------------------------------
  async getQuotationTemplates(): Promise<any[]> {
    return apiClient.get<any[]>('/sales/quotation-templates');
  },

  async getQuotationTemplateById(id: string): Promise<any> {
    return apiClient.get<any>(`/sales/quotation-templates/${id}`);
  },

  async createQuotationTemplate(payload: any): Promise<any> {
    return apiClient.post<any>('/sales/quotation-templates', payload);
  },

  async updateQuotationTemplate(id: string, payload: any): Promise<any> {
    return apiClient.put<any>(`/sales/quotation-templates/${id}`, payload);
  },

  async deleteQuotationTemplate(id: string): Promise<{ success: boolean; id: string }> {
    return apiClient.delete<{ success: boolean; id: string }>(`/sales/quotation-templates/${id}`);
  },

  async getSalesCustomers(params?: { search?: string; hasOrdersOnly?: boolean; page?: number; limit?: number }): Promise<any> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.hasOrdersOnly !== undefined) query.append('hasOrdersOnly', String(params.hasOrdersOnly));
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
    }
    const qs = query.toString();
    return apiClient.get<any>(`/sales/customers${qs ? `?${qs}` : ''}`);
  },

  async getOrdersToUpsell(params?: SalesQueryParams): Promise<PaginatedSalesOrdersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.customerId) query.append('customerId', params.customerId);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedSalesOrdersResponse>(`/sales/orders/upselling${qs ? `?${qs}` : ''}`);
  },


  async getLoyaltyPrograms(params?: { search?: string; programType?: string; isActive?: boolean }): Promise<any[]> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.programType) query.append('programType', params.programType);
      if (params.isActive !== undefined) query.append('isActive', String(params.isActive));
    }
    const qs = query.toString();
    return apiClient.get<any[]>('/sales/loyalty-programs' + (qs ? '?' + qs : ''));
  },

  async createLoyaltyProgram(payload: any): Promise<any> {
    return apiClient.post<any>('/sales/loyalty-programs', payload);
  },

  async deleteLoyaltyProgram(id: string): Promise<any> {
    return apiClient.delete<any>('/sales/loyalty-programs/' + id);
  },

  async getReportingBreakdown(params?: { groupBy?: 'sales' | 'salesperson' | 'product' | 'customer'; startDate?: string; endDate?: string }): Promise<any> {
    const query = new URLSearchParams();
    if (params) {
      if (params.groupBy) query.append('groupBy', params.groupBy);
      if (params.startDate) query.append('startDate', params.startDate);
      if (params.endDate) query.append('endDate', params.endDate);
    }
    const qs = query.toString();
    return apiClient.get<any>(`/sales/reports/breakdown${qs ? `?${qs}` : ''}`);
  },

  // -------------------------------------------------------------
  // SUBSCRIPTIONS & RECURRING BILLING (Phase 18.6)
  // -------------------------------------------------------------
  async getSubscriptions(params?: {
    search?: string;
    status?: string;
    subscriptionState?: string;
    planId?: string;
    customerId?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: SubscriptionListItemDto[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.subscriptionState) query.append('subscriptionState', params.subscriptionState);
      if (params.planId) query.append('planId', params.planId);
      if (params.customerId) query.append('customerId', params.customerId);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
    }
    const qs = query.toString();
    return apiClient.get('/sales/subscriptions' + (qs ? '?' + qs : ''));
  },

  async getSubscriptionKpis(): Promise<SubscriptionSummaryKpiDto> {
    return apiClient.get<SubscriptionSummaryKpiDto>('/sales/subscriptions/kpis');
  },

  async pauseSubscription(id: string): Promise<any> {
    return apiClient.post('/sales/subscriptions/' + id + '/pause');
  },

  async resumeSubscription(id: string): Promise<any> {
    return apiClient.post('/sales/subscriptions/' + id + '/resume');
  },

  async closeSubscription(id: string, payload: { closeReasonId: string; closeReasonDetail?: string }): Promise<any> {
    return apiClient.post('/sales/subscriptions/' + id + '/close', payload);
  },

  async renewSubscription(id: string): Promise<any> {
    return apiClient.post('/sales/subscriptions/' + id + '/renew');
  },

  async generateSubscriptionInvoice(id: string): Promise<{ invoice: any; created: boolean; nextInvoiceDate: string }> {
    return apiClient.post('/sales/subscriptions/' + id + '/generate-invoice');
  },

  async updateSubscriptionSettings(id: string, payload: { planId?: string; nextInvoiceDate?: string; subscriptionEndDate?: string | null }): Promise<any> {
    return apiClient.patch('/sales/subscriptions/' + id + '/settings', payload);
  },

  async processDueRecurringInvoices(): Promise<ProcessRecurringInvoicesResultDto> {
    return apiClient.post<ProcessRecurringInvoicesResultDto>('/sales/subscriptions/process-recurring');
  },

  // -------------------------------------------------------------
  // SUBSCRIPTION PLANS
  // -------------------------------------------------------------
  async getSubscriptionPlans(): Promise<SubscriptionPlanDto[]> {
    return apiClient.get<SubscriptionPlanDto[]>('/sales/subscriptions/plans');
  },

  async createSubscriptionPlan(payload: CreateSubscriptionPlanPayload): Promise<SubscriptionPlanDto> {
    return apiClient.post<SubscriptionPlanDto>('/sales/subscriptions/plans', payload);
  },

  async updateSubscriptionPlan(id: string, payload: UpdateSubscriptionPlanPayload): Promise<SubscriptionPlanDto> {
    return apiClient.patch<SubscriptionPlanDto>('/sales/subscriptions/plans/' + id, payload);
  },

  async deleteSubscriptionPlan(id: string): Promise<{ success: boolean }> {
    return apiClient.delete('/sales/subscriptions/plans/' + id);
  },

  // -------------------------------------------------------------
  // SUBSCRIPTION CLOSE REASONS
  // -------------------------------------------------------------
  async getSubscriptionCloseReasons(): Promise<SubscriptionCloseReasonDto[]> {
    return apiClient.get<SubscriptionCloseReasonDto[]>('/sales/subscriptions/close-reasons');
  },

  async createSubscriptionCloseReason(payload: CreateSubscriptionCloseReasonPayload): Promise<SubscriptionCloseReasonDto> {
    return apiClient.post<SubscriptionCloseReasonDto>('/sales/subscriptions/close-reasons', payload);
  },

  async updateSubscriptionCloseReason(id: string, payload: UpdateSubscriptionCloseReasonPayload): Promise<SubscriptionCloseReasonDto> {
    return apiClient.patch<SubscriptionCloseReasonDto>('/sales/subscriptions/close-reasons/' + id, payload);
  },

  async deleteSubscriptionCloseReason(id: string): Promise<{ success: boolean }> {
    return apiClient.delete('/sales/subscriptions/close-reasons/' + id);
  },

  getPdfDownloadUrl(id: string, type: 'quotation' | 'order' = 'order'): string {
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1';
    return `${apiBase}/sales/orders/${id}/pdf?type=${type}`;
  },
};
