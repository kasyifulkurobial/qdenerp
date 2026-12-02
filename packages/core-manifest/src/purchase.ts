import type { TaxedDocumentFields, TaxedLineFields } from './tax-calc.js';
export type PurchaseOrderStatus = 'DRAFT' | 'RFQ_SENT' | 'TO_APPROVE' | 'CONFIRMED' | 'CANCELLED';

/** Tax fields (Phase 17.2) via TaxedLineFields. */
export interface PurchaseOrderLineDto extends TaxedLineFields {
  analyticDistribution?: Record<string, number> | null;
  id: string;
  purchaseOrderId: string;
  sequence: number;
  productId: string | null;
  productNameSnapshot: string;
  productSkuSnapshot: string | null;
  description: string | null;
  quantity: number | string;
  uomId: string;
  uomNameSnapshot: string;
  unitPrice: number | string;
  discountPercent: number | string;
  subtotal: number | string;
  discountAmount: number | string;
  totalAmount: number | string;
  leadTimeDays: number | null;
  receivedQuantity?: string;
  billedQuantity?: string;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  createdAt?: string;
  updatedAt?: string;
}

export type PurchaseOrderInvoiceStatus = 'NOTHING' | 'TO_INVOICE' | 'INVOICED';
export type PurchaseOrderReceiptStatus = 'NOTHING' | 'PENDING' | 'PARTIAL' | 'FULL';

export interface PurchaseOrderListItemDto {
  id: string;
  documentNumber: string;
  vendorId: string;
  vendorName: string;
  vendorReference: string | null;
  status: PurchaseOrderStatus;
  isLocked?: boolean;
  /** Billing and receipt progress of a confirmed order (kept by Invoicing; NOTHING until it is known) */
  invoiceStatus: PurchaseOrderInvoiceStatus;
  receiptStatus: PurchaseOrderReceiptStatus;
  orderDate: string;
  expectedArrivalDate: string | null;
  totalAmount: number | string;
  currencyCode: string;
  lineCount: number;
  alternativeGroupId: string | null;
  createdAt: string;
}

export interface PurchaseOrderDetailDto extends TaxedDocumentFields {
  id: string;
  companyId: string;
  documentNumber: string;
  vendorId: string;
  vendorReference: string | null;
  status: PurchaseOrderStatus;
  isLocked: boolean;
  invoiceStatus: PurchaseOrderInvoiceStatus;
  receiptStatus: PurchaseOrderReceiptStatus;
  orderDate: string;
  expectedArrivalDate: string | null;
  /** Warehouse the goods are received into (null = the default receiving warehouse) */
  warehouseId?: string | null;
  warehouseName?: string | null;
  /** Payment term carried onto generated vendor bills (Odoo payment_term_id) */
  paymentTermId?: string | null;
  paymentTermName?: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  approvalRequestedAt?: string | null;
  approvedAt?: string | null;
  approvedById?: string | null;
  currencyCode: string;
  vendorNameSnapshot: string;
  vendorAddressSnapshot: string | null;
  vendorPhoneSnapshot: string | null;
  vendorEmailSnapshot: string | null;
  subtotal: number | string;
  discountTotal: number | string;
  totalAmount: number | string;
  notes: string | null;
  termsAndConditions: string | null;
  alternativeGroupId: string | null;
  version: number;
  createdById: string | null;
  creatorName?: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PurchaseOrderLineDto[];
}

export interface CreatePurchaseOrderLinePayload {
  /** The line of a confirmed order this one edits (without it the line is new) */
  id?: string;
  productId?: string | null;
  description?: string | null;
  quantity: number;
  uomId: string;
  unitPrice: number;
  discountPercent?: number;
  leadTimeDays?: number;
  /** PPN code (Phase 17.2); null = no tax */
  taxCodeId?: string | null;
  /** PPh Withholding code (Phase 18.4a); null = no withholding */
  withholdingTaxCodeId?: string | null;
  /** Analytic distribution (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
}

export interface CreatePurchaseOrderPayload {
  vendorId: string;
  vendorReference?: string | null;
  orderDate?: string;
  expectedArrivalDate?: string | null;
  warehouseId?: string | null;
  paymentTermId?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  alternativeGroupId?: string;
  lines: CreatePurchaseOrderLinePayload[];
}

export interface UpdatePurchaseOrderPayload {
  /** The version the form was loaded with: a newer one in the database is a 409 instead of a silent overwrite */
  version?: number;
  vendorId?: string;
  vendorReference?: string | null;
  orderDate?: string;
  expectedArrivalDate?: string | null;
  warehouseId?: string | null;
  paymentTermId?: string | null;
  currencyCode?: string;
  notes?: string | null;
  termsAndConditions?: string | null;
  lines?: CreatePurchaseOrderLinePayload[];
}

