import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const SCOPES = ['SALE', 'PURCHASE'] as const;
const WHT_TYPES = ['PPH_23', 'PPH_4_2', 'PPH_21', 'PPH_22'] as const;

export class CreateTaxCodeDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{2,20}$/, { message: 'Tax code: 2–20 characters, letters, digits or hyphens' })
  code!: string;

  @IsString()
  @MinLength(2, { message: 'Tax name must be at least 2 characters' })
  @MaxLength(100, { message: 'Tax name can be at most 100 characters' })
  name!: string;

  @IsIn(SCOPES as unknown as string[], { message: 'Tax scope must be SALE or PURCHASE' })
  scope!: 'SALE' | 'PURCHASE';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Rate must be a number (at most 2 decimals)' })
  @Min(0, { message: 'Rate must be at least 0%' })
  @Max(100, { message: 'Rate can be at most 100%' })
  rate!: number;

  @Type(() => Number)
  @IsInt({ message: 'DPP numerator must be an integer' })
  @Min(1)
  @Max(100)
  dppNumerator!: number;

  @Type(() => Number)
  @IsInt({ message: 'DPP denominator must be an integer' })
  @Min(1)
  @Max(100)
  dppDenominator!: number;

  @IsBoolean()
  priceIncluded!: boolean;
}

export class UpdateTaxCodeDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Tax name must be at least 2 characters' })
  @MaxLength(100, { message: 'Tax name can be at most 100 characters' })
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(SCOPES as unknown as string[], { message: 'Tax scope must be SALE or PURCHASE' })
  scope?: 'SALE' | 'PURCHASE';

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Rate must be a number (at most 2 decimals)' })
  @Min(0)
  @Max(100)
  rate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  dppNumerator?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  dppDenominator?: number;

  @IsOptional()
  @IsBoolean()
  priceIncluded?: boolean;
}

export class QueryTaxCodesDto {
  @IsOptional()
  @IsIn(SCOPES as unknown as string[])
  scope?: 'SALE' | 'PURCHASE';

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeInactive?: boolean;
}

export class CreateWithholdingTaxCodeDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{2,20}$/, { message: 'Withholding tax code: 2–20 characters, letters, digits or hyphens' })
  code!: string;

  @IsString()
  @MinLength(2, { message: 'Tax name must be at least 2 characters' })
  @MaxLength(100, { message: 'Tax name can be at most 100 characters' })
  name!: string;

  @IsIn(WHT_TYPES as unknown as string[], { message: 'Invalid PPh tax type (PPH_23, PPH_4_2, PPH_21, PPH_22)' })
  taxType!: 'PPH_23' | 'PPH_4_2' | 'PPH_21' | 'PPH_22';

  @IsString()
  @Matches(/^[0-9]{2}-[0-9]{3}-[0-9]{2}$/, { message: 'Tax object code (Kode Objek Pajak) must follow e-Bupot format XX-XXX-XX (e.g. 24-104-01)' })
  taxObjectCode!: string;

  @IsIn(SCOPES as unknown as string[], { message: 'Tax scope must be SALE or PURCHASE' })
  scope!: 'SALE' | 'PURCHASE';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Rate must be a number (at most 2 decimals)' })
  @Min(0.01, { message: 'Withholding rate must be greater than 0%' })
  @Max(100, { message: 'Withholding rate can be at most 100%' })
  rate!: number;
}

export class UpdateWithholdingTaxCodeDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Tax name must be at least 2 characters' })
  @MaxLength(100, { message: 'Tax name can be at most 100 characters' })
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(WHT_TYPES as unknown as string[], { message: 'Invalid PPh tax type' })
  taxType?: 'PPH_23' | 'PPH_4_2' | 'PPH_21' | 'PPH_22';

  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{2}-[0-9]{3}-[0-9]{2}$/, { message: 'Tax object code (Kode Objek Pajak) must follow e-Bupot format XX-XXX-XX' })
  taxObjectCode?: string;

  @IsOptional()
  @IsIn(SCOPES as unknown as string[], { message: 'Tax scope must be SALE or PURCHASE' })
  scope?: 'SALE' | 'PURCHASE';

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Rate must be a number (at most 2 decimals)' })
  @Min(0.01)
  @Max(100)
  rate?: number;
}
