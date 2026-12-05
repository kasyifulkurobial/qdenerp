import {
  IsIn,
  ValidateIf,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsUUID,
  IsBoolean,
  IsNumber,
  Min,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ProductType, PurchaseBillingPolicy, SalesInvoicePolicy, TrackingMethod } from '@prisma/client';

const optionalNullableInt = ({ value }: { value: unknown }) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
};

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Product name cannot be empty' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value))
  internalReference?: string | null;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value))
  barcode?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsEnum(ProductType, { message: 'Product type must be GOODS or SERVICE' })
  productType?: ProductType;

  @IsOptional()
  @IsEnum(PurchaseBillingPolicy, { message: 'Purchase billing policy must be ORDERED or RECEIVED' })
  purchasePolicy?: PurchaseBillingPolicy;

  @IsOptional()
  @IsEnum(SalesInvoicePolicy, { message: 'Sales invoicing policy must be ORDERED or DELIVERED' })
  salesInvoicePolicy?: SalesInvoicePolicy;

  @IsOptional()
  @IsBoolean()
  landedCostOk?: boolean;

  @IsOptional()
  @IsIn(['EQUAL', 'BY_QUANTITY', 'BY_CURRENT_COST', 'BY_WEIGHT', 'BY_VOLUME'], { message: 'Invalid landed cost split method' })
  landedCostSplitMethod?: 'EQUAL' | 'BY_QUANTITY' | 'BY_CURRENT_COST' | 'BY_WEIGHT' | 'BY_VOLUME';

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Weight must be a number' })
  @Min(0)
  weight?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Volume must be a number' })
  @Min(0)
  volume?: number;

  @IsOptional()
  @IsEnum(TrackingMethod, { message: 'Tracking method must be NONE, LOT, or SERIAL' })
  trackingMethod?: TrackingMethod;

  @IsOptional()
  @IsBoolean()
  useExpirationDate?: boolean;

  @IsOptional()
  @Transform(optionalNullableInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber({}, { message: 'Expiration time must be a number of days' })
  @Min(0)
  expirationTimeDays?: number | null;

  @IsOptional()
  @Transform(optionalNullableInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber({}, { message: 'Use time must be a number of days' })
  @Min(0)
  useTimeDays?: number | null;

  @IsOptional()
  @Transform(optionalNullableInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber({}, { message: 'Removal time must be a number of days' })
  @Min(0)
  removalTimeDays?: number | null;

  @IsOptional()
  @Transform(optionalNullableInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber({}, { message: 'Alert time must be a number of days' })
  @Min(0)
  alertTimeDays?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Category ID must be a valid UUID' })
  categoryId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Base unit ID must be a valid UUID' })
  baseUomId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Purchase unit ID must be a valid UUID' })
  purchaseUomId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Sales price must be a number' })
  @Min(0, { message: 'Sales price cannot be negative' })
  salePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Cost must be a number' })
  @Min(0, { message: 'Cost cannot be negative' })
  purchasePrice?: number;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsBoolean()
  canBeSold?: boolean;

  @IsOptional()
  @IsBoolean()
  canBePurchased?: boolean;

  /** Default PPN codes for new document lines (Phase 17.2); null clears */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Invalid sales tax code' })
  saleTaxCodeId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Invalid purchase tax code' })
  purchaseTaxCodeId?: string | null;
}
