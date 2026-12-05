import { apiClient } from '@/lib/api-client';
import type {
  AgedPartnerBalanceDto,
  ApplyCreditPayload,
  RefundPaymentPayload,
  CancelInvoicePayload,
  CancelPaymentPayload,
  ContactInvoicingSummaryDto,
  CreateBillFromPurchaseOrderPayload,
  CreateInvoiceFromSalesOrderPayload,
  CreateInvoicePayload,
  CreatePaymentJournalPayload,
  EfakturExportResult,
  EfakturListDto,
  EfakturRowDto,
  FinancialAccountDto,
  FinancialJournalDto,
  GeneratedInvoiceResult,
  OutstandingCreditDto,
  InvoiceDetailDto,
  InvoiceDocumentType,
  InvoiceListItemDto,
  InvoicePaymentState,
  InvoiceStatus,
  InvoicingOverviewDto,
  OrderInvoicingSummaryDto,
  PaginatedResult,
  PartnerBalanceRowDto,
  PartnerLedgerDto,
  PaymentDetailDto,
  PaymentDirection,
  PaymentListItemDto,
  PaymentStatus,
  RegisterPaymentPayload,
  TaxPeriodSummaryDto,
  UpdateEfakturPayload,
  UpdateInvoicePayload,
  UpdateWithholdingCertificatePayload,
  WithholdingCertificateDirection,
  WithholdingCertificateDto,
  WithholdingCertificateStatus,
  WithholdingTaxType,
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
  /** 'true': only the payments that still hold an amount not applied to a document (credits of a partner) */
  unallocated?: 'true';
  direction?: PaymentDirection;
  status?: PaymentStatus;
  partnerId?: string;
  invoiceId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface WithholdingCertificateQuery {
  direction?: WithholdingCertificateDirection;
  taxType?: WithholdingTaxType;
  status?: WithholdingCertificateStatus;
  from?: string;
  to?: string;
  search?: string;
}

const apiBase = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1';

export const invoicingApi = {
  // e-Faktur Coretax (Phase 17.3)
  getEfaktur: (from?: string, to?: string) => apiClient.get<EfakturListDto>(`/invoicing/efaktur${qs({ from, to })}`),
  exportEfaktur: (invoiceIds: string[]) => apiClient.post<EfakturExportResult>('/invoicing/efaktur/export', { invoiceIds }),
  updateEfaktur: (id: string, payload: UpdateEfakturPayload) => apiClient.patch<EfakturRowDto>(`/invoicing/invoices/${id}/efaktur`, payload),

  // Register Bukti Potong & SPT Masa PPh/PPN Summary (Phase 18.4a)
  getWithholdingCertificates: (params: WithholdingCertificateQuery = {}) =>
    apiClient.get<WithholdingCertificateDto[]>(`/invoicing/withholding-certificates${qs({ ...params })}`),
  getWithholdingSummary: (from?: string, to?: string) =>
    apiClient.get<TaxPeriodSummaryDto>(`/invoicing/withholding-certificates/summary${qs({ from, to })}`),
  updateWithholdingCertificate: (id: string, payload: UpdateWithholdingCertificatePayload) =>
    apiClient.patch<WithholdingCertificateDto>(`/invoicing/withholding-certificates/${id}`, payload),

  getOverview: () => apiClient.get<InvoicingOverviewDto>('/invoicing/overview'),
  getPartnerBalances: (side: 'CUSTOMER' | 'VENDOR', asOf?: string) =>
    apiClient.get<PartnerBalanceRowDto[]>(`/invoicing/reports/partner-balances${qs({ side, asOf })}`),
  getAgedBalances: (side: 'CUSTOMER' | 'VENDOR', asOf?: string) =>
    apiClient.get<AgedPartnerBalanceDto>(`/invoicing/reports/aged-balances${qs({ side, asOf })}`),
  getPartnerLedger: (params: { side?: 'CUSTOMER' | 'VENDOR' | 'ALL'; partnerId?: string; dateFrom?: string; dateTo?: string } = {}) =>
    apiClient.get<PartnerLedgerDto>(`/invoicing/reports/partner-ledger${qs({ ...params })}`),

  getInvoices: (params: InvoiceQuery = {}) => apiClient.get<PaginatedResult<InvoiceListItemDto>>(`/invoicing/invoices${qs({ ...params })}`),
  getInvoice: (id: string) => apiClient.get<InvoiceDetailDto>(`/invoicing/invoices/${id}`),
  createInvoice: (payload: CreateInvoicePayload) => apiClient.post<InvoiceDetailDto>('/invoicing/invoices', payload),
  updateInvoice: (id: string, payload: UpdateInvoicePayload) => apiClient.put<InvoiceDetailDto>(`/invoicing/invoices/${id}`, payload),
  postInvoice: (id: string, version: number) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/post`, { version }),
  cancelInvoice: (id: string, payload: CancelInvoicePayload) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/cancel`, payload),
  deleteInvoice: (id: string) => apiClient.delete<unknown>(`/invoicing/invoices/${id}`),
  duplicateInvoice: (id: string) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/duplicate`),
  resetInvoiceToDraft: (id: string, version: number) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/reset-to-draft`, { version }),
  getInvoiceCredits: (id: string) => apiClient.get<OutstandingCreditDto[]>(`/invoicing/invoices/${id}/credits`),
  applyCredit: (id: string, payload: ApplyCreditPayload) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/credits`, payload),
  removeCredit: (id: string, allocationId: string) => apiClient.post<InvoiceDetailDto>(`/invoicing/invoices/${id}/credits/${allocationId}/remove`),
  createCreditNote: (id: string) => apiClient.post<GeneratedInvoiceResult>(`/invoicing/invoices/${id}/credit-note`),
  /** PDFs are served by the authenticated API (session cookie); never from a public URL. */
  invoicePdfUrl: (id: string) => `${apiBase}/invoicing/invoices/${id}/pdf`,

  getPayments: (params: PaymentQuery = {}) => apiClient.get<PaginatedResult<PaymentListItemDto>>(`/invoicing/payments${qs({ ...params })}`),
  getPayment: (id: string) => apiClient.get<PaymentDetailDto>(`/invoicing/payments/${id}`),
  registerPayment: (payload: RegisterPaymentPayload) => apiClient.post<PaymentDetailDto>('/invoicing/payments', payload),
  refundPayment: (id: string, payload: RefundPaymentPayload) => apiClient.post<PaymentDetailDto>(`/invoicing/payments/${id}/refund`, payload),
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
