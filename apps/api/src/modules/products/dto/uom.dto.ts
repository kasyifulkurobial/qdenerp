import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateUomDto {
  @IsString()
  @IsNotEmpty({ message: 'Kategori UoM wajib dipilih' })
  @IsUUID('4', { message: 'ID Kategori UoM harus berupa UUID yang valid' })
  categoryId: string;

  @IsString()
  @IsNotEmpty({ message: 'Nama satuan wajib diisi' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsString()
  @IsNotEmpty({ message: 'Simbol satuan wajib diisi (misal: pcs, kg, m)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  symbol: string;

  @IsNotEmpty({ message: 'Faktor konversi terhadap satuan dasar wajib diisi' })
  conversionFactor: number | string;

  @IsOptional()
  roundingPrecision?: number | string;

  @IsOptional()
  @IsBoolean()
  isBaseUnit?: boolean = false;
}

export class UpdateUomDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Nama satuan tidak boleh kosong' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Simbol satuan tidak boleh kosong' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  symbol?: string;

  @IsOptional()
  conversionFactor?: number | string;

  @IsOptional()
  roundingPrecision?: number | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ConvertUomDto {
  @IsString()
  @IsNotEmpty({ message: 'ID Satuan asal wajib diisi' })
  @IsUUID('4', { message: 'ID Satuan asal harus berupa UUID yang valid' })
  fromUomId: string;

  @IsString()
  @IsNotEmpty({ message: 'ID Satuan tujuan wajib diisi' })
  @IsUUID('4', { message: 'ID Satuan tujuan harus berupa UUID yang valid' })
  toUomId: string;

  @IsNotEmpty({ message: 'Kuantitas yang akan dikonversi wajib diisi' })
  quantity: number | string;
}
