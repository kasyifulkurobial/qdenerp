import {
  IsObject,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ToNumber } from '../../../common/to-number';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };
const QTY = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };
const MAX_AMOUNT = 9999999999999;
const DOCUMENT_TYPES = ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE', 'VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] as const;
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

export class InvoiceLineDto {
  @IsOptional()
  @IsUUID('all', { message: 'Invalid product ID' })
  productId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ToNumber()
  @IsNumber(QTY, { message: 'Quantity must be a number (max. 4 decimals)' })
  @Min(0.0001, { message: 'Quantity must be at least 0.0001' })
  @Max(99999999999)
  quantity: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId?: string | null;

  @ToNumber()
  @IsNumber(MONEY, { message: 'Unit price must be a number (max. 2 decimals)' })
  @Min(0, { message: 'Unit price cannot be negative' })
  @Max(MAX_AMOUNT)
  unitPrice: number;

  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'Discount must be a number' })
  @Min(0, { message: 'Discount must be at least 0%' })
  @Max(100, { message: 'Discount can be at most 100%' })
  discountPercent?: number;

  /** PPN code of the line (Phase 17.2); null or absent = no tax */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid tax code' })
  taxCodeId?: string | null;

  /** PPh Withholding code of the line (Phase 18.4a); null or absent = no withholding */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid withholding tax code' })
  withholdingTaxCodeId?: string | null;

  /** Analytic distribution { analyticAccountId: percent } (Phase 18.8); null clears it */
  @IsOptional()
  @IsObject({ message: 'Invalid analytic distribution' })
  analyticDistribution?: Record<string, number> | null;
}

export class CreateInvoiceDto {
  @IsIn(['CUSTOMER_INVOICE', 'VENDOR_BILL'], { message: 'Invalid document type' })
  documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL';

  @IsUUID('all', { message: 'A partner is required' })
  partnerId: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid invoice date format' })
  invoiceDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid due date format' })
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  vendorReference?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'A document needs at least 1 line' })
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  @ArrayMaxSize(500)
  lines: InvoiceLineDto[];
}

export class UpdateInvoiceDto {
  @ToNumber()
  @IsInt({ message: 'The document version is required' })
  version: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid partner ID' })
  partnerId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid invoice date format' })
  invoiceDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid due date format' })
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  vendorReference?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'A document needs at least 1 line' })
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  @ArrayMaxSize(500)
  lines?: InvoiceLineDto[];
}

export class VersionDto {
  @ToNumber()
  @IsInt({ message: 'The document version is required' })
  version: number;
}

/** `asOf` of the aged balances / partner balances reports */
export class QueryAgedBalancesDto {
  @IsOptional()
  @IsIn(['CUSTOMER', 'VENDOR'], { message: 'side must be CUSTOMER or VENDOR' })
  side?: 'CUSTOMER' | 'VENDOR';

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'asOf must be a valid ISO date (YYYY-MM-DD)' })
  asOf?: string;
}

export class QueryPartnerLedgerDto {
  @IsOptional()
  @IsIn(['CUSTOMER', 'VENDOR', 'ALL'], { message: 'side must be CUSTOMER, VENDOR or ALL' })
  side?: 'CUSTOMER' | 'VENDOR' | 'ALL';

  @IsOptional()
  @IsUUID('all', { message: 'partnerId must be a valid ID' })
  partnerId?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'dateFrom must be a valid ISO date (YYYY-MM-DD)' })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'dateTo must be a valid ISO date (YYYY-MM-DD)' })
  dateTo?: string;
}

/** Version check that clients may omit (the action is guarded by the document status anyway) */
export class OptionalVersionDto {
  @IsOptional()
  @ToNumber()
  @IsInt({ message: 'The document version must be a whole number' })
  version?: number;
}

export class CancelDto extends VersionDto {
  @IsString()
  @MinLength(3, { message: 'The cancellation reason needs at least 3 characters' })
  @MaxLength(500)
  reason: string;
}

export class CreateFromSalesOrderDto {
  @IsIn(['REGULAR', 'DOWN_PAYMENT_PERCENT', 'DOWN_PAYMENT_FIXED'], { message: 'Invalid invoice kind' })
  kind: 'REGULAR' | 'DOWN_PAYMENT_PERCENT' | 'DOWN_PAYMENT_FIXED';

