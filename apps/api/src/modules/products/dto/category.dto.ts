import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsIn, IsUUID, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { CostingMethod, ValuationMode } from '@nusa-erp/core-manifest';

export class CreateProductCategoryDto {
  @IsString()
  @IsNotEmpty({ message: 'Category name is required' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : undefined))
  code?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Parent category ID must be a valid UUID' })
  parentId?: string | null;

  @IsOptional()
  @IsIn(['AVCO', 'FIFO', 'STANDARD'])
  costingMethod?: CostingMethod;

  @IsOptional()
  @IsIn(['AUTOMATED', 'MANUAL'])
  valuationMode?: ValuationMode;
}

export class UpdateProductCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Category name cannot be empty' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value))
  code?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('all', { message: 'Parent category ID must be a valid UUID' })
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(['AVCO', 'FIFO', 'STANDARD'])
  costingMethod?: CostingMethod;

  @IsOptional()
  @IsIn(['AUTOMATED', 'MANUAL'])
  valuationMode?: ValuationMode;
}
