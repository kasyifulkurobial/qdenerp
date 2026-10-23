// =============================================================
// POINT OF SALE CONTRACTS (Phase 13)
// Amounts are decimal strings (IDR, 2 decimals), quantities decimal strings (4 decimals).
// Totals, prices and payment status are always computed by the server.
// =============================================================
import type { JournalEntryDto } from './invoicing.js';
import type { PageResult } from './accounting.js';

export type PosPaymentType = 'CASH' | 'BANK_TRANSFER' | 'QRIS';
export type PosSessionStatus = 'OPEN' | 'CLOSING' | 'CLOSED';
export type PosOrderStatus = 'DRAFT' | 'COMPLETED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
export type PosPaymentVerification = 'PENDING' | 'VERIFIED';

export interface PosRegisterDto {
  id: string;
  code: string;
  name: string;
  warehouseId: string;
  warehouseName: string;
  stockLocationId: string;
  stockLocationCode: string;
  cashJournalId: string;
  cashJournalCode: string;
  defaultCustomerId: string | null;
  defaultCustomerName: string | null;
  differenceAccountId: string | null;
  differenceAccountCode: string | null;
  maxDiscountPercent: string;
  isActive: boolean;
  activeSession: { id: string; sessionNumber: string; status: PosSessionStatus; openedByName: string | null; openedById: string | null } | null;
}

export interface PosRegisterPayload {
  code: string;
  name: string;
  warehouseId: string;
  stockLocationId: string;
  cashJournalId: string;
  defaultCustomerId?: string | null;
  differenceAccountId?: string | null;
  maxDiscountPercent: number;
  isActive?: boolean;
}

export interface PosPaymentMethodDto {
  id: string;
  name: string;
  type: PosPaymentType;
  journalId: string | null;
  journalCode: string | null;
  sequence: number;
  isActive: boolean;
}

export interface PosPaymentMethodPayload {
  name: string;
  type: PosPaymentType;
  journalId?: string | null;
  sequence?: number;
  isActive?: boolean;
}

export interface PosSessionDto {
  id: string;
  sessionNumber: string;
  registerId: string;
  registerName: string;
  status: PosSessionStatus;
  openingCash: string;
  expectedCash: string | null;
  countedCash: string | null;
  cashDifference: string | null;
  differenceReason: string | null;
  openedById: string | null;
  openedByName: string | null;
  closedByName: string | null;
  openedAt: string;
  closedAt: string | null;
  version: number;
}

export interface PosSessionSummaryDto extends PosSessionDto {
  orderCount: number;
  draftOrderCount: number;
  salesTotal: string;
  refundTotal: string;
  /** Verified payments by method, net of change. */
  payments: Array<{ methodName: string; methodType: PosPaymentType; amount: string }>;
  cashRefunds: string;
  /** opening + verified cash payments − cash refunds from this session, recomputed by the server. */
  currentExpectedCash: string;
  differenceEntry: JournalEntryDto | null;
}

export interface OpenSessionPayload {
  registerId: string;
  openingCash: number;
}

export interface CloseSessionPayload {
  version: number;
  countedCash: number;
  differenceReason?: string | null;
}

export interface PosCatalogItemDto {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  productType: 'GOODS' | 'SERVICE';
  categoryId: string | null;
  categoryName: string | null;
  uomId: string;
  uomName: string;
  /** Price per base unit as the server will charge it (a Retail price list may apply). */
  salePrice: string;
  priceListName: string | null;
  /** Base-unit quantity available at the register location (on hand − reservations); null for services. */
  available: string | null;
}

export interface PosCatalogDto {
  items: PosCatalogItemDto[];
  categories: Array<{ id: string; name: string }>;
}

export interface PosCheckoutLinePayload {
  productId: string;
  quantity: number;
  uomId?: string;
  discountPercent?: number;
}

export interface PosCheckoutPaymentPayload {
  paymentMethodId: string;
  /** Cash: the tendered amount (change is computed). Non-cash: the amount paid by this method. */
  amount: number;
  reference?: string | null;
  /** Non-cash only: the cashier confirms the funds were checked in the bank/QRIS merchant app. */
  verified?: boolean;
}

export interface PosCheckoutPayload {
  idempotencyKey: string;
  sessionId: string;
  customerId?: string | null;
  lines: PosCheckoutLinePayload[];
  payments: PosCheckoutPaymentPayload[];
}

