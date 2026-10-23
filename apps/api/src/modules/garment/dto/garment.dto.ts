import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

export class GarmentModelDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{2,30}$/, { message: 'Kode model 2–30 huruf/angka/tanda hubung' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsUUID('all', { message: 'Template produk wajib dipilih' })
  templateId: string;

  @IsUUID('all', { message: 'Atribut ukuran wajib dipilih' })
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
  @IsInt({ message: 'Kuantitas per ukuran harus bilangan bulat' })
  @Min(0, { message: 'Kuantitas tidak boleh negatif' })
  @Max(100000)
  quantity: number;
}

export class SizePriceDto {
  @IsUUID('all')
  sizeValueId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0, { message: 'Harga per ukuran tidak boleh negatif' })
  unitPrice: number;
}

export class MatrixOrderDto {
  @IsUUID('all')
  requestKey: string;

  @IsUUID('all', { message: 'Pelanggan wajib dipilih' })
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
  @IsInt({ message: 'Kuantitas rencana harus bilangan bulat' })
  @Min(1, { message: 'Kuantitas rencana minimal 1' })
  @Max(1000000)
  plannedQuantity: number;
}

export class WorkOrderDto {
  @IsUUID('all', { message: 'Model wajib dipilih' })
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
  @ArrayMinSize(1, { message: 'Isi minimal satu varian' })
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
  @IsInt({ message: 'Kuantitas selesai harus bilangan bulat' })
  @Min(1)
  quantity: number;
}

export class WorkOrderProgressDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsString()
  @MinLength(3, { message: 'Catatan progres minimal 3 karakter' })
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
