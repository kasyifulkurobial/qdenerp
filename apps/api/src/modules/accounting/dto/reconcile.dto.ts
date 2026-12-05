import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ToNumber } from '../../../common/to-number';

export class ReconcileModelLineDto {
  @IsUUID('all', { message: 'Invalid account' })
  accountId: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string | null;

  @IsIn(['PERCENTAGE', 'FIXED'], { message: 'Invalid amount type' })
  amountType: 'PERCENTAGE' | 'FIXED';

  /** A percentage of what is left on the statement line (up to 100), or a fixed amount */
  @ToNumber()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'The amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The amount must be greater than 0' })
  @Max(999999999999)
  amount: number;
}

export class CreateReconcileModelDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  /** Restrict the model to the statement lines of one bank or cash journal */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid journal' })
  journalId?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'A model needs at least one line' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ReconcileModelLineDto)
  lines: ReconcileModelLineDto[];
}

export class UpdateReconcileModelDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid journal' })
  journalId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'A model needs at least one line' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ReconcileModelLineDto)
  lines?: ReconcileModelLineDto[];
}

export class ApplyReconcileModelDto {
  @IsUUID('all', { message: 'Invalid model' })
  modelId: string;
}

export class UpdateLockDatesDto {
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsDateString({}, { message: 'Invalid date format' })
  fiscalLockDate?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsDateString({}, { message: 'Invalid date format' })
  taxLockDate?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsDateString({}, { message: 'Invalid date format' })
  saleLockDate?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsDateString({}, { message: 'Invalid date format' })
  purchaseLockDate?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsDateString({}, { message: 'Invalid date format' })
  hardLockDate?: string | null;
}

export class AutoMatchDto {
  @IsUUID('all', { message: 'Invalid journal' })
  journalId: string;
}
