import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

export class GarmentModelDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{2,30}$/, { message: 'Model code must be 2–30 letters, digits or hyphens' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsUUID('all', { message: 'Select a product template' })
  templateId: string;

  @IsUUID('all', { message: 'Select a size attribute' })
  sizeAttributeId: string;

  @IsOptional()
  @IsUUID('all')
  colorAttributeId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class MatrixCellDto {
  @IsUUID('all')
  productId: string;

  @Type(() => Number)
  @IsInt({ message: 'The quantity per size must be a whole number' })
  @Min(0, { message: 'The quantity cannot be negative' })
  @Max(100000)
  quantity: number;
}

export class SizePriceDto {
  @IsUUID('all')
  sizeValueId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0, { message: 'A size price cannot be negative' })
  unitPrice: number;
}

export class MatrixOrderDto {
  @IsUUID('all')
  requestKey: string;

  @IsUUID('all', { message: 'Select a customer' })
  customerId: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => MatrixCellDto)
  cells: MatrixCellDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SizePriceDto)
  sizePrices?: SizePriceDto[];
}

export class WorkOrderLineDto {
  @IsUUID('all')
  productId: string;

  @Type(() => Number)
  @IsInt({ message: 'The planned quantity must be a whole number' })
  @Min(1, { message: 'The planned quantity must be at least 1' })
  @Max(1000000)
  plannedQuantity: number;
}

export class WorkOrderDto {
  @IsUUID('all', { message: 'Select a model' })
  modelId: string;

  @IsOptional()
  @IsUUID('all')
  salesOrderId?: string | null;

  @IsOptional()
  @IsUUID('all')
  responsibleId?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Enter at least one variant' })
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => WorkOrderLineDto)
  lines: WorkOrderLineDto[];
}

export class WorkOrderStatusDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsIn(['DRAFT', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  status: 'DRAFT' | 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
}

export class ProgressLineDto {
  @IsUUID('all')
  lineId: string;

  @Type(() => Number)
  @IsInt({ message: 'The completed quantity must be a whole number' })
  @Min(1)
  quantity: number;
}

export class WorkOrderProgressDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsString()
  @MinLength(3, { message: 'The progress note must be at least 3 characters' })
  @MaxLength(500)
  note: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ProgressLineDto)
  lines: ProgressLineDto[];
}

export class QueryWorkOrdersDto {
  @IsOptional()
  @IsIn(['DRAFT', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  status?: 'DRAFT' | 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

  @IsOptional()
  @IsUUID('all')
  salesOrderId?: string;

  @IsOptional()
  @IsUUID('all')
  modelId?: string;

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
