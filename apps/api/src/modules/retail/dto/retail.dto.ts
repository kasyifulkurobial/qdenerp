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
  @IsNumber({}, { message: 'The minimum quantity must be a number' })
  @Min(0.0001, { message: 'The minimum quantity must be greater than 0' })
  minQuantity?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'The fixed price must be a number (max. 2 decimals)' })
  @Min(0, { message: 'The fixed price cannot be negative' })
  fixedPrice?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'The discount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The discount must be greater than 0%' })
  @Max(100, { message: 'The discount can be at most 100%' })
  discountPercent?: number | null;
}

export class PriceListDto {
  @IsString()
  @MinLength(2, { message: 'The price list name needs at least 2 characters' })
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsUUID('all')
  registerId?: string | null;

  @Type(() => Number)
  @IsInt({ message: 'The priority must be a whole number' })
  @Min(0)
  @Max(999)
  priority: number;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid start date' })
  startDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid end date' })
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
