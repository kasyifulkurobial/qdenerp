import type { TaxIdType } from './tax-identity.js';
import type { CoretaxTransactionCode } from './coretax.js';
import type { TaxedDocumentFields, TaxedLineFields, WithholdingTaxType } from './tax-calc.js';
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

/** Tax fields (Phase 17.2) come from TaxedLineFields: a snapshot of the code when the line was entered. */
export interface InvoiceLineDto extends TaxedLineFields {
  analyticDistribution?: Record<string, number> | null;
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
  /** Priced amount after discount; includes the tax when the price includes it */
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
  paymentTermId?: string | null;
  paymentTermName?: string | null;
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

export interface InvoiceDetailDto extends InvoiceListItemDto, TaxedDocumentFields {
  partnerAddressSnapshot: string | null;
  /** Partner tax identity frozen at posting (Phase 17.1) */
  partnerTaxIdTypeSnapshot: TaxIdType | null;
  partnerTaxIdSnapshot: string | null;
  partnerNitkuSnapshot: string | null;
  /** e-Faktur (Phase 17.3): chosen transaction code, NSFP recorded from Coretax, last export */
  taxTransactionCode: CoretaxTransactionCode | null;
  taxInvoiceNumber: string | null;
  efakturExportedAt: string | null;
  subtotal: string;
  discountTotal: string;
  salesOrderId: string | null;
  purchaseOrderId: string | null;
  invoicingBasis: InvoicingBasis | null;
  reversedInvoice: InvoiceRef | null;
  creditNotes: InvoiceRef[];
  paymentTerm?: { id: string; name: string } | null;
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
  /** Bukti Potong certificates generated when this invoice/bill was posted (Phase 18.4a). */
  withholdingCertificates?: WithholdingCertificateDto[];
}

export interface InvoiceLinePayload {
  productId?: string | null;
  description?: string | null;
  quantity: number;
  uomId?: string | null;
  unitPrice: number;
  discountPercent?: number;
  /** PPN code (Phase 17.2); null = no tax */
  taxCodeId?: string | null;
  /** PPh Withholding code (Phase 18.4a); null = no withholding */
  withholdingTaxCodeId?: string | null;
  /** Analytic distribution (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
}

export interface CreateInvoicePayload {
  documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL';
  partnerId: string;
  paymentTermId?: string | null;
  invoiceDate?: string;
  dueDate?: string | null;
  vendorReference?: string | null;
  notes?: string | null;
  lines: InvoiceLinePayload[];
}

export interface UpdateInvoicePayload {
  version: number;
  partnerId?: string;
  paymentTermId?: string | null;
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
  /** Open credits of the contact: payments received (or made) that are not applied to a document */
  customerCredit: string;
  vendorCredit: string;
  creditLimit?: string;
  availableCredit?: string;
  creditExceeded?: boolean;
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
  /** The total received or paid; more than the allocations leaves the rest open as a credit of the partner */
  amount?: number;
  /** Only when there is nothing to allocate to (an advance payment) */
  partnerId?: string;
  partnerType?: 'CUSTOMER' | 'VENDOR';
  /** What to do with the difference between the amount and the allocations: keep an overpayment open (default) or write it off */
  differenceHandling?: 'OPEN' | 'WRITE_OFF';
  writeoffAccountId?: string;
  writeoffLabel?: string;
  allocations?: PaymentAllocationPayload[];
}

export interface RefundPaymentPayload {
  idempotencyKey: string;
  journalId: string;
  method: PaymentMethod;
  paymentDate?: string;
  reference?: string | null;
  /** Defaults to the whole open credit */
  amount?: number;
}

/** An open balance that can be applied to a document of the same partner: a payment not fully allocated, or a credit note not fully applied */
export interface OutstandingCreditDto {
  kind: 'PAYMENT' | 'CREDIT_NOTE';
  id: string;
  number: string | null;
  date: string;
  /** Total of the payment or credit note */
  amount: string;
  /** What it still holds to apply */
  available: string;
}

export interface ApplyCreditPayload {
  paymentId?: string;
  creditNoteId?: string;
  amount?: number;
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
  /** What is not applied to a document: an advance or an overpayment that stays open as a credit of the partner */
  unallocatedAmount: string;
  /** Given back to the partner by refund payments */
  refundedAmount: string;
  /** Set on a refund: the payment whose open credit it gave back */
  refundOfId: string | null;
  refundOfNumber: string | null;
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
  /** The ledger balance; null for a user who may not read the accounting figures (accounting.read) */
  balance: string | null;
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
  current?: string;
  days1To30?: string;
  days31To60?: string;
  days61To90?: string;
  daysOver90?: string;
}

export interface AgedPartnerBalanceDto {
  asOf: string;
  side: 'CUSTOMER' | 'VENDOR';
  rows: PartnerBalanceRowDto[];
  totals: {
    current: string;
    days1To30: string;
    days31To60: string;
    days61To90: string;
    daysOver90: string;
    overdueAmount: string;
    amountDue: string;
  };
}

export interface PartnerLedgerLineDto {
  entryLineId: string;
  entryId: string;
  entryNumber: string;
  journalCode: string;
  accountCode: string;
  accountName: string;
  date: string;
  reference: string;
  label: string;
  debit: string;
  credit: string;
  runningBalance: string;
  source: { kind: 'INVOICE' | 'PAYMENT' | 'MANUAL' | 'OTHER'; id: string | null };
}

export interface PartnerLedgerPartnerDto {
  partnerId: string;
  partnerName: string;
  openingBalance: string;
  periodDebit: string;
  periodCredit: string;
  closingBalance: string;
  lines: PartnerLedgerLineDto[];
}

export interface PartnerLedgerDto {
  dateFrom: string | null;
  dateTo: string;
  side: 'CUSTOMER' | 'VENDOR' | 'ALL';
  partners: PartnerLedgerPartnerDto[];
  totals: {
    openingBalance: string;
    periodDebit: string;
    periodCredit: string;
    closingBalance: string;
  };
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

// -------------------------------------------------------------
// PPh WITHHOLDING & REGISTER BUKTI POTONG (Phase 18.4a)
// -------------------------------------------------------------
export type WithholdingCertificateDirection = 'OUTBOUND_VENDOR' | 'INBOUND_CUSTOMER';
export type WithholdingCertificateStatus = 'POSTED' | 'SETTLED' | 'REPORTED' | 'CANCELLED';

export interface WithholdingCertificateDto {
  id: string;
  /** Set on the (negative) certificate a credit note issues: the certificate it takes back */
  correctsCertificateId?: string | null;
  companyId: string;
  invoiceId: string;
  invoiceNumber: string | null;
  invoiceDocumentType: InvoiceDocumentType;
  direction: WithholdingCertificateDirection;
  status: WithholdingCertificateStatus;
  certificateNumber: string;
  certificateDate: string;
  withholdingTaxCodeId: string | null;
  taxType: WithholdingTaxType;
  taxObjectCode: string;
  taxNameSnapshot: string;
  partnerId: string;
  partnerNameSnapshot: string;
  partnerTaxIdTypeSnapshot: TaxIdType | null;
  partnerTaxIdSnapshot: string | null;
  partnerNitkuSnapshot: string | null;
  grossAmount: string;
  taxRate: string;
  taxAmount: string;
  ntpn: string | null;
  settledAt: string | null;
  reportedPeriod: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateWithholdingCertificatePayload {
  certificateNumber?: string;
  certificateDate?: string;
  ntpn?: string | null;
  settledAt?: string | null;
  reportedPeriod?: string | null;
  status?: 'POSTED' | 'SETTLED' | 'REPORTED';
  notes?: string | null;
}

export interface WithholdingTaxSummaryRowDto {
  taxType: WithholdingTaxType;
  taxObjectCode: string;
  taxName: string;
  direction: WithholdingCertificateDirection;
  certificateCount: number;
  grossAmount: string;
  taxAmount: string;
  settledAmount: string;
  unsettledAmount: string;
}

export interface TaxPeriodSummaryDto {
  from: string;
  to: string;
  ppnOutputTotal: string;
  ppnInputTotal: string;
  ppnNetPayable: string;
  withholdingRows: WithholdingTaxSummaryRowDto[];
  outboundWithholdingTotal: string;
  inboundWithholdingTotal: string;
}
