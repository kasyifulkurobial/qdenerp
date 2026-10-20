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

export class CreateProductDto {
  @IsString()
  @IsNotEmpty({ message: 'Nama produk wajib diisi' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : undefined))
  internalReference?: string; // SKU

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : undefined))
  barcode?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(ProductType, { message: 'Tipe produk harus GOODS atau SERVICE' })
  productType?: ProductType = ProductType.GOODS;

  @IsOptional()
  @IsUUID('4', { message: 'ID Kategori harus berformat UUID yang valid' })
  categoryId?: string;

  @IsString()
  @IsNotEmpty({ message: 'Satuan dasar (Base UoM) wajib dipilih' })
  @IsUUID('4', { message: 'ID Satuan dasar harus berformat UUID yang valid' })
  baseUomId: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID Satuan beli harus berformat UUID yang valid' })
  purchaseUomId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Harga jual harus berupa angka numerik' })
  @Min(0, { message: 'Harga jual tidak boleh kurang dari 0' })
  salePrice?: number = 0;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Harga beli harus berupa angka numerik' })
  @Min(0, { message: 'Harga beli tidak boleh kurang dari 0' })
  purchasePrice?: number = 0;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsOptional()
  @IsBoolean()
  canBeSold?: boolean = true;

  @IsOptional()
  @IsBoolean()
  canBePurchased?: boolean = true;
}
