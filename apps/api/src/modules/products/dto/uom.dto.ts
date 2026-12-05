import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsUUID, IsIn, ValidateIf } from 'class-validator';
import { CORETAX_UNIT_CODES } from '@nusa-erp/core-manifest';
import { Transform } from 'class-transformer';

export class CreateUomCategoryDto {
  @IsString()
  @IsNotEmpty({ message: 'UoM category name is required' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;
}

export class CreateUomDto {
  @IsString()
  @IsNotEmpty({ message: 'Select a UoM category' })
  @IsUUID('all', { message: 'UoM category ID must be a valid UUID' })
  categoryId: string;

  @IsString()
  @IsNotEmpty({ message: 'Unit name is required' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsString()
  @IsNotEmpty({ message: 'Unit symbol is required (e.g. pcs, kg, m)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  symbol: string;

  @IsNotEmpty({ message: 'Conversion factor to the base unit is required' })
  conversionFactor: number | string;

  @IsOptional()
  roundingPrecision?: number | string;

  @IsOptional()
  @IsBoolean()
  isBaseUnit?: boolean = false;

  /** DJP unit code for e-Faktur (Phase 17.3); null clears it */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(CORETAX_UNIT_CODES.map((u) => u.code), { message: 'Unknown Coretax unit code' })
  coretaxUnitCode?: string | null;
}

export class UpdateUomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Unit name cannot be empty' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Unit symbol cannot be empty' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  symbol?: string;

  @IsOptional()
  conversionFactor?: number | string;

  @IsOptional()
  roundingPrecision?: number | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** DJP unit code for e-Faktur (Phase 17.3); null clears it */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(CORETAX_UNIT_CODES.map((u) => u.code), { message: 'Unknown Coretax unit code' })
  coretaxUnitCode?: string | null;
}

export class ConvertUomDto {
  @IsString()
  @IsNotEmpty({ message: 'Source unit ID is required' })
  @IsUUID('all', { message: 'Source unit ID must be a valid UUID' })
  fromUomId: string;

  @IsString()
  @IsNotEmpty({ message: 'Target unit ID is required' })
  @IsUUID('all', { message: 'Target unit ID must be a valid UUID' })
  toUomId: string;

  @IsNotEmpty({ message: 'Quantity to convert is required' })
  quantity: number | string;
}