  @IsOptional()
  @IsIn(['ORDERED', 'DELIVERED'], { message: 'Invalid invoicing basis' })
  basis?: 'ORDERED' | 'DELIVERED';

  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'Percentage must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The down payment percentage must be greater than 0' })
  @Max(100, { message: 'The down payment percentage can be at most 100%' })
  percent?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'Amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The down payment amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount?: number;

  @IsString()
  // `sub-` is reserved: the server derives the key of a subscription period as sub-<order>-<period>
  @Matches(/^(?!sub-)[A-Za-z0-9-]{8,100}$/, { message: 'Invalid request key' })
  requestKey: string;
}

export class CreateFromPurchaseOrderDto {
  @IsOptional()
  @IsIn(['ORDERED', 'RECEIVED'], { message: 'Invalid invoicing basis' })
  basis?: 'ORDERED' | 'RECEIVED';

  @IsString()
  // `sub-` is reserved: the server derives the key of a subscription period as sub-<order>-<period>
  @Matches(/^(?!sub-)[A-Za-z0-9-]{8,100}$/, { message: 'Invalid request key' })
  requestKey: string;
}

export class PaymentAllocationDto {
  @IsUUID('all', { message: 'Invalid document ID' })
  invoiceId: string;

  @ToNumber()
  @IsNumber(MONEY, { message: 'The allocation amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The allocation amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount: number;
}

export class RegisterPaymentDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,100}$/, { message: 'Invalid idempotency key' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'A payment journal is required' })
  journalId: string;

  @IsIn(['CASH', 'BANK_TRANSFER', 'OTHER'], { message: 'Invalid payment method' })
  method: 'CASH' | 'BANK_TRANSFER' | 'OTHER';

  @IsOptional()
  @IsDateString({}, { message: 'Invalid payment date format' })
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string | null;

  /**
   * The total received or paid (Odoo Register Payment: Amount). Without it the payment is the sum of its allocations. More than
   * the allocations leaves the rest open as a credit of the partner ("Keep open"), to apply to a document later.
   */
  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'The amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount?: number;

  /** Needed only when there is no document to allocate to (an advance payment): who pays or is paid, and on which side */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid partner' })
  partnerId?: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'VENDOR'], { message: 'Invalid partner type' })
  partnerType?: 'CUSTOMER' | 'VENDOR';

  /**
   * What to do with the difference between the amount and the allocations (Odoo "Payment Difference Handling"): OPEN keeps an
   * overpayment as a credit of the partner (the default); WRITE_OFF posts the difference, in either direction, to the account
   * given, so that the documents are paid in full ("Mark as fully paid").
   */
  @IsOptional()
  @IsIn(['OPEN', 'WRITE_OFF'], { message: 'Invalid payment difference handling' })
  differenceHandling?: 'OPEN' | 'WRITE_OFF';

  @IsOptional()
  @IsUUID('all', { message: 'Invalid difference account' })
  writeoffAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  writeoffLabel?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  @ArrayMaxSize(200)
  allocations?: PaymentAllocationDto[];
}

/** Give back the open credit of a payment: an outgoing payment to the customer, or an incoming one from the vendor */
export class RefundPaymentDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,100}$/, { message: 'Invalid idempotency key' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'A payment journal is required' })
  journalId: string;

  @IsIn(['CASH', 'BANK_TRANSFER', 'OTHER'], { message: 'Invalid payment method' })
  method: 'CASH' | 'BANK_TRANSFER' | 'OTHER';

  @IsOptional()
  @IsDateString({}, { message: 'Invalid payment date format' })
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string | null;

  /** Defaults to the whole open credit */
  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'The amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount?: number;
}

export class ApplyCreditDto {
  /** The payment or the credit note whose open balance is applied to the document */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment' })
  paymentId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid credit note' })
  creditNoteId?: string;

  /** Defaults to the smaller of what is due on the document and what the credit still holds */
  @IsOptional()
  @ToNumber()
  @IsNumber(MONEY, { message: 'The amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount?: number;
}

export class CreatePaymentJournalDto {
  @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'Journal code: 2–10 letters or digits' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsIn(['CASH', 'BANK'], { message: 'The payment journal type must be CASH or BANK' })
  type: 'CASH' | 'BANK';

  @Matches(/^[0-9]{3,10}$/, { message: 'Account code: 3–10 digits' })
  accountCode: string;
}

export class UpdateAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;
}

export class QueryInvoicesDto {
  @IsOptional()
  @IsIn(DOCUMENT_TYPES)
  documentType?: (typeof DOCUMENT_TYPES)[number];

