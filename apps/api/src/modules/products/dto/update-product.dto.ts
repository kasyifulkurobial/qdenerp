import {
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
import { ProductType } from '@prisma/client';

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Nama produk tidak boleh kosong' })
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
  @IsEnum(ProductType, { message: 'Tipe produk harus GOODS atau SERVICE' })
  productType?: ProductType;

  @IsOptional()
  categoryId?: string | null;

  @IsOptional()
  @IsUUID('4', { message: 'ID Satuan dasar harus berformat UUID yang valid' })
  baseUomId?: string;

  @IsOptional()
  purchaseUomId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Harga jual harus berupa angka numerik' })
  @Min(0, { message: 'Harga jual tidak boleh kurang dari 0' })
  salePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Harga beli harus berupa angka numerik' })
  @Min(0, { message: 'Harga beli tidak boleh kurang dari 0' })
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

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
