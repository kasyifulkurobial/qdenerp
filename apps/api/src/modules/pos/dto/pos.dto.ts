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
  @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'The register code must have 2–10 letters/digits' })
  code: string;

  @IsString()
  @MinLength(2, { message: 'The register name needs at least 2 characters' })
  @MaxLength(120)
  name: string;

  @IsUUID('all', { message: 'Choose a warehouse' })
  warehouseId: string;

  @IsUUID('all', { message: 'Choose a stock location' })
  stockLocationId: string;

  @IsUUID('all', { message: 'Choose a cash journal' })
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

  /** Cash rounding step in Rupiah (Phase 17.2c); 0 = none */
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 50, 100, 200, 500, 1000], { message: 'Cash rounding must be 0, 50, 100, 200, 500 or 1,000 rupiah' })
  cashRoundingStep?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PaymentMethodDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @IsIn(PAYMENT_TYPES, { message: 'Invalid payment method type' })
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
  @IsUUID('all', { message: 'Choose a register' })
  registerId: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'The opening cash must be a number (max. 2 decimals)' })
  @Min(0, { message: 'The opening cash cannot be negative' })
  @Max(MAX_AMOUNT)
  openingCash: number;
}

export class SessionVersionDto {
  @Type(() => Number)
  @IsInt({ message: 'The session version is required' })
  version: number;
}

export class CloseSessionDto extends SessionVersionDto {
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'The counted cash must be a number (max. 2 decimals)' })
  @Min(0, { message: 'The counted cash cannot be negative' })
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
  @IsUUID('all', { message: 'Invalid product' })
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'The quantity must be a number (max. 4 decimals)' })
  @Min(0.0001, { message: 'The quantity must be greater than 0' })
  @Max(1000000)
  quantity: number;

  @IsOptional()
  @IsUUID('all')
  uomId?: string;

  /** The lot or serial of a tracked product; without one the sale takes the earliest-expiring free lots */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid lot' })
  lotId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0, { message: 'The discount cannot be negative' })
  @Max(100)
  discountPercent?: number;
}

export class CheckoutPaymentDto {
  @IsUUID('all', { message: 'Invalid payment method' })
  paymentMethodId: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'The payment amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The payment amount must be greater than 0' })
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
  @IsUUID('all', { message: 'Invalid idempotency key' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'Invalid session' })
  sessionId: string;

  @IsOptional()
  @IsUUID('all')
  customerId?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'The cart is empty' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CheckoutLineDto)
  lines: CheckoutLineDto[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Choose a payment method' })
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => CheckoutPaymentDto)
  payments: CheckoutPaymentDto[];

  @IsOptional()
  @IsUUID('all')
  loyaltyProgramId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  couponCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  loyaltyPointsSpent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  loyaltyDiscountAmount?: number;
}

export class ValidateCouponDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  promoCode: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  subtotal: number;

  @IsOptional()
  @IsUUID('all')
  customerId?: string | null;
}

export class CalculateRewardsDto {
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  subtotal: number;

  @IsOptional()
  @IsUUID('all')
  customerId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  promoCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  pointsToRedeem?: number;
}

export class VerifyPaymentDto {
  @Type(() => Number)
  @IsInt({ message: 'The order version is required' })
  version: number;

  @IsString()
  @MinLength(3, { message: 'Enter the bank transfer/QRIS reference number (min. 3 characters)' })
  @MaxLength(120)
  reference: string;
}

export class CancelOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'The order version is required' })
  version: number;

  @IsString()
  @MinLength(3, { message: 'The cancellation reason needs at least 3 characters' })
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
  @IsNumber(QTY, { message: 'The refund quantity must be a number (max. 4 decimals)' })
  @Min(0.0001, { message: 'The refund quantity must be greater than 0' })
  quantity: number;

  @IsBoolean()
  restock: boolean;
}

export class RefundDto {
  @IsUUID('all', { message: 'Invalid idempotency key' })
  idempotencyKey: string;

  @IsUUID('all', { message: 'Choose a refund method' })
  paymentMethodId: string;

  @IsOptional()
  @IsUUID('all')
  sessionId?: string | null;

  @IsString()
  @MinLength(5, { message: 'The refund reason needs at least 5 characters' })
  @MaxLength(500)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  @IsBoolean()
  confirmed: boolean;

  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one line to refund' })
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

export class LoyaltyProgramDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsIn(['LOYALTY_CARD', 'PROMOTION', 'COUPON'])
  programType: 'LOYALTY_CARD' | 'PROMOTION' | 'COUPON';

  @IsIn(['PERCENT', 'FIXED', 'POINTS'])
  rewardType: 'PERCENT' | 'FIXED' | 'POINTS';

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  rewardValue: number;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  minPurchase: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_-]*$/, { message: 'The code may only contain letters, digits, - and _' })
  promoCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  usageLimit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  perCustomerLimit?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(1)
  spendPerPoint?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(1)
  pointValue?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsDateString()
  endDate?: string | null;

  @IsBoolean()
  isActive: boolean;
}
