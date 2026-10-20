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
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePurchaseOrderLineDto {
  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNotEmpty({ message: 'Kuantitas (quantity) wajib diisi' })
  @IsNumber({}, { message: 'Kuantitas harus berupa bilangan numerik' })
  @Min(0.0001, { message: 'Kuantitas minimal 0.0001' })
  @Type(() => Number)
  quantity: number;

  @IsNotEmpty({ message: 'Satuan ukuran (UoM) wajib dipilih' })
  @IsUUID('all', { message: 'ID Satuan ukuran (UoM) tidak valid' })
  uomId: string;

  @IsNotEmpty({ message: 'Harga satuan (unit price) wajib diisi' })
  @IsNumber({}, { message: 'Harga satuan harus berupa angka' })
  @Min(0, { message: 'Harga satuan tidak boleh negatif' })
  @Type(() => Number)
  unitPrice: number;

  @IsOptional()
  @IsNumber({}, { message: 'Diskon harus berupa angka persentase' })
  @Min(0, { message: 'Diskon minimal 0%' })
  @Max(100, { message: 'Diskon maksimal 100%' })
  @Type(() => Number)
  discountPercent?: number = 0;

  @IsOptional()
  @IsInt({ message: 'Lead time harus berupa angka hari' })
  @Min(0, { message: 'Lead time minimal 0 hari' })
  @Type(() => Number)
  leadTimeDays?: number = 1;
}

export class CreatePurchaseOrderDto {
  @IsNotEmpty({ message: 'Vendor wajib dipilih' })
  @IsUUID('all', { message: 'ID Vendor tidak valid' })
  vendorId: string;

  @IsOptional()
  @IsString()
  vendorReference?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal pesanan tidak valid' })
  orderDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal perkiraan kedatangan tidak valid' })
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsString()
  alternativeGroupId?: string;

  @IsArray({ message: 'Daftar item pesanan harus berupa array' })
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  lines: CreatePurchaseOrderLineDto[];
}

export class UpdatePurchaseOrderDto {
  @IsOptional()
  @IsUUID('all', { message: 'ID Vendor tidak valid' })
  vendorId?: string;

  @IsOptional()
  @IsString()
  vendorReference?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal pesanan tidak valid' })
  orderDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal perkiraan kedatangan tidak valid' })
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsArray({ message: 'Daftar item pesanan harus berupa array' })
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  lines?: CreatePurchaseOrderLineDto[];
}

export class CancelPurchaseOrderDto {
  @IsNotEmpty({ message: 'Alasan pembatalan wajib diisi' })
  @IsString()
  reason: string;
}

export class CreateAlternativeRfqDto {
  @IsNotEmpty({ message: 'ID RFQ asal wajib diisi' })
  @IsUUID('all', { message: 'ID RFQ asal tidak valid' })
  sourceRfqId: string;

  @IsNotEmpty({ message: 'Vendor tujuan alternatif wajib dipilih' })
  @IsUUID('all', { message: 'ID Vendor tujuan tidak valid' })
  targetVendorId: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateVendorProductPriceDto {
  @IsNotEmpty({ message: 'Vendor wajib dipilih' })
  @IsUUID('all', { message: 'ID Vendor tidak valid' })
  vendorId: string;

  @IsNotEmpty({ message: 'Produk wajib dipilih' })
  @IsUUID('all', { message: 'ID Produk tidak valid' })
  productId: string;

  @IsOptional()
  @IsNumber({}, { message: 'Kuantitas minimal harus berupa angka' })
  @Min(0.0001, { message: 'Kuantitas minimal 0.0001' })
  @Type(() => Number)
  minQuantity?: number = 1.0;

  @IsNotEmpty({ message: 'Satuan ukuran (UoM) wajib dipilih' })
  @IsUUID('all', { message: 'ID Satuan ukuran tidak valid' })
  uomId: string;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsNotEmpty({ message: 'Harga acuan vendor wajib diisi' })
  @IsNumber({}, { message: 'Harga acuan harus berupa angka' })
  @Min(0, { message: 'Harga acuan tidak boleh negatif' })
  @Type(() => Number)
  unitPrice: number;

  @IsOptional()
  @IsInt({ message: 'Lead time harus berupa angka hari' })
  @Min(0, { message: 'Lead time minimal 0 hari' })
  @Type(() => Number)
  leadTimeDays?: number = 1;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal berlaku awal tidak valid' })
  validFrom?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal berlaku akhir tidak valid' })
  validTo?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;
}

export class UpdateVendorProductPriceDto {
  @IsOptional()
  @IsNumber({}, { message: 'Kuantitas minimal harus berupa angka' })
  @Min(0.0001, { message: 'Kuantitas minimal 0.0001' })
  @Type(() => Number)
  minQuantity?: number;

  @IsOptional()
  @IsUUID('all', { message: 'ID Satuan ukuran tidak valid' })
  uomId?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Harga acuan harus berupa angka' })
  @Min(0, { message: 'Harga acuan tidak boleh negatif' })
  @Type(() => Number)
  unitPrice?: number;

  @IsOptional()
  @IsInt({ message: 'Lead time harus berupa angka hari' })
  @Min(0, { message: 'Lead time minimal 0 hari' })
  @Type(() => Number)
  leadTimeDays?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal berlaku awal tidak valid' })
  validFrom?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal berlaku akhir tidak valid' })
  validTo?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
