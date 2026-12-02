import type { TaxRule, TaxedDocumentFields, TaxedLineFields } from './tax-calc.js';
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
  /** 0 = no cash rounding; else all-cash totals round to this step (Rupiah) */
  cashRoundingStep: number;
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
  cashRoundingStep?: number;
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
  /** Lot or serial tracking: the cashier may choose the lot of a tracked product (else the earliest-expiring lots are sold) */
  trackingMethod: 'NONE' | 'LOT' | 'SERIAL';
  categoryId: string | null;
  categoryName: string | null;
  uomId: string;
  uomName: string;
  /** Price per base unit as the server will charge it (a Retail price list may apply). */
  salePrice: string;
  priceListName: string | null;
  /** Base-unit quantity available at the register location (on hand − reservations); null for services. */
  available: string | null;
  /** PPN the checkout applies (PKP companies, the product's sale tax); null = untaxed */
  tax: { name: string; rule: TaxRule } | null;
}

/** A lot a register can sell now */
export interface PosLotDto {
  lotId: string;
  lotNumber: string;
  quantity: string;
  expirationDate: string | null;
}

export interface PosCatalogDto {
  items: PosCatalogItemDto[];
  categories: Array<{ id: string; name: string }>;
}

export interface PosCheckoutLinePayload {
  productId: string;
  quantity: number;
  uomId?: string;
  /** The lot or serial of a tracked product; without one the earliest-expiring free lots are sold */
  lotId?: string;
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
  loyaltyProgramId?: string | null;
  couponCode?: string | null;
  loyaltyPointsSpent?: number;
  loyaltyDiscountAmount?: number;
}

export interface PosOrderLineDto extends TaxedLineFields {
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
  /** PPN part of amount */
  taxAmount: string;
  restock: boolean;
}

export interface PosRefundDto {
  id: string;
  refundNumber: string;
  orderId: string;
  orderNumber: string | null;
  methodName: string;
  methodType: PosPaymentType;
  /** Goods value returned (incl. PPN) */
  amount: string;
  taxAmount: string;
  /** Cash rounding of the payout; paid back = amount + roundingAmount */
  roundingAmount: string;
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
  customerId?: string | null;
  customerName: string | null;
  cashierName: string | null;
  totalAmount: string;
  refundedAmount: string;
  createdAt: string;
  completedAt: string | null;
}

/** totalAmount = untaxedTotal + taxTotal; the customer pays totalAmount + roundingAmount (paidAmount). */
export interface PosOrderDetailDto extends PosOrderListItemDto, TaxedDocumentFields {
  roundingAmount: string;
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
  /** Seller block of the printed receipt, from the company profile at print time; NPWP only for PKP companies */
  receiptProfile: {
    name: string;
    address: string | null;
    phone: string | null;
    npwp: string | null;
    header: string | null;
    footer: string | null;
  };
  lines: PosOrderLineDto[];
  payments: PosPaymentDto[];
  refunds: PosRefundDto[];
  journalEntries: JournalEntryDto[];
  loyaltyProgramId?: string | null;
  loyaltyProgramName?: string | null;
  couponCode?: string | null;
  loyaltyPointsEarned?: number;
  loyaltyPointsSpent?: number;
  loyaltyDiscountAmount?: string;
  customerLoyaltyPoints?: number | null;
}

export interface PosLoyaltyProgramDto {
  id: string;
  name: string;
  programType: 'LOYALTY_CARD' | 'PROMOTION' | 'COUPON';
  rewardType: 'PERCENT' | 'FIXED' | 'POINTS';
  rewardValue: number;
  minPurchase: number;
  promoCode: string | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  spendPerPoint?: number;
  pointValue?: number;
  isActive: boolean;
  startDate: string | null;
  endDate: string | null;
}

export interface ValidateCouponPayload {
  promoCode: string;
  subtotal: number;
  customerId?: string | null;
}

export interface CouponValidationResultDto {
  valid: boolean;
  programId?: string;
  programName?: string;
  rewardType?: 'PERCENT' | 'FIXED' | 'POINTS';
  rewardValue?: number;
  discountAmount?: number;
  message?: string;
}

export interface CalculateRewardsPayload {
  subtotal: number;
  customerId?: string | null;
  promoCode?: string | null;
  pointsToRedeem?: number;
}

export interface CalculateRewardsResultDto {
  appliedPromo: {
    programId: string;
    programName: string;
    discountAmount: number;
  } | null;
  appliedCoupon: {
    programId: string;
    programName: string;
    discountAmount: number;
    code: string;
    /** A POINTS voucher gives these bonus points to the member (no discount) */
    bonusPoints?: number;
  } | null;
  /** Points the sale earns: spending plus the bonus of a POINTS voucher */
  pointsEarnable: number;
  pointsRedemptionValue: number;
  pointsToRedeem: number;
  totalDiscount: number;
  finalSubtotal: number;
  /** Points the member holds now (0 without a member) */
  customerPoints?: number;
  /** Rupiah that earn one point / the Rupiah one point is worth (company's loyalty card) */
  spendPerPoint?: number;
  pointValue?: number;
  /** Why the entered voucher was not applied */
  couponMessage?: string | null;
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
    /** Charged on completed orders, excluding PPN (Phase 17.2) */
    netSales: string;
    /** PPN collected, net of refunds */
    taxes: string;
    refunds: string;
    /** netSales − refunds (both without PPN). */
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

/** Create or change a loyalty program (Configuration > Loyalty) */
export interface PosLoyaltyProgramPayload {
  name: string;
  programType: 'LOYALTY_CARD' | 'PROMOTION' | 'COUPON';
  rewardType: 'PERCENT' | 'FIXED' | 'POINTS';
  rewardValue: number;
  minPurchase: number;
  promoCode?: string | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  spendPerPoint?: number;
  pointValue?: number;
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
}
