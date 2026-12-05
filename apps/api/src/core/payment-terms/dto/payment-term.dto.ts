import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ToNumber } from '../../../common/to-number';
import type { PaymentTermValueType } from '@nusa-erp/core-manifest';

const VALUE_TYPES = ['PERCENT', 'FIXED', 'BALANCE'] as const;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class PaymentTermLineInputDto {
  @IsIn(VALUE_TYPES as unknown as string[], { message: 'Invalid value type' })
  valueType: PaymentTermValueType;

  @ToNumber()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'Value must be a number' })
  @Min(0, { message: 'Value cannot be negative' })
  @Max(9999999999999)
  value: number;

  @ToNumber()
  @IsInt({ message: 'Days must be a whole number' })
  @Min(0)
  @Max(3650)
  days: number;

  @IsOptional()
  @IsBoolean()
  endOfMonth?: boolean;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(0)
  @Max(100000)
  sequence?: number;
}

export class CreatePaymentTermDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Payment term name is required' })
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(0)
  @Max(100000)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsArray()
  @ArrayMinSize(1, { message: 'Payment term must have at least one line' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PaymentTermLineInputDto)
  lines: PaymentTermLineInputDto[];
}

export class UpdatePaymentTermDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Payment term name is required' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(0)
  @Max(100000)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Payment term must have at least one line' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PaymentTermLineInputDto)
  lines?: PaymentTermLineInputDto[];
}
