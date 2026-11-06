import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const SPLIT_METHODS = ['EQUAL', 'BY_QUANTITY', 'BY_CURRENT_COST', 'BY_WEIGHT', 'BY_VOLUME'] as const;
type Split = (typeof SPLIT_METHODS)[number];

export class LandedCostLineDto {
  @IsOptional()
  @IsUUID('all', { message: 'Invalid product' })
  productId?: string | null;

  @IsString()
  @IsNotEmpty({ message: 'A description is required' })
  @MaxLength(255)
  name: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid account' })
  accountId?: string | null;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'The cost must be a number with at most 2 decimals' })
  @Min(-1_000_000_000_000)
  @Max(1_000_000_000_000)
  amount: number;

  @IsIn(SPLIT_METHODS, { message: 'Invalid split method' })
  splitMethod: Split;
}

export class CreateLandedCostDto {
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true, message: 'Invalid transfer' })
  operationIds: string[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one cost line' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => LandedCostLineDto)
  lines: LandedCostLineDto[];
}

export class UpdateLandedCostDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version: number;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true, message: 'Invalid transfer' })
  operationIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one cost line' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => LandedCostLineDto)
  lines?: LandedCostLineDto[];
}

export class LandedCostVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version: number;
}

export class QueryLandedCostsDto {
  @IsOptional()
  @IsIn(['DRAFT', 'POSTED', 'CANCELLED'])
  status?: 'DRAFT' | 'POSTED' | 'CANCELLED';

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID('all')
  vendorBillId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class QueryEligibleOperationsDto {
  @IsOptional()
  @IsString()
  search?: string;
}
