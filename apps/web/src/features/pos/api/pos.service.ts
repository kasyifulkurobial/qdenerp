import { apiClient } from '@/lib/api-client';
import type {
  CalculateRewardsPayload,
  CalculateRewardsResultDto,
  PosLoyaltyProgramDto,
  PosLoyaltyProgramPayload,
  CloseSessionPayload,
  OpenSessionPayload,
  PosCatalogDto,
  PosCatalogItemDto,
  PosCheckoutPayload,
  PosOrderDetailDto,
  PosOrderPage,
  PosOrderStatus,
  PosOverviewDto,
  PosPaymentMethodDto,
  PosPaymentMethodPayload,
  PosPaymentPage,
  PosPaymentType,
  PosRefundPayload,
  PosRegisterDto,
  PosRegisterPayload,
  PosRelatedOrdersDto,
  PosReportDto,
  PosSessionPage,
  PosSessionStatus,
  PosSessionSummaryDto,
  PosLotDto,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export interface PosOrderQuery {
  status?: PosOrderStatus;
  sessionId?: string;
  registerId?: string;
  customerId?: string;
  productId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

const apiBase = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1';

export const posApi = {
  getOverview: () => apiClient.get<PosOverviewDto>('/pos/overview'),

  getRegisters: () => apiClient.get<PosRegisterDto[]>('/pos/registers'),
  getRegister: (id: string) => apiClient.get<PosRegisterDto>(`/pos/registers/${id}`),
  createRegister: (payload: PosRegisterPayload) => apiClient.post<PosRegisterDto>('/pos/registers', payload),
  updateRegister: (id: string, payload: PosRegisterPayload) => apiClient.put<PosRegisterDto>(`/pos/registers/${id}`, payload),
  getCatalog: (registerId: string, params: { search?: string; categoryId?: string } = {}) =>
    apiClient.get<PosCatalogDto>(`/pos/registers/${registerId}/catalog${qs({ ...params })}`),
  /** The lots of a tracked product the register can sell now, earliest expiry first */
  getLots: (registerId: string, productId: string) => apiClient.get<PosLotDto[]>(`/pos/registers/${registerId}/lots${qs({ productId })}`),
  lookup: (registerId: string, code: string) => apiClient.get<PosCatalogItemDto>(`/pos/registers/${registerId}/lookup${qs({ code })}`),

  getPaymentMethods: () => apiClient.get<PosPaymentMethodDto[]>('/pos/payment-methods'),
  createPaymentMethod: (payload: PosPaymentMethodPayload) => apiClient.post<PosPaymentMethodDto[]>('/pos/payment-methods', payload),
  updatePaymentMethod: (id: string, payload: PosPaymentMethodPayload) => apiClient.put<PosPaymentMethodDto[]>(`/pos/payment-methods/${id}`, payload),

  getSessions: (params: { registerId?: string; status?: PosSessionStatus; page?: number; limit?: number } = {}) =>
    apiClient.get<PosSessionPage>(`/pos/sessions${qs({ ...params })}`),
  getSession: (id: string) => apiClient.get<PosSessionSummaryDto>(`/pos/sessions/${id}`),
  openSession: (payload: OpenSessionPayload) => apiClient.post<PosSessionSummaryDto>('/pos/sessions', payload),
  startClosing: (id: string, version: number) => apiClient.post<PosSessionSummaryDto>(`/pos/sessions/${id}/closing`, { version }),
  resumeSession: (id: string, version: number) => apiClient.post<PosSessionSummaryDto>(`/pos/sessions/${id}/resume`, { version }),
  closeSession: (id: string, payload: CloseSessionPayload) => apiClient.post<PosSessionSummaryDto>(`/pos/sessions/${id}/close`, payload),

  getOrders: (params: PosOrderQuery = {}) => apiClient.get<PosOrderPage>(`/pos/orders${qs({ ...params })}`),
  getOrder: (id: string) => apiClient.get<PosOrderDetailDto>(`/pos/orders/${id}`),
  getOrderByKey: (key: string) => apiClient.get<PosOrderDetailDto>(`/pos/orders/by-key/${key}`),
  getLoyaltyManage: () => apiClient.get<Array<PosLoyaltyProgramDto & { uses: number }>>('/pos/loyalty/manage'),
  getLoyaltyProgram: (id: string) => apiClient.get<PosLoyaltyProgramDto>(`/pos/loyalty/manage/${id}`),
  createLoyaltyProgram: (payload: PosLoyaltyProgramPayload) => apiClient.post<PosLoyaltyProgramDto>('/pos/loyalty/manage', payload),
  updateLoyaltyProgram: (id: string, payload: PosLoyaltyProgramPayload) => apiClient.put<PosLoyaltyProgramDto>(`/pos/loyalty/manage/${id}`, payload),
  calculateRewards: (payload: CalculateRewardsPayload) => apiClient.post<CalculateRewardsResultDto>('/pos/loyalty/calculate-rewards', payload),
  checkout: (payload: PosCheckoutPayload) => apiClient.post<PosOrderDetailDto>('/pos/orders', payload),
  verifyPayment: (orderId: string, paymentId: string, version: number, reference: string) =>
    apiClient.post<PosOrderDetailDto>(`/pos/orders/${orderId}/payments/${paymentId}/verify`, { version, reference }),
  cancelOrder: (id: string, version: number, reason: string) => apiClient.post<PosOrderDetailDto>(`/pos/orders/${id}/cancel`, { version, reason }),
  refund: (id: string, payload: PosRefundPayload) => apiClient.post<PosOrderDetailDto>(`/pos/orders/${id}/refunds`, payload),
  /** A4 receipt served by the authenticated API (session cookie). */
  receiptPdfUrl: (id: string) => `${apiBase}/pos/orders/${id}/pdf`,

  getPayments: (params: { methodType?: PosPaymentType; verificationStatus?: 'PENDING' | 'VERIFIED'; sessionId?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<PosPaymentPage>(`/pos/payments${qs({ ...params })}`),
  getReport: (params: { dateFrom?: string; dateTo?: string; registerId?: string } = {}) => apiClient.get<PosReportDto>(`/pos/reports/summary${qs({ ...params })}`),

  getProductOrders: (productId: string) => apiClient.get<PosRelatedOrdersDto>(`/pos/integrations/products/${productId}`),
  getContactOrders: (contactId: string) => apiClient.get<PosRelatedOrdersDto>(`/pos/integrations/contacts/${contactId}`),
};