  @IsOptional()
  @IsIn(['customer', 'vendor', 'credit'])
  group?: 'customer' | 'vendor' | 'credit';

  @IsOptional()
  @IsIn(['DRAFT', 'POSTED', 'CANCELLED'])
  status?: 'DRAFT' | 'POSTED' | 'CANCELLED';

  @IsOptional()
  @IsIn(['NOT_PAID', 'PARTIAL', 'PAID'])
  paymentState?: 'NOT_PAID' | 'PARTIAL' | 'PAID';

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  downPayment?: boolean;

  @IsOptional()
  @IsUUID('all')
  partnerId?: string;

  @IsOptional()
  @IsUUID('all')
  salesOrderId?: string;

  @IsOptional()
  @IsUUID('all')
  purchaseOrderId?: string;

  /** Credit notes issued against this document. */
  @IsOptional()
  @IsUUID('all')
  originInvoiceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class QueryPaymentsDto {
  @IsOptional()
  @IsIn(['INBOUND', 'OUTBOUND'])
  direction?: 'INBOUND' | 'OUTBOUND';

  @IsOptional()
  @IsIn(['POSTED', 'CANCELLED'])
  status?: 'POSTED' | 'CANCELLED';

  @IsOptional()
  @IsUUID('all')
  partnerId?: string;

  @IsOptional()
  @IsUUID('all')
  invoiceId?: string;

  /** 'true': only posted payments that still hold an amount that is not applied to a document */
  @IsOptional()
  @IsIn(['true', 'false'])
  unallocated?: 'true' | 'false';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

// -------------------------------------------------------------
// e-FAKTUR CORETAX (Phase 17.3)
// -------------------------------------------------------------

export class QueryEfakturDto {
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Invalid start date' })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Invalid end date' })
  to?: string;
}

export class ExportEfakturDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one invoice to export' })
  @ArrayMaxSize(1000, { message: 'One import file holds at most 1000 invoices' })
  @IsUUID('4', { each: true })
  invoiceIds: string[];
}

export class UpdateEfakturDto {
  @IsOptional()
  @IsIn(['01', '02', '03', '04'], { message: 'Supported transaction codes: 01, 02, 03, 04' })
  transactionCode?: '01' | '02' | '03' | '04';

  /** NSFP from Coretax; null or empty clears it */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  taxInvoiceNumber?: string | null;
}

// -------------------------------------------------------------
// PPh WITHHOLDING & REGISTER BUKTI POTONG (Phase 18.4a)
// -------------------------------------------------------------

export class QueryWithholdingCertificatesDto {
  @IsOptional()
  @IsIn(['OUTBOUND_VENDOR', 'INBOUND_CUSTOMER'])
  direction?: 'OUTBOUND_VENDOR' | 'INBOUND_CUSTOMER';

  @IsOptional()
  @IsIn(['PPH_23', 'PPH_4_2', 'PPH_21', 'PPH_22'])
  taxType?: 'PPH_23' | 'PPH_4_2' | 'PPH_21' | 'PPH_22';

  @IsOptional()
  @IsIn(['POSTED', 'SETTLED', 'REPORTED', 'CANCELLED'])
  status?: 'POSTED' | 'SETTLED' | 'REPORTED' | 'CANCELLED';

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Invalid start date' })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Invalid end date' })
  to?: string;

  @IsOptional()
  @Matches(/^[0-9]{4}-(0[1-9]|1[0-2])$/, { message: 'Reported period must be YYYY-MM' })
  reportedPeriod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class UpdateWithholdingCertificateDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  certificateNumber?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid certificate date format' })
  certificateDate?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Matches(/^[A-Za-z0-9]{16}$/, { message: 'NTPN must be exactly 16 alphanumeric characters' })
  ntpn?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsDateString({}, { message: 'Invalid settlement date format' })
  settledAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Matches(/^[0-9]{4}-(0[1-9]|1[0-2])$/, { message: 'Reported period (Masa Pajak) must follow YYYY-MM format' })
  reportedPeriod?: string | null;

  @IsOptional()
  @IsIn(['POSTED', 'SETTLED', 'REPORTED'], { message: 'Status must be POSTED, SETTLED, or REPORTED' })
  status?: 'POSTED' | 'SETTLED' | 'REPORTED';

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}
