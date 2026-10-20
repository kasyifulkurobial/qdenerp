import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsInt,
  IsDateString,
  IsEnum,
  IsArray,
  ValidateNested,
  Min,
  Max,
  IsIn,
  IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SalesOrderStatus } from '@prisma/client';

export class CreateSalesOrderLineDto {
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
}

export class CreateSalesOrderDto {
  @IsNotEmpty({ message: 'Pelanggan (customer) wajib dipilih' })
  @IsUUID('all', { message: 'ID Pelanggan tidak valid' })
  customerId: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID Peluang CRM tidak valid' })
  opportunityId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal penawaran tidak valid' })
  quotationDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal kedaluwarsa tidak valid' })
  expirationDate?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsArray({ message: 'Daftar item pesanan harus berupa array' })
  @ValidateNested({ each: true })
  @Type(() => CreateSalesOrderLineDto)
  lines: CreateSalesOrderLineDto[];
}

export class UpdateSalesOrderDto {
  @IsOptional()
  @IsUUID('all', { message: 'ID Pelanggan tidak valid' })
  customerId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID Peluang CRM tidak valid' })
  opportunityId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal penawaran tidak valid' })
  quotationDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal kedaluwarsa tidak valid' })
  expirationDate?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsArray({ message: 'Daftar item pesanan harus berupa array' })
  @ValidateNested({ each: true })
  @Type(() => CreateSalesOrderLineDto)
  lines?: CreateSalesOrderLineDto[];
}

export class CancelSalesOrderDto {
  @IsNotEmpty({ message: 'Alasan pembatalan (reason) wajib diisi' })
  @IsString({ message: 'Alasan pembatalan harus berupa teks' })
  reason: string;
}

export class QuerySalesOrderDto {
  @IsOptional()
  @IsEnum(SalesOrderStatus, { message: 'Status dokumen penjualan tidak valid' })
  status?: SalesOrderStatus;

  @IsOptional()
  @IsUUID('all', { message: 'ID Pelanggan tidak valid' })
  customerId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID Peluang CRM tidak valid' })
  opportunityId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  sortBy?: string = 'createdAt';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';
}
