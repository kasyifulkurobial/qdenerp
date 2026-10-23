// =============================================================
// INVOICING MODULE CONTRACTS (Phase 11)
// Monetary values are serialized as decimal strings (IDR, 2 decimals).
// =============================================================

export type InvoiceDocumentType = 'CUSTOMER_INVOICE' | 'CUSTOMER_CREDIT_NOTE' | 'VENDOR_BILL' | 'VENDOR_CREDIT_NOTE';
export type InvoiceStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type InvoicePaymentState = 'NOT_PAID' | 'PARTIAL' | 'PAID';
export type InvoiceLineKind = 'PRODUCT' | 'DOWN_PAYMENT' | 'DOWN_PAYMENT_DEDUCTION';
export type InvoicingBasis = 'ORDERED' | 'DELIVERED' | 'RECEIVED';
export type PaymentDirection = 'INBOUND' | 'OUTBOUND';
export type PaymentStatus = 'POSTED' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'OTHER';
export type FinancialAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
export type FinancialJournalType = 'SALES' | 'PURCHASE' | 'CASH' | 'BANK' | 'GENERAL';

export interface InvoiceRef {
  id: string;
  documentNumber: string | null;
  documentType: InvoiceDocumentType;
  isDownPayment: boolean;
  status: InvoiceStatus;
  paymentState: InvoicePaymentState;
  totalAmount: string;
}

export interface InvoiceLineDto {
  id: string;
  sequence: number;
  lineKind: InvoiceLineKind;
  productId: string | null;
  productNameSnapshot: string;
  productSkuSnapshot: string | null;
  description: string | null;
  quantity: string;
  uomId: string | null;
  uomNameSnapshot: string | null;
  unitPrice: string;
  discountPercent: string;
  subtotal: string;
  discountAmount: string;
  totalAmount: string;
  salesOrderLineId: string | null;
  purchaseOrderLineId: string | null;
  downPaymentInvoiceId: string | null;
  downPaymentInvoiceNumber: string | null;
}

export interface InvoiceListItemDto {
  id: string;
  documentType: InvoiceDocumentType;
  documentNumber: string | null;
  isDownPayment: boolean;
  status: InvoiceStatus;
  paymentState: InvoicePaymentState;
  partnerId: string;
  partnerName: string;
  vendorReference: string | null;
  invoiceDate: string;
  dueDate: string | null;
  currencyCode: string;
  totalAmount: string;
  amountPaid: string;
  amountDue: string;
  originDocumentNumber: string | null;
  createdAt: string;
}

export interface AllocationDto {
  id: string;
  amount: string;
  status: 'ACTIVE' | 'REVERSED';
  createdAt: string;
  invoiceId: string;
  invoiceNumber: string | null;
  paymentId: string | null;
  paymentNumber: string | null;
  creditNoteId: string | null;
  creditNoteNumber: string | null;
}

export interface JournalEntryLineDto {
  accountCode: string;
  accountName: string;
  partnerName: string | null;
  label: string;
  debit: string;
  credit: string;
}

export interface JournalEntryDto {
  id: string;
  entryNumber: string;
  journalCode: string;
  date: string;
  reference: string;
  totalDebit: string;
  totalCredit: string;
  reversalOfId: string | null;
  isReversed: boolean;
  lines: JournalEntryLineDto[];
}

export interface InvoiceDetailDto extends InvoiceListItemDto {
  partnerAddressSnapshot: string | null;
  subtotal: string;
  discountTotal: string;
  salesOrderId: string | null;
  purchaseOrderId: string | null;
  invoicingBasis: InvoicingBasis | null;
  reversedInvoice: InvoiceRef | null;
  creditNotes: InvoiceRef[];
  notes: string | null;
  version: number;
  postedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdByName: string | null;
  lines: InvoiceLineDto[];
  /** Allocations settling this document (payments and applied credit notes). */
  allocations: AllocationDto[];
  /** Allocations where this credit note was applied to other documents. */
  appliedTo: AllocationDto[];
  journalEntries: JournalEntryDto[];
}

export interface InvoiceLinePayload {
  productId?: string | null;
  description?: string | null;
  quantity: number;
  uomId?: string | null;
  unitPrice: number;
  discountPercent?: number;
}

