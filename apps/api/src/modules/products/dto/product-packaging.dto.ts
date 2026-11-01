import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsBoolean,
  IsInt,
  Min,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateProductPackagingDto {
  @IsString()
  @IsNotEmpty({ message: 'Packaging name is required' })
  @MaxLength(100)
  name: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4, allowInfinity: false, allowNaN: false }, { message: 'Quantity must be a valid number' })
  @Min(0.0001, { message: 'Quantity must be greater than zero' })
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  barcode?: string | null;

  @IsOptional()
  @IsBoolean()
  isDefaultSales?: boolean;

  @IsOptional()
  @IsBoolean()
  isDefaultPurchase?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;
}

export class UpdateProductPackagingDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4, allowInfinity: false, allowNaN: false }, { message: 'Quantity must be a valid number' })
  @Min(0.0001, { message: 'Quantity must be greater than zero' })
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  barcode?: string | null;

  @IsOptional()
  @IsBoolean()
  isDefaultSales?: boolean;

  @IsOptional()
  @IsBoolean()
  isDefaultPurchase?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;
}

