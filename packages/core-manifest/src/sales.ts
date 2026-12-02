import type { TaxedDocumentFields, TaxedLineFields } from './tax-calc.js';
import type { SubscriptionState } from './subscriptions.js';
/**
 * Sales Module Types & DTO Contracts
 * Shared between backend API core and frontend applications.
 */

export type SalesOrderStatus = 'DRAFT' | 'SENT' | 'CONFIRMED' | 'CANCELLED';
export type SalesOrderLineType = 'PRODUCT' | 'SECTION' | 'NOTE';
export type SalesOrderInvoiceStatus = 'NOTHING' | 'TO_INVOICE' | 'INVOICED' | 'UPSELLING';

/** Tax fields (Phase 17.2) via TaxedLineFields. */
export interface SalesOrderLineDto extends TaxedLineFields {
  analyticDistribution?: Record<string, number> | null;
  id: string;
  salesOrderId: string;
  sequence: number;
  lineType: SalesOrderLineType;
  isOptional: boolean;
  productId: string | null;
  productNameSnapshot: string;
  productSkuSnapshot: string | null;
  description: string | null;
  quantity: string; // e.g. "5.0000"
  uomId: string | null;
  uomNameSnapshot: string | null;
  unitPrice: string; // e.g. "250000.00"
  discountPercent: string; // e.g. "5.00"
  subtotal: string; // Gross line amount e.g. "1250000.00"
  discountAmount: string; // Discount value e.g. "62500.00"
  totalAmount: string; // Net line amount e.g. "1187500.00"
  costPrice?: string; // Unit cost price e.g. "180000.00"
  margin?: string; // Line margin e.g. "350000.00"
  marginPercent?: string; // Line margin % e.g. "29.47"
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
  salespersonId?: string | null;
  salespersonName?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  customerReference?: string | null;
  paymentTermId?: string | null;
  paymentTermName?: string | null;
  priceListId?: string | null;
  priceListName?: string | null;
  warehouseId?: string | null;
  warehouseName?: string | null;
  deliveryDate?: string | null;
  sourceDocument?: string | null;
  tags?: Array<{ id: string; name: string; colorHex: string }>;
  status: SalesOrderStatus;
  invoiceStatus: SalesOrderInvoiceStatus;
  isLocked: boolean;
  lockedAt?: string | null;
  lockedById?: string | null;
  templateId?: string | null;
  templateName?: string | null;
  quotationDate: string;
  expirationDate: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  currencyCode: string;
  subtotal: string; // Gross sum before discounts
  discountTotal: string; // Total discounts applied
  totalAmount: string; // Net total payable
  margin?: string; // Order aggregate margin e.g. "2500000.00"
  marginPercent?: string; // Order margin % e.g. "22.50"
  linesCount?: number;
  version: number;
  isSubscription?: boolean;
  subscriptionPlanId?: string | null;
  subscriptionPlanName?: string | null;
  subscriptionState?: SubscriptionState | null;
  subscriptionStartDate?: string | null;
  nextInvoiceDate?: string | null;
  subscriptionEndDate?: string | null;
  recurringMonthly?: string | null;
  createdById: string | null;
  creatorName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderDetailDto extends SalesOrderListItemDto, TaxedDocumentFields {
  customerAddressSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  customerEmailSnapshot: string | null;
  invoiceAddressSnapshot?: string | null;
  deliveryAddressSnapshot?: string | null;
  utmCampaignId?: string | null;
  utmCampaignName?: string | null;
  utmMediumId?: string | null;
  utmMediumName?: string | null;
  utmSourceId?: string | null;
  utmSourceName?: string | null;
  lockedBy?: {
    id: string;
    fullName: string;
  } | null;
  template?: {
    id: string;
    name: string;
  } | null;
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
  salesperson?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  team?: {
    id: string;
    name: string;
  } | null;
  paymentTerm?: {
    id: string;
    name: string;
  } | null;
  priceList?: {
    id: string;
    name: string;
    currencyCode: string;
  } | null;
  warehouse?: {
    id: string;
    name: string;
    code: string;
  } | null;
  utmCampaign?: {
    id: string;
    name: string;
  } | null;
  utmMedium?: {
    id: string;
    name: string;
  } | null;
  utmSource?: {
    id: string;
    name: string;
  } | null;
  creator?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  subscriptionPlan?: {
    id: string;
    name: string;
    billingPeriodValue: number;
    billingPeriodUnit: string;
  } | null;
  closeReasonId?: string | null;
  closeReasonName?: string | null;
  closeReasonDetail?: string | null;
  subscriptionParentId?: string | null;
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
  /** The line of a confirmed order this one edits (without it the line is new) */
  id?: string;
  sequence?: number;
  lineType?: SalesOrderLineType;
  isOptional?: boolean;
  productId?: string | null;
  productNameSnapshot?: string;
  description?: string | null;
  quantity?: number | string;
  uomId?: string | null;
  unitPrice?: number | string;
  discountPercent?: number | string;
  costPrice?: number | string;
  /** PPN code (Phase 17.2); null = no tax */
  taxCodeId?: string | null;
  /** Analytic distribution (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
}

export interface CreateSalesOrderInput {
  customerId: string;
  opportunityId?: string | null;
  templateId?: string | null;
  salespersonId?: string | null;
  teamId?: string | null;
  customerReference?: string | null;
  invoiceAddressSnapshot?: string | null;
  deliveryAddressSnapshot?: string | null;
  paymentTermId?: string | null;
  priceListId?: string | null;
  warehouseId?: string | null;
  deliveryDate?: string | null;
  sourceDocument?: string | null;
  utmCampaignId?: string | null;
  utmMediumId?: string | null;
  utmSourceId?: string | null;
  tagIds?: string[];
  quotationDate?: string;
  expirationDate?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  isSubscription?: boolean;
  subscriptionPlanId?: string | null;
  lines: CreateSalesOrderLineInput[];
}

export interface UpdateSalesOrderInput {
  /** The version of the document the form was loaded with: a newer one in the database is a 409 instead of a silent overwrite */
  version?: number;
  customerId?: string;
  opportunityId?: string | null;
  templateId?: string | null;
  salespersonId?: string | null;
  teamId?: string | null;
  customerReference?: string | null;
  invoiceAddressSnapshot?: string | null;
  deliveryAddressSnapshot?: string | null;
  paymentTermId?: string | null;
  priceListId?: string | null;
  warehouseId?: string | null;
  deliveryDate?: string | null;
  sourceDocument?: string | null;
  utmCampaignId?: string | null;
  utmMediumId?: string | null;
  utmSourceId?: string | null;
  tagIds?: string[];
  quotationDate?: string;
  expirationDate?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  isSubscription?: boolean;
  subscriptionPlanId?: string | null;
  lines?: CreateSalesOrderLineInput[];
}

export interface CancelSalesOrderInput {
  reason: string;
}

// -------------------------------------------------------------
// Quotation Templates (Phase 18.2)
// -------------------------------------------------------------

export interface QuotationTemplateLineDto {
  id: string;
  templateId: string;
  sequence: number;
  lineType: SalesOrderLineType;
  productId: string | null;
  productName?: string | null;
  productSku?: string | null;
  name: string;
  quantity: string;
  uomId: string | null;
  uomName?: string | null;
  unitPrice: string | null;
  discountPercent: string;
  isOptional: boolean;
}

export interface QuotationTemplateDto {
  id: string;
  companyId: string;
  name: string;
  validityDays: number;
  notes: string | null;
  termsAndConditions: string | null;
  isActive: boolean;
  sequence: number;
  linesCount?: number;
  lines?: QuotationTemplateLineDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateQuotationTemplateLineInput {
  sequence?: number;
  lineType?: SalesOrderLineType;
  productId?: string | null;
  name: string;
  quantity?: number | string;
  uomId?: string | null;
  unitPrice?: number | string | null;
  discountPercent?: number | string;
  isOptional?: boolean;
}

export interface CreateQuotationTemplateInput {
  name: string;
  validityDays?: number;
  notes?: string | null;
  termsAndConditions?: string | null;
  isActive?: boolean;
  sequence?: number;
  lines?: CreateQuotationTemplateLineInput[];
}

export interface UpdateQuotationTemplateInput {
  name?: string;
  validityDays?: number;
  notes?: string | null;
  termsAndConditions?: string | null;
  isActive?: boolean;
  sequence?: number;
  lines?: CreateQuotationTemplateLineInput[];
}

// -------------------------------------------------------------
// Outbound Email & WhatsApp Share (Phase 18.2)
// -------------------------------------------------------------

export interface SendOrderEmailInput {
  recipientEmail: string;
  recipientName?: string;
  subject: string;
  bodyText: string;
  attachPdf?: boolean;
}

export interface SendOrderEmailResultDto {
  success: boolean;
  mailLogId: string;
  message: string;
  sentAt: string;
}

export interface OrderWhatsAppShareDto {
  customerPhone: string | null;
  customerName: string;
  documentNumber: string;
  totalAmount: string;
  messageText: string;
  whatsappUrl: string;
}

export interface MailLogDto {
  id: string;
  companyId: string;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  bodyText: string;
  documentType: string;
  documentId: string;
  documentNumber: string;
  hasAttachment: boolean;
  attachmentName: string | null;
  status: string;
  sentAt: string;
  createdById: string | null;
}



export function calculateLineMargin(
  priceSubtotal: number,
  costPrice: number,
  quantity: number,
): { margin: number; marginPercent: number } {
  const totalCost = costPrice * quantity;
  const margin = priceSubtotal - totalCost;
  const marginPercent = priceSubtotal > 0 ? (margin / priceSubtotal) * 100 : 0;
  return {
    margin: Math.round(margin * 100) / 100,
    marginPercent: Math.round(marginPercent * 100) / 100,
  };
}
