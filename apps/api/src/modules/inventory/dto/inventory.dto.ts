import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsInt,
  IsIn,
  IsUUID,
  IsBoolean,
  IsArray,
  IsDateString,
  ValidateNested,
  ArrayMinSize,
  MaxLength,
  MinLength,
  Matches,
  Min,
  Max,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

const LOCATION_TYPES = ['INTERNAL', 'TRANSIT', 'SUPPLIER', 'CUSTOMER', 'INVENTORY_ADJUSTMENT'] as const;
const OPERATION_TYPES = ['RECEIPT', 'DELIVERY', 'INTERNAL_TRANSFER', 'ADJUSTMENT'] as const;
const OPERATION_STATUSES = ['DRAFT', 'READY', 'DONE', 'CANCELLED'] as const;
const ADJUSTMENT_REASONS = ['INITIAL_STOCK', 'COUNT_CORRECTION', 'DAMAGED', 'LOSS', 'OTHER'] as const;
const QTY = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };

const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

// -------------------------------------------------------------
// WAREHOUSES & LOCATIONS
// -------------------------------------------------------------

export class CreateWarehouseDto {
  @IsNotEmpty({ message: 'Nama gudang wajib diisi' })
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNotEmpty({ message: 'Kode gudang wajib diisi' })
  @Matches(/^[A-Za-z0-9-]{1,10}$/, { message: 'Kode gudang 1–10 karakter: huruf, angka, atau tanda hubung' })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;
}

export class UpdateWarehouseDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateStockLocationDto {
  @IsNotEmpty({ message: 'Nama lokasi wajib diisi' })
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNotEmpty({ message: 'Kode lokasi wajib diisi' })
  @Matches(/^[A-Za-z0-9-]{1,20}$/, { message: 'Kode lokasi 1–20 karakter: huruf, angka, atau tanda hubung' })
  code: string;

  @IsIn(LOCATION_TYPES, { message: 'Tipe lokasi tidak valid' })
  type: (typeof LOCATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all', { message: 'ID gudang tidak valid' })
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'ID lokasi induk tidak valid' })
  parentId?: string | null;
}

export class UpdateStockLocationDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID lokasi induk tidak valid' })
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryLocationsDto {
  @IsOptional()
  @IsIn(LOCATION_TYPES)
  type?: (typeof LOCATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

// -------------------------------------------------------------
// OPERATIONS
// -------------------------------------------------------------

export class StockOperationLineDto {
  @IsUUID('all', { message: 'ID produk tidak valid' })
  productId: string;

  @IsUUID('all', { message: 'ID satuan ukuran tidak valid' })
  uomId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas rencana harus berupa angka (maks. 4 desimal)' })
  @Min(0, { message: 'Kuantitas rencana tidak boleh negatif' })
  @Max(99999999999)
  plannedQuantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas diproses harus berupa angka (maks. 4 desimal)' })
  @Min(0, { message: 'Kuantitas diproses tidak boleh negatif' })
  @Max(99999999999)
  doneQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas hitung fisik harus berupa angka (maks. 4 desimal)' })
  @Min(0, { message: 'Kuantitas hitung fisik tidak boleh negatif' })
  @Max(99999999999)
  countedQuantity?: number;
}

export class CreateStockOperationDto {
  @IsIn(OPERATION_TYPES, { message: 'Tipe operasi tidak valid' })
  type: (typeof OPERATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all', { message: 'ID lokasi asal tidak valid' })
  sourceLocationId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID lokasi tujuan tidak valid' })
  destinationLocationId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'ID mitra tidak valid' })
  partnerId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal jadwal tidak valid' })
  scheduledDate?: string;

  @IsOptional()
  @IsIn(ADJUSTMENT_REASONS, { message: 'Alasan penyesuaian tidak valid' })
  adjustmentReason?: (typeof ADJUSTMENT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Operasi stok harus memiliki minimal 1 baris produk' })
  @ValidateNested({ each: true })
  @Type(() => StockOperationLineDto)
  lines: StockOperationLineDto[];
}

export class UpdateStockOperationDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;

  @IsOptional()
  @IsUUID('all')
  sourceLocationId?: string;

  @IsOptional()
  @IsUUID('all')
  destinationLocationId?: string;

  @IsOptional()
  @IsUUID('all')
  partnerId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal jadwal tidak valid' })
  scheduledDate?: string;

  @IsOptional()
  @IsIn(ADJUSTMENT_REASONS, { message: 'Alasan penyesuaian tidak valid' })
  adjustmentReason?: (typeof ADJUSTMENT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Operasi stok harus memiliki minimal 1 baris produk' })
  @ValidateNested({ each: true })
  @Type(() => StockOperationLineDto)
  lines?: StockOperationLineDto[];
}

export class OperationVersionDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;
}

export class DoneQuantityDto {
  @IsUUID('all')
  lineId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Kuantitas diproses harus berupa angka (maks. 4 desimal)' })
  @Min(0, { message: 'Kuantitas diproses tidak boleh negatif' })
  @Max(99999999999)
  doneQuantity: number;
}

export class ValidateStockOperationDto extends OperationVersionDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DoneQuantityDto)
  lines?: DoneQuantityDto[];

  @IsOptional()
  @IsBoolean()
  createBackorder?: boolean;
}

export class CancelStockOperationDto extends OperationVersionDto {
  @IsString()
  @MinLength(3, { message: 'Alasan pembatalan minimal 3 karakter' })
  @MaxLength(500)
  reason: string;
}

export class QueryOperationsDto {
  @IsOptional()
  @IsIn(OPERATION_TYPES)
  type?: (typeof OPERATION_TYPES)[number];

  @IsOptional()
  @IsIn(OPERATION_STATUSES)
  status?: (typeof OPERATION_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID('all')
  salesOrderId?: string;

  @IsOptional()
  @IsUUID('all')
  purchaseOrderId?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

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

// -------------------------------------------------------------
// REPORTS
// -------------------------------------------------------------

export class QueryMovementsDto {
  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsUUID('all')
  locationId?: string;

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @IsUUID('all')
  operationId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal awal tidak valid' })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal akhir tidak valid' })
  dateTo?: string;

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

export class QueryStockDto {
  @IsOptional()
  @IsIn(['product', 'warehouse', 'location'])
  groupBy?: 'product' | 'warehouse' | 'location';

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @IsUUID('all')
  locationId?: string;

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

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
