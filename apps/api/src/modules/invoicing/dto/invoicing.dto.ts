import {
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
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };
const QTY = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };
const MAX_AMOUNT = 9999999999999;
const DOCUMENT_TYPES = ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE', 'VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] as const;
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

export class InvoiceLineDto {
  @IsOptional()
  @IsUUID('all', { message: 'ID produk tidak valid' })
  productId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas harus berupa angka (maks. 4 desimal)' })
  @Min(0.0001, { message: 'Kuantitas minimal 0,0001' })
  @Max(99999999999)
  quantity: number;

  @IsOptional()
  @IsUUID('all', { message: 'ID satuan tidak valid' })
  uomId?: string | null;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Harga satuan harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Harga satuan tidak boleh negatif' })
  @Max(MAX_AMOUNT)
  unitPrice: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Diskon harus berupa angka' })
  @Min(0, { message: 'Diskon minimal 0%' })
  @Max(100, { message: 'Diskon maksimal 100%' })
  discountPercent?: number;
}

export class CreateInvoiceDto {
  @IsIn(['CUSTOMER_INVOICE', 'VENDOR_BILL'], { message: 'Tipe dokumen tidak valid' })
  documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL';

  @IsUUID('all', { message: 'Mitra wajib dipilih' })
  partnerId: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal faktur tidak valid' })
  invoiceDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal jatuh tempo tidak valid' })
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
  @ArrayMinSize(1, { message: 'Dokumen harus memiliki minimal 1 baris' })
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines: InvoiceLineDto[];
}

export class UpdateInvoiceDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;

  @IsOptional()
  @IsUUID('all', { message: 'ID mitra tidak valid' })
  partnerId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal faktur tidak valid' })
  invoiceDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal jatuh tempo tidak valid' })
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
  @ArrayMinSize(1, { message: 'Dokumen harus memiliki minimal 1 baris' })
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines?: InvoiceLineDto[];
}

export class VersionDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;
}

export class CancelDto extends VersionDto {
  @IsString()
  @MinLength(3, { message: 'Alasan pembatalan minimal 3 karakter' })
  @MaxLength(500)
  reason: string;
}

export class CreateFromSalesOrderDto {
  @IsIn(['REGULAR', 'DOWN_PAYMENT_PERCENT', 'DOWN_PAYMENT_FIXED'], { message: 'Jenis faktur tidak valid' })
  kind: 'REGULAR' | 'DOWN_PAYMENT_PERCENT' | 'DOWN_PAYMENT_FIXED';

  @IsOptional()
  @IsIn(['ORDERED', 'DELIVERED'], { message: 'Dasar penagihan tidak valid' })
  basis?: 'ORDERED' | 'DELIVERED';

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Persentase harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Persentase uang muka harus lebih dari 0' })
  @Max(100, { message: 'Persentase uang muka maksimal 100%' })
  percent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Nominal harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Nominal uang muka harus lebih dari 0' })
  @Max(MAX_AMOUNT)
  amount?: number;

  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,100}$/, { message: 'Kunci permintaan tidak valid' })
  requestKey: string;
}

export class CreateFromPurchaseOrderDto {
  @IsOptional()
  @IsIn(['ORDERED', 'RECEIVED'], { message: 'Dasar penagihan tidak valid' })
  basis?: 'ORDERED' | 'RECEIVED';

  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,100}$/, { message: 'Kunci permintaan tidak valid' })
  requestKey: string;
}

export class PaymentAllocationDto {
  @IsUUID('all', { message: 'ID dokumen tidak valid' })
  invoiceId: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Nominal alokasi harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Nominal alokasi harus lebih dari 0' })
  @Max(MAX_AMOUNT)
  amount: number;
}

export class RegisterPaymentDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,100}$/, { message: 'Kunci idempotensi tidak valid' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'Jurnal pembayaran wajib dipilih' })
  journalId: string;

  @IsIn(['CASH', 'BANK_TRANSFER', 'OTHER'], { message: 'Metode pembayaran tidak valid' })
  method: 'CASH' | 'BANK_TRANSFER' | 'OTHER';

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal pembayaran tidak valid' })
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Pembayaran harus dialokasikan ke minimal satu dokumen' })
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations: PaymentAllocationDto[];
}

export class CreatePaymentJournalDto {
  @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'Kode jurnal 2–10 huruf/angka' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsIn(['CASH', 'BANK'], { message: 'Tipe jurnal pembayaran hanya CASH atau BANK' })
  type: 'CASH' | 'BANK';

  @Matches(/^[0-9]{3,10}$/, { message: 'Kode akun 3–10 digit' })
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