export interface PosOrderLineDto {
  id: string;
  sequence: number;
  productId: string;
  productName: string;
  productSku: string | null;
  productType: 'GOODS' | 'SERVICE';
  uomName: string;
  quantity: string;
  unitPrice: string;
  priceListName: string | null;
  discountPercent: string;
  subtotal: string;
  discountAmount: string;
  totalAmount: string;
  refundedQuantity: string;
}

export interface PosPaymentDto {
  id: string;
  orderId: string;
  orderNumber: string | null;
  paymentMethodId: string;
  methodName: string;
  methodType: PosPaymentType;
  amount: string;
  tenderedAmount: string | null;
  changeAmount: string;
  reference: string | null;
  verificationStatus: PosPaymentVerification;
  verifiedByName: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface PosRefundLineDto {
  orderLineId: string;
  productName: string;
  quantity: string;
  amount: string;
  restock: boolean;
}

export interface PosRefundDto {
  id: string;
  refundNumber: string;
  orderId: string;
  orderNumber: string | null;
  methodName: string;
  methodType: PosPaymentType;
  amount: string;
  reason: string;
  reference: string | null;
  sessionNumber: string | null;
  createdByName: string | null;
  createdAt: string;
  stockOperationId: string | null;
  stockOperationNumber: string | null;
  lines: PosRefundLineDto[];
  journalEntries: JournalEntryDto[];
}

export interface PosOrderListItemDto {
  id: string;
  orderNumber: string | null;
  status: PosOrderStatus;
  registerName: string;
  sessionNumber: string;
  customerName: string | null;
  cashierName: string | null;
  totalAmount: string;
  refundedAmount: string;
  createdAt: string;
  completedAt: string | null;
}

export interface PosOrderDetailDto extends PosOrderListItemDto {
  registerId: string;
  registerCode: string;
  sessionId: string;
  customerId: string | null;
  idempotencyKey: string;
  currencyCode: string;
  subtotal: string;
  discountTotal: string;
  paidAmount: string;
  changeAmount: string;
  cancelReason: string | null;
  cancelledAt: string | null;
  version: number;
  stockOperationId: string | null;
  stockOperationNumber: string | null;
  companyName: string;
  lines: PosOrderLineDto[];
  payments: PosPaymentDto[];
  refunds: PosRefundDto[];
  journalEntries: JournalEntryDto[];
}

export interface PosRefundPayload {
  idempotencyKey: string;
  paymentMethodId: string;
  /** Required for cash refunds: the open session whose drawer pays the money out. */
  sessionId?: string | null;
  reason: string;
  reference?: string | null;
  /** The cashier confirms the money was handed over / the transfer was sent. */
  confirmed: boolean;
  lines: Array<{ orderLineId: string; quantity: number; restock: boolean }>;
}

export interface PosReportPayload {
  dateFrom?: string;
  dateTo?: string;
  registerId?: string;
}

export interface PosReportDto {
  dateFrom: string;
  dateTo: string;
  timezone: string;
  totals: {
    orderCount: number;
    /** Line subtotals before discount. */
    grossSales: string;
    discounts: string;
    /** grossSales − discounts: the amount charged on completed orders. */
    netSales: string;
    refunds: string;
    /** netSales − refunds. */
    netAfterRefunds: string;
  };
  byDay: Array<{ day: string; orderCount: number; netSales: string; refunds: string }>;
  byRegister: Array<{ registerId: string; registerName: string; orderCount: number; netSales: string }>;
  byCashier: Array<{ userId: string | null; cashierName: string; orderCount: number; netSales: string }>;
  byProduct: Array<{ productId: string; productName: string; quantity: string; refundedQuantity: string; netSales: string }>;
  byPaymentMethod: Array<{ methodName: string; methodType: PosPaymentType; amount: string }>;
  sessions: Array<{ sessionId: string; sessionNumber: string; registerName: string; closedAt: string | null; expectedCash: string | null; countedCash: string | null; cashDifference: string | null }>;
}

export interface PosOverviewDto {
  todayNetSales: string;
  todayOrders: number;
  openSessions: number;
  pendingVerifications: number;
  registers: PosRegisterDto[];
}

export interface PosRelatedOrdersDto {
  count: number;
}

export type PosOrderPage = PageResult<PosOrderListItemDto>;
export type PosPaymentPage = PageResult<PosPaymentDto>;
export type PosSessionPage = PageResult<PosSessionDto>;
