/**
 * Sales Module Types & DTO Contracts
 * Shared between backend API core and frontend applications.
 */

export type SalesOrderStatus = 'DRAFT' | 'SENT' | 'CONFIRMED' | 'CANCELLED';

export interface SalesOrderLineDto {
  id: string;
  salesOrderId: string;
  sequence: number;
  productId: string | null;
  productNameSnapshot: string;
  productSkuSnapshot: string | null;
  description: string | null;
  quantity: string; // e.g. "5.0000"
  uomId: string;
  uomNameSnapshot: string;
  unitPrice: string; // e.g. "250000.00"
  discountPercent: string; // e.g. "5.00"
  subtotal: string; // Gross line amount e.g. "1250000.00"
  discountAmount: string; // Discount value e.g. "62500.00"
  totalAmount: string; // Net line amount e.g. "1187500.00"
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderListItemDto {
  id: string;
  companyId: string;
  documentNumber: string;
  customerId: string;
  customerName: string;
  opportunityId: string | null;
  opportunityTitle?: string | null;
  status: SalesOrderStatus;
  quotationDate: string;
  expirationDate: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  currencyCode: string;
  subtotal: string; // Gross sum before discounts
  discountTotal: string; // Total discounts applied
  totalAmount: string; // Net total payable
  linesCount?: number;
  version: number;
  createdById: string | null;
  creatorName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderDetailDto extends SalesOrderListItemDto {
  customerAddressSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  customerEmailSnapshot: string | null;
  notes: string | null;
  termsAndConditions: string | null;
  lines: SalesOrderLineDto[];
  customer?: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
  } | null;
  opportunity?: {
    id: string;
    title: string;
  } | null;
  creator?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface PaginatedSalesOrdersResponse {
  data: SalesOrderListItemDto[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface SalesDashboardMetricsDto {
  totalDraftQuotations: number;
  totalSentQuotations: number;
  totalConfirmedOrders: number;
  totalCancelledOrders: number;
  totalConfirmedAmount: string;
  totalSentQuotationsAmount: string;
  recentOrders: SalesOrderListItemDto[];
}

export interface CreateSalesOrderLineInput {
  sequence?: number;
  productId?: string | null;
  description?: string | null;
  quantity: number | string;
  uomId: string;
  unitPrice: number | string;
  discountPercent?: number | string;
}

export interface CreateSalesOrderInput {
  customerId: string;
  opportunityId?: string | null;
  quotationDate?: string;
  expirationDate?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  lines: CreateSalesOrderLineInput[];
}

export interface UpdateSalesOrderInput {
  customerId?: string;
  opportunityId?: string | null;
  quotationDate?: string;
  expirationDate?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  lines?: CreateSalesOrderLineInput[];
}

export interface CancelSalesOrderInput {
  reason: string;
}