export interface CreateInvoicePayload {
  documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL';
  partnerId: string;
  invoiceDate?: string;
  dueDate?: string | null;
  vendorReference?: string | null;
  notes?: string | null;
  lines: InvoiceLinePayload[];
}

export interface UpdateInvoicePayload {
  version: number;
  partnerId?: string;
  invoiceDate?: string;
  dueDate?: string | null;
  vendorReference?: string | null;
  notes?: string | null;
  lines?: InvoiceLinePayload[];
}

export interface InvoiceVersionPayload {
  version: number;
}

export interface CancelInvoicePayload {
  version: number;
  reason: string;
}

export type SalesInvoiceKind = 'REGULAR' | 'DOWN_PAYMENT_PERCENT' | 'DOWN_PAYMENT_FIXED';

export interface CreateInvoiceFromSalesOrderPayload {
  kind: SalesInvoiceKind;
  basis?: 'ORDERED' | 'DELIVERED';
  percent?: number;
  amount?: number;
  /** Client-generated key: repeating the request returns the same draft. */
  requestKey: string;
}

export interface CreateBillFromPurchaseOrderPayload {
  basis?: 'ORDERED' | 'RECEIVED';
  requestKey: string;
}

export interface GeneratedInvoiceResult {
  invoice: InvoiceRef;
  created: boolean;
}

export interface OrderInvoicingSummaryDto {
  orderTotal: string;
  /** Net amount of regular invoices/bills (credit notes deducted), excluding cancelled documents. */
  invoicedAmount: string;
  downPaymentTotal: string;
  /** Posted down payments not yet deducted on a final invoice. */
  downPaymentUndeducted: string;
  invoices: InvoiceRef[];
  downPayments: InvoiceRef[];
  creditNotes: InvoiceRef[];
}

export interface ContactInvoicingSummaryDto {
  customerInvoices: number;
  vendorBills: number;
  payments: number;
  receivableDue: string;
  payableDue: string;
}

export interface PaymentAllocationPayload {
  invoiceId: string;
  amount: number;
}

export interface RegisterPaymentPayload {
  idempotencyKey: string;
  journalId: string;
  method: PaymentMethod;
  paymentDate?: string;
  reference?: string | null;
  allocations: PaymentAllocationPayload[];
}

export interface CancelPaymentPayload {
  version: number;
  reason: string;
}

export interface PaymentListItemDto {
  id: string;
  paymentNumber: string;
  direction: PaymentDirection;
  partnerType: 'CUSTOMER' | 'VENDOR';
  partnerId: string;
  partnerName: string;
  journalCode: string;
  method: PaymentMethod;
  paymentDate: string;
  amount: string;
  reference: string | null;
  status: PaymentStatus;
  createdAt: string;
}

export interface PaymentDetailDto extends PaymentListItemDto {
  journalId: string;
  journalName: string;
  version: number;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdByName: string | null;
  allocations: AllocationDto[];
  journalEntries: JournalEntryDto[];
}

export interface FinancialAccountDto {
  id: string;
  code: string;
  name: string;
  type: FinancialAccountType;
  role: string | null;
  isActive: boolean;
  /** Posted debit − credit across all journal entries. */
  balance: string;
}

export interface FinancialJournalDto {
  id: string;
  code: string;
  name: string;
  type: FinancialJournalType;
  defaultAccountId: string | null;
  defaultAccountCode: string | null;
  isActive: boolean;
}

export interface CreatePaymentJournalPayload {
  code: string;
  name: string;
  type: 'CASH' | 'BANK';
  accountCode: string;
}

export interface PartnerBalanceRowDto {
  partnerId: string;
  partnerName: string;
  side: 'CUSTOMER' | 'VENDOR';
  documentCount: number;
  amountDue: string;
  overdueAmount: string;
}

export interface InvoicingOverviewDto {
  receivableDue: string;
  receivableOverdue: string;
  payableDue: string;
  payableOverdue: string;
  draftCustomerInvoices: number;
  draftVendorBills: number;
  unpaidCustomerInvoices: number;
  unpaidVendorBills: number;
  recentPayments: PaymentListItemDto[];
}
