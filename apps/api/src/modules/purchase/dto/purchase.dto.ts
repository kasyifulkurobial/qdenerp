import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsInt,
  IsDateString,
  IsArray,
  ValidateNested,
  Min,
  Max,
  IsUUID,
  IsBoolean,
  IsObject,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePurchaseOrderLineDto {
  /** The line of the order this one edits (a confirmed order is edited line by line, so its documents keep pointing at the lines) */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid order line ID' })
  id?: string;

  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsUUID()
  productId?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsNotEmpty({ message: 'Quantity is required' })
  @IsNumber({}, { message: 'Quantity must be a number' })
  @Min(0.0001, { message: 'Quantity must be at least 0.0001' })
  @Type(() => Number)
  quantity: number;

  @IsNotEmpty({ message: 'Select a unit of measure' })
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId: string;

  @IsNotEmpty({ message: 'Unit price is required' })
  @IsNumber({}, { message: 'Unit price must be a number' })
  @Min(0, { message: 'Unit price cannot be negative' })
  @Type(() => Number)
  unitPrice: number;

  @IsOptional()
  @IsNumber({}, { message: 'Discount must be a percentage' })
  @Min(0, { message: 'Discount must be at least 0%' })
  @Max(100, { message: 'Discount cannot exceed 100%' })
  @Type(() => Number)
  discountPercent?: number = 0;

  @IsOptional()
  @IsInt({ message: 'Lead time must be a whole number of days' })
  @Min(0, { message: 'Lead time must be at least 0 days' })
  @Type(() => Number)
  leadTimeDays?: number = 1;

  /** PPN code of the line (Phase 17.2); null or absent = no tax */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid tax code' })
  taxCodeId?: string | null;

  /** PPh Withholding code of the line (Phase 18.4a); null or absent = no withholding */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid withholding tax code' })
  withholdingTaxCodeId?: string | null;

  /** Analytic distribution { analyticAccountId: percent } (Phase 18.8) */
  @IsOptional()
  @IsObject({ message: 'Invalid analytic distribution' })
  analyticDistribution?: Record<string, number> | null;
}

export class CreatePurchaseOrderDto {
  @IsNotEmpty({ message: 'Select a vendor' })
  @IsUUID('all', { message: 'Invalid vendor ID' })
  vendorId: string;

  @IsOptional()
  @IsString()
  vendorReference?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid order date' })
  orderDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid expected arrival date' })
  expectedArrivalDate?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsString()
  alternativeGroupId?: string;

  @IsArray({ message: 'Order lines must be an array' })
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  @ArrayMaxSize(500)
  lines: CreatePurchaseOrderLineDto[];
}

export class UpdatePurchaseOrderDto {
  /** The version the editor loaded; when given, an edit made on an older copy is refused (409) */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Version must be a whole number' })
  @Min(1)
  version?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid vendor ID' })
  vendorId?: string;

  @IsOptional()
  @IsString()
  vendorReference?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid order date' })
  orderDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid expected arrival date' })
  expectedArrivalDate?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsArray({ message: 'Order lines must be an array' })
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  @ArrayMaxSize(500)
  lines?: CreatePurchaseOrderLineDto[];
}

export class ConfirmPurchaseOrderDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Version must be a whole number' })
  @Min(1)
  version?: number;

  @IsOptional()
  @IsBoolean()
  cancelAlternatives?: boolean;
}

export class CancelPurchaseOrderDto {
  @IsNotEmpty({ message: 'A cancellation reason is required' })
  @IsString()
  reason: string;
}

export class CreateAlternativeRfqDto {
  @IsNotEmpty({ message: 'The source RFQ ID is required' })
  @IsUUID('all', { message: 'Invalid source RFQ ID' })
  sourceRfqId: string;

  @IsNotEmpty({ message: 'Select the alternative vendor' })
  @IsUUID('all', { message: 'Invalid alternative vendor ID' })
  targetVendorId: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateVendorProductPriceDto {
  @IsNotEmpty({ message: 'Select a vendor' })
  @IsUUID('all', { message: 'Invalid vendor ID' })
  vendorId: string;

  @IsNotEmpty({ message: 'Select a product' })
  @IsUUID('all', { message: 'Invalid product ID' })
  productId: string;

  @IsOptional()
  @IsNumber({}, { message: 'Minimum quantity must be a number' })
  @Min(0.0001, { message: 'Quantity must be at least 0.0001' })
  @Type(() => Number)
  minQuantity?: number = 1.0;

  @IsNotEmpty({ message: 'Select a unit of measure' })
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId: string;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsNotEmpty({ message: 'The vendor price is required' })
  @IsNumber({}, { message: 'The vendor price must be a number' })
  @Min(0, { message: 'The vendor price cannot be negative' })
  @Type(() => Number)
  unitPrice: number;

  @IsOptional()
  @IsInt({ message: 'Lead time must be a whole number of days' })
  @Min(0, { message: 'Lead time must be at least 0 days' })
  @Type(() => Number)
  leadTimeDays?: number = 1;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid valid-from date' })
  validFrom?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid valid-to date' })
  validTo?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;
}

export class UpdateVendorProductPriceDto {
  @IsOptional()
  @IsNumber({}, { message: 'Minimum quantity must be a number' })
  @Min(0.0001, { message: 'Quantity must be at least 0.0001' })
  @Type(() => Number)
  minQuantity?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsNumber({}, { message: 'The vendor price must be a number' })
  @Min(0, { message: 'The vendor price cannot be negative' })
  @Type(() => Number)
  unitPrice?: number;

  @IsOptional()
  @IsInt({ message: 'Lead time must be a whole number of days' })
  @Min(0, { message: 'Lead time must be at least 0 days' })
  @Type(() => Number)
  leadTimeDays?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid valid-from date' })
  validFrom?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid valid-to date' })
  validTo?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PurchaseSettingsDto {
  @IsBoolean()
  doubleValidation: boolean;

  @Type(() => Number)
  @IsNumber({}, { message: 'The approval amount must be a number' })
  @Min(0, { message: 'The approval amount cannot be negative' })
  doubleValidationAmount: number;

  @IsOptional()
  @IsBoolean()
  lockConfirmedOrders?: boolean;
}

export class PurchaseBulkActionDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one order' })
  @ArrayMaxSize(100, { message: 'You can act on at most 100 orders at a time' })
  @IsUUID('all', { each: true, message: 'Invalid order ID' })
  ids: string[];

  @IsOptional()
  @IsString()
  reason?: string;
}
