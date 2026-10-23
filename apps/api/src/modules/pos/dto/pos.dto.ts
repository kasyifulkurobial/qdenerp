import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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
const PAYMENT_TYPES = ['CASH', 'BANK_TRANSFER', 'QRIS'] as const;
const ORDER_STATUSES = ['DRAFT', 'COMPLETED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

// -------------------------------------------------------------
// CONFIGURATION
// -------------------------------------------------------------

export class RegisterDto {
  @IsString()
  @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'Kode kasir 2–10 huruf/angka' })
  code: string;

  @IsString()
  @MinLength(2, { message: 'Nama kasir minimal 2 karakter' })
  @MaxLength(120)
  name: string;

  @IsUUID('all', { message: 'Gudang wajib dipilih' })
  warehouseId: string;

  @IsUUID('all', { message: 'Lokasi stok wajib dipilih' })
  stockLocationId: string;

  @IsUUID('all', { message: 'Jurnal kas wajib dipilih' })
  cashJournalId: string;

  @IsOptional()
  @IsUUID('all')
  defaultCustomerId?: string | null;

  @IsOptional()
  @IsUUID('all')
  differenceAccountId?: string | null;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  @Max(100)
  maxDiscountPercent: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PaymentMethodDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @IsIn(PAYMENT_TYPES, { message: 'Jenis metode pembayaran tidak valid' })
  type: (typeof PAYMENT_TYPES)[number];

  @IsOptional()
  @IsUUID('all')
  journalId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(999)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// -------------------------------------------------------------
// SESSIONS
// -------------------------------------------------------------

export class OpenSessionDto {
  @IsUUID('all', { message: 'Kasir wajib dipilih' })
  registerId: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Kas awal harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Kas awal tidak boleh negatif' })
  @Max(MAX_AMOUNT)
  openingCash: number;
}

export class SessionVersionDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi sesi wajib disertakan' })
  version: number;
}

export class CloseSessionDto extends SessionVersionDto {
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Kas terhitung harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Kas terhitung tidak boleh negatif' })
  @Max(MAX_AMOUNT)
  countedCash: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  differenceReason?: string | null;
}

export class QuerySessionsDto {
  @IsOptional()
  @IsUUID('all')
  registerId?: string;

  @IsOptional()
  @IsIn(['OPEN', 'CLOSING', 'CLOSED'])
  status?: 'OPEN' | 'CLOSING' | 'CLOSED';

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

// -------------------------------------------------------------
// CATALOG & CHECKOUT
// -------------------------------------------------------------

export class QueryCatalogDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID('all')
  categoryId?: string;
}

export class LookupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  code: string;
}

export class CheckoutLineDto {
  @IsUUID('all', { message: 'Produk tidak valid' })
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas harus berupa angka (maks. 4 desimal)' })
  @Min(0.0001, { message: 'Kuantitas harus lebih dari 0' })
  @Max(1000000)
  quantity: number;

  @IsOptional()
  @IsUUID('all')
  uomId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0, { message: 'Diskon tidak boleh negatif' })
  @Max(100)
  discountPercent?: number;
}

export class CheckoutPaymentDto {
  @IsUUID('all', { message: 'Metode pembayaran tidak valid' })
  paymentMethodId: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Nominal pembayaran harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Nominal pembayaran harus lebih dari 0' })
  @Max(MAX_AMOUNT)
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class CheckoutDto {
  @IsUUID('all', { message: 'Kunci idempotensi tidak valid' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'Sesi kasir tidak valid' })
  sessionId: string;

  @IsOptional()
  @IsUUID('all')
  customerId?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Keranjang masih kosong' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CheckoutLineDto)
  lines: CheckoutLineDto[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Pilih metode pembayaran' })
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => CheckoutPaymentDto)
  payments: CheckoutPaymentDto[];
}

export class VerifyPaymentDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi pesanan wajib disertakan' })
  version: number;

  @IsString()
  @MinLength(3, { message: 'Isi nomor referensi transfer/QRIS (min. 3 karakter)' })
  @MaxLength(120)
  reference: string;
}

export class CancelOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi pesanan wajib disertakan' })
  version: number;

  @IsString()
  @MinLength(3, { message: 'Alasan pembatalan minimal 3 karakter' })
  @MaxLength(500)
  reason: string;
}

export class QueryOrdersDto {
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: (typeof ORDER_STATUSES)[number];

  @IsOptional()
  @IsUUID('all')
  sessionId?: string;

  @IsOptional()
  @IsUUID('all')
  registerId?: string;

  @IsOptional()
  @IsUUID('all')
  customerId?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class QueryPaymentsDto {
  @IsOptional()
  @IsIn(PAYMENT_TYPES)
  methodType?: (typeof PAYMENT_TYPES)[number];

  @IsOptional()
  @IsIn(['PENDING', 'VERIFIED'])
  verificationStatus?: 'PENDING' | 'VERIFIED';

  @IsOptional()
  @IsUUID('all')
  sessionId?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

// -------------------------------------------------------------
// REFUNDS & REPORTS
// -------------------------------------------------------------

export class RefundLineDto {
  @IsUUID('all')
  orderLineId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas retur harus berupa angka (maks. 4 desimal)' })
  @Min(0.0001, { message: 'Kuantitas retur harus lebih dari 0' })
  quantity: number;

  @IsBoolean()
  restock: boolean;
}

export class RefundDto {
  @IsUUID('all', { message: 'Kunci idempotensi tidak valid' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'Metode pengembalian dana wajib dipilih' })
  paymentMethodId: string;

  @IsOptional()
  @IsUUID('all')
  sessionId?: string | null;

  @IsString()
  @MinLength(5, { message: 'Alasan retur minimal 5 karakter' })
  @MaxLength(500)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  @IsBoolean()
  confirmed: boolean;

  @IsArray()
  @ArrayMinSize(1, { message: 'Pilih minimal satu baris yang diretur' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RefundLineDto)
  lines: RefundLineDto[];
}

export class QueryReportDto {
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsUUID('all')
  registerId?: string;
}