export interface PurchaseSettingsDto {
  doubleValidation: boolean;
  /** Orders with a total at or above this amount need approval (company currency) */
  doubleValidationAmount: number | string;
  /** Automatically lock confirmed orders (Odoo lock_confirmed_po) */
  lockConfirmedOrders: boolean;
}

export interface ConfirmPurchaseOrderPayload {
  /** Cancel other open RFQs in the same alternative group upon confirmation (Odoo purchase_requisition) */
  cancelAlternatives?: boolean;
}

export type PurchaseBulkAction = 'send' | 'confirm' | 'approve' | 'cancel';

export interface PurchaseBulkActionPayload {
  ids: string[];
  /** Required for `cancel` */
  reason?: string;
}

export interface PurchaseBulkActionResultDto {
  action: PurchaseBulkAction;
  succeeded: Array<{ id: string; documentNumber: string; status: PurchaseOrderStatus }>;
  failed: Array<{ id: string; documentNumber: string | null; message: string }>;
}

export type PurchaseAnalysisGroupBy = 'purchase' | 'vendor' | 'product' | 'buyer';

export interface PurchaseAnalysisRowDto {
  id: string;
  name: string;
  /** Extra label (SKU, email); '-' when none */
  subtitle: string;
  orderCount: number;
  quantity: number;
  untaxedTotal: number;
  total: number;
  avgOrderValue: number;
}

export interface PurchaseAnalysisDto {
  groupBy: PurchaseAnalysisGroupBy;
  totals: { orderCount: number; untaxedTotal: number; total: number; avgOrderValue: number };
  rows: PurchaseAnalysisRowDto[];
}

export interface CancelPurchaseOrderPayload {
  reason: string;
}

// -------------------------------------------------------------
// VENDOR PRICE LIST
// -------------------------------------------------------------
export interface VendorProductPriceDto {
  id: string;
  companyId: string;
  vendorId: string;
  vendorName?: string;
  productId: string;
  productName?: string;
  productSku?: string | null;
  minQuantity: number | string;
  uomId: string;
  uomName?: string;
  currencyCode: string;
  unitPrice: number | string;
  leadTimeDays: number;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVendorProductPricePayload {
  vendorId: string;
  productId: string;
  minQuantity?: number;
  uomId: string;
  currencyCode?: string;
  unitPrice: number;
  leadTimeDays?: number;
  validFrom?: string | null;
  validTo?: string | null;
  isActive?: boolean;
}

export interface UpdateVendorProductPricePayload {
  minQuantity?: number;
  uomId?: string;
  currencyCode?: string;
  unitPrice?: number;
  leadTimeDays?: number;
  validFrom?: string | null;
  validTo?: string | null;
  isActive?: boolean;
}

// -------------------------------------------------------------
// RFQ ALTERNATIVES & PRICE COMPARISON
// -------------------------------------------------------------
export interface CreateAlternativeRfqPayload {
  sourceRfqId: string;
  targetVendorId: string;
  notes?: string;
}

export interface PriceComparisonItemDto {
  rfqId: string;
  documentNumber: string;
  status?: PurchaseOrderStatus;
  vendorId: string;
  vendorName: string;
  orderDate: string;
  expectedArrivalDate: string | null;
  currencyCode: string;
  productId: string | null;
  productName: string;
  productSku: string | null;
  quantity: number | string;
  uomId: string;
  uomName: string;
  unitPrice: number | string;
  untaxedUnitPrice?: number | string;
  discountPercent: number | string;
  totalAmount: number | string;
  leadTimeDays: number | null;
  receivedQuantity?: string;
  billedQuantity?: string;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  isLowestPrice: boolean;
}

export interface PriceComparisonGroupDto {
  alternativeGroupId: string;
  totalRfqs: number;
  items: PriceComparisonItemDto[];
}

export interface PurchaseOverviewKpiDto {
  draftCount: number;
  rfqSentCount: number;
  toApproveCount: number;
  confirmedCount: number;
  cancelledCount: number;
  totalConfirmedAmount: number | string;
  recentOrders: PurchaseOrderListItemDto[];
}

// -------------------------------------------------------------
// FUTURE INTEGRATION CONTRACTS (INVENTORY & INVOICING)
// -------------------------------------------------------------
export interface FutureGoodsReceiptContract {
  purchaseOrderId: string;
  companyId: string;
  vendorId: string;
  items: Array<{
    productId: string;
    orderedQuantity: number;
    receivedQuantity: number;
    uomId: string;
  }>;
}

export interface FutureVendorBillContract {
  purchaseOrderId: string;
  companyId: string;
  vendorId: string;
  billReference: string;
  billDate: string;
  dueDate: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
}
