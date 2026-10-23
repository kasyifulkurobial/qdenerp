import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };

export class PriceListItemInputDto {
  @IsOptional()
  @IsUUID('all')
  productId?: string | null;

  @IsOptional()
  @IsUUID('all')
  templateId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Harga tetap harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Harga tetap tidak boleh negatif' })
  fixedPrice?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Diskon harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Diskon harus lebih dari 0%' })
  @Max(100, { message: 'Diskon maksimal 100%' })
  discountPercent?: number | null;
}

export class PriceListDto {
  @IsString()
  @MinLength(2, { message: 'Nama daftar harga minimal 2 karakter' })
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsUUID('all')
  registerId?: string | null;

  @Type(() => Number)
  @IsInt({ message: 'Prioritas harus bilangan bulat' })
  @Min(0)
  @Max(999)
  priority: number;

  @IsOptional()
  @IsDateString({}, { message: 'Tanggal mulai tidak valid' })
  startDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Tanggal akhir tidak valid' })
  endDate?: string | null;

  @IsBoolean()
  isActive: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  version?: number;

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => PriceListItemInputDto)
  items: PriceListItemInputDto[];
}

export class RetailCatalogQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID('all')
  templateId?: string;

  @IsOptional()
  @IsUUID('all')
  registerId?: string;
}
