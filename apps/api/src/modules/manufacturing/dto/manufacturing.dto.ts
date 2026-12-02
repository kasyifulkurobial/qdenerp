import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';

const QTY = { maxDecimalPlaces: 4 };
const MONEY = { maxDecimalPlaces: 2 };
const STATUSES = ['DRAFT', 'CONFIRMED', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;

export class WorkCenterDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'The code may only contain letters, digits, - and _' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  costPerHour: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  version?: number;
}

export class BomLineDto {
  @IsUUID('all')
  componentId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsUUID('all')
  uomId: string;
}

export class BomOperationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsUUID('all')
  workCenterId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  minutes: number;
}

export class BomByProductDto {
  @IsUUID('all')
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsUUID('all')
  uomId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  @Max(99.99)
  costShare: number;
}

export class BomDto {
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_/-]+$/, { message: 'The reference may only contain letters, digits, - _ and /' })
  code: string;

  @IsUUID('all')
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsUUID('all')
  uomId: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(['NORMAL', 'PHANTOM', 'SUBCONTRACT'])
  type?: 'NORMAL' | 'PHANTOM' | 'SUBCONTRACT';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  subcontractorIds?: string[];

  @IsOptional()
  @IsBoolean()
  makeToOrder?: boolean;

  @IsOptional()
  @IsBoolean()
  autoResupply?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  version?: number;

  @IsArray()
  @ArrayMinSize(1, { message: 'A bill of materials needs at least one component' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BomLineDto)
  lines: BomLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BomOperationDto)
  operations?: BomOperationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BomByProductDto)
  byProducts?: BomByProductDto[];
}

export class QueryBomsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeArchived?: boolean;
}

export class CreateProductionDto {
  @IsUUID('all')
  productId: string;

  @IsOptional()
  @IsUUID('all')
  bomId?: string | null;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsUUID('all')
  componentLocationId: string;

  @IsUUID('all')
  finishedLocationId: string;

  @IsOptional()
  @IsDateString()
  scheduledDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateProductionDto extends CreateProductionDto {
  @Type(() => Number)
  @IsInt()
  version: number;
}

export class VersionDto {
  @Type(() => Number)
  @IsInt()
  version: number;
}

export class CancelProductionDto extends VersionDto {
  @IsString()
  @MinLength(3, { message: 'The reason needs at least 3 characters' })
  @MaxLength(500)
  reason: string;
}

export class ConsumedComponentDto {
  @IsUUID('all')
  id: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0)
  consumedQuantity: number;
}

export class LotQuantityDto {
  @IsUUID('all')
  lotId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;
}

export class ComponentLotsDto {
  @IsUUID('all')
  componentId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => LotQuantityDto)
  lots: LotQuantityDto[];
}

export class DoneProductionDto extends VersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  finishedLotNumber?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ComponentLotsDto)
  lots?: ComponentLotsDto[];

  @IsOptional()
  @IsBoolean()
  createBackorder?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  producedQuantity?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ConsumedComponentDto)
  components?: ConsumedComponentDto[];
}

export class WorkOrderActionDto extends VersionDto {
  /** Minutes actually worked, when finishing; defaults to the time since it was started (at least the planned time is not forced) */
  @IsOptional()
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  // A work order that ran longer than 31 days is not a typed-in number: the minutes feed the labor cost of the finished goods
  @Max(44_640)
  actualMinutes?: number;
}

export class QueryProductionsDto {
  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

export class ScrapDto {
  @IsUUID('all')
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsOptional()
  @IsUUID('all')
  lotId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export class ResupplyDto {
  @IsUUID('all')
  bomId: string;

  @IsUUID('all')
  subcontractorId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity: number;

  @IsUUID('all')
  sourceLocationId: string;
}
