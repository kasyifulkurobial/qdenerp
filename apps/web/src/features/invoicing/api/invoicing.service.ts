import { apiClient } from '@/lib/api-client';
import type {
  CancelInvoicePayload,
  CancelPaymentPayload,
  ContactInvoicingSummaryDto,
  CreateBillFromPurchaseOrderPayload,
  CreateInvoiceFromSalesOrderPayload,
  CreateInvoicePayload,
  CreatePaymentJournalPayload,
  FinancialAccountDto,
  FinancialJournalDto,
  GeneratedInvoiceResult,
  InvoiceDetailDto,
  InvoiceDocumentType,
  InvoiceListItemDto,
  InvoicePaymentState,
  InvoiceStatus,
  InvoicingOverviewDto,
  OrderInvoicingSummaryDto,
  PaginatedResult,
  PartnerBalanceRowDto,
  PaymentDetailDto,
  PaymentDirection,
  PaymentListItemDto,
  PaymentStatus,
  RegisterPaymentPayload,
  UpdateInvoicePayload,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export type DocumentGroup = 'customer' | 'vendor' | 'credit';

export interface InvoiceQuery {
  group?: DocumentGroup;
  documentType?: InvoiceDocumentType;
  status?: InvoiceStatus;
  paymentState?: InvoicePaymentState;
  downPayment?: boolean;
  partnerId?: string;
  salesOrderId?: string;
  purchaseOrderId?: string;
  originInvoiceId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaymentQuery {
  direction?: PaymentDirection;
  status?: PaymentStatus;
  partnerId?: string;
  invoiceId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

const apiBase = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1';

export const invoicingApi = {
  getOverview: () => apiClient.get<InvoicingOverviewDto>('/invoicing/overview'),
  getPartnerBalances: (side: 'CUSTOMER' | 'VENDOR') => apiClient.get<PartnerBalanceRowDto[]>(`/invoicing/reports/partner-balances${qs({ side })}`),

  getInvoices: (params: InvoiceQuery = {}) => apiClient.get<PaginatedResult<InvoiceListItemDto>>(`/invoicing/invoices${qs({ ...params })}`),
  getInvoice: (id: string) => apiClient.get<InvoiceDetailDto>(`/invoicing/invoices/${id}`),
  createInvoice: (payload: CreateInvoicePayload) => apiClient.post<InvoiceDetailDto>('/invoicing/invoices', payload),
  updateInvoice: (id: string, payload: UpdateInvoicePayload) => apiClient.put<InvoiceDetailDto>(`/invoicing/invoices/${id}`, payload),
  postInvoice: (id: string, version: number) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/post`, { version }),
  cancelInvoice: (id: string, payload: CancelInvoicePayload) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/cancel`, payload),
  createCreditNote: (id: string) => apiClient.post<GeneratedInvoiceResult>(`/invoicing/invoices/${id}/credit-note`),
  /** PDFs are served by the authenticated API (session cookie); never from a public URL. */
  invoicePdfUrl: (id: string) => `${apiBase}/invoicing/invoices/${id}/pdf`,

  getPayments: (params: PaymentQuery = {}) => apiClient.get<PaginatedResult<PaymentListItemDto>>(`/invoicing/payments${qs({ ...params })}`),
  getPayment: (id: string) => apiClient.get<PaymentDetailDto>(`/invoicing/payments/${id}`),
  registerPayment: (payload: RegisterPaymentPayload) => apiClient.post<PaymentDetailDto>('/invoicing/payments', payload),
  cancelPayment: (id: string, payload: CancelPaymentPayload) => apiClient.post<PaymentDetailDto>(`/invoicing/payments/${id}/cancel`, payload),
  paymentPdfUrl: (id: string) => `${apiBase}/invoicing/payments/${id}/pdf`,

  getSalesOrderSummary: (id: string) => apiClient.get<OrderInvoicingSummaryDto>(`/invoicing/integrations/sales-orders/${id}`),
  invoiceSalesOrder: (id: string, payload: CreateInvoiceFromSalesOrderPayload) =>
    apiClient.post<GeneratedInvoiceResult>(`/invoicing/integrations/sales-orders/${id}/invoice`, payload),
  getPurchaseOrderSummary: (id: string) => apiClient.get<OrderInvoicingSummaryDto>(`/invoicing/integrations/purchase-orders/${id}`),
  billPurchaseOrder: (id: string, payload: CreateBillFromPurchaseOrderPayload) =>
    apiClient.post<GeneratedInvoiceResult>(`/invoicing/integrations/purchase-orders/${id}/bill`, payload),
  getContactSummary: (id: string) => apiClient.get<ContactInvoicingSummaryDto>(`/invoicing/integrations/contacts/${id}`),

  getAccounts: () => apiClient.get<FinancialAccountDto[]>('/invoicing/accounts'),
  renameAccount: (id: string, name: string) => apiClient.put<FinancialAccountDto[]>(`/invoicing/accounts/${id}`, { name }),
  getJournals: () => apiClient.get<FinancialJournalDto[]>('/invoicing/journals'),
  createJournal: (payload: CreatePaymentJournalPayload) => apiClient.post<FinancialJournalDto[]>('/invoicing/journals', payload),
};
