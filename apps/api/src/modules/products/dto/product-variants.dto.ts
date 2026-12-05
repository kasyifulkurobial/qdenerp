import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };

export class AttributeValueDto {
  @IsString()
  @MinLength(1, { message: 'Attribute value name is required' })
  @MaxLength(60)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{1,10}$/, { message: 'Value code must be 1–10 letters or digits (used in the SKU)' })
  code: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  priceExtra?: number;
}

export class UpdateAttributeDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Attribute name must be at least 2 characters' })
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;
}

export class UpdateAttributeValueDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Attribute value name is required' })
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{1,10}$/, { message: 'Value code must be 1–10 letters or digits (used in the SKU)' })
  code?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  priceExtra?: number;
}

export class AttributeDto {
  @IsString()
  @MinLength(2, { message: 'Attribute name must be at least 2 characters' })
  @MaxLength(60)
  name: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one attribute value' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AttributeValueDto)
  values: AttributeValueDto[];
}

export class CreateTemplateDto {
  @IsString()
  @MinLength(2, { message: 'Template name must be at least 2 characters' })
  @MaxLength(200)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{2,20}$/, { message: 'SKU prefix must be 2–20 letters or digits' })
  skuPrefix: string;

  @IsIn(['GOODS', 'SERVICE'])
  productType: 'GOODS' | 'SERVICE';

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all')
  categoryId?: string | null;

  @IsUUID('all', { message: 'Select a base unit of measure' })
  baseUomId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  salePrice: number;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  purchasePrice: number;

  @IsOptional()
  @IsIn(['ORDERED', 'RECEIVED'])
  purchasePolicy?: 'ORDERED' | 'RECEIVED';

  @IsOptional()
  @IsIn(['ORDERED', 'DELIVERED'])
  salesInvoicePolicy?: 'ORDERED' | 'DELIVERED';

  @IsOptional()
  @IsIn(['NONE', 'LOT', 'SERIAL'])
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';

  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one variant attribute' })
  @ArrayMaxSize(3, { message: 'A template can have at most three variant attributes' })
  @IsUUID('all', { each: true })
  attributeIds: string[];
}

export class UpdateTemplateDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Template name must be at least 2 characters' })
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{2,20}$/, { message: 'SKU prefix must be 2–20 letters or digits' })
  skuPrefix?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all')
  categoryId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  salePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsIn(['ORDERED', 'RECEIVED'])
  purchasePolicy?: 'ORDERED' | 'RECEIVED';

  @IsOptional()
  @IsIn(['ORDERED', 'DELIVERED'])
  salesInvoicePolicy?: 'ORDERED' | 'DELIVERED';

  @IsOptional()
  @IsIn(['NONE', 'LOT', 'SERIAL'])
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class VariantSelectionDto {
  @IsUUID('all')
  attributeId: string;

  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  valueIds: string[];
}

export class GenerateVariantsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => VariantSelectionDto)
  selections: VariantSelectionDto[];
}
