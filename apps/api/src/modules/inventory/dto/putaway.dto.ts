import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class CreatePutawayRuleDto {
  @IsUUID('all', { message: 'Invalid location ID' })
  locationInId: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid product ID' })
  productId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid product category ID' })
  categoryId?: string | null;

  @IsUUID('all', { message: 'Invalid location ID' })
  locationOutId: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePutawayRuleDto {
  @IsOptional()
  @IsUUID('all', { message: 'Invalid location ID' })
  locationInId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid product ID' })
  productId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid product category ID' })
  categoryId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid location ID' })
  locationOutId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryPutawayRulesDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID('all')
  locationInId?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  includeInactive?: boolean;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class CreateRevaluationDto {
  @IsUUID('all', { message: 'Invalid product ID' })
  productId: string;

  /** What the whole stock on hand of the product is worth after the revaluation */
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  newValue: number;

  @IsString()
  @MinLength(5, { message: 'The reason needs at least 5 characters' })
  @MaxLength(255)
  reason: string;
}
