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
  ArrayMaxSize,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

const LOCATION_TYPES = ['INTERNAL', 'TRANSIT', 'SUPPLIER', 'CUSTOMER', 'INVENTORY_ADJUSTMENT'] as const;
const OPERATION_TYPES = ['RECEIPT', 'DELIVERY', 'INTERNAL_TRANSFER', 'ADJUSTMENT'] as const;
const QUERY_OPERATION_TYPES = ['RECEIPT', 'DELIVERY', 'INTERNAL_TRANSFER', 'ADJUSTMENT', 'PRODUCTION'] as const;
const OPERATION_STATUSES = ['DRAFT', 'READY', 'DONE', 'CANCELLED'] as const;
const ADJUSTMENT_REASONS = ['INITIAL_STOCK', 'COUNT_CORRECTION', 'DAMAGED', 'LOSS', 'OTHER'] as const;
const SCHEDULE_BUCKETS = ['before', 'yesterday', 'today', 'day_1', 'day_2', 'after'] as const;
const QTY = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };

const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

// -------------------------------------------------------------
// WAREHOUSES & LOCATIONS
// -------------------------------------------------------------

export class CreateWarehouseDto {
  @IsNotEmpty({ message: 'Warehouse name is required' })
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNotEmpty({ message: 'Warehouse code is required' })
  @Matches(/^[A-Za-z0-9-]{1,10}$/, { message: 'Warehouse code must be 1–10 characters: letters, digits or hyphens' })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsString()
  @IsIn(['one_step', 'two_steps', 'three_steps'])
  receptionSteps?: 'one_step' | 'two_steps' | 'three_steps';

  @IsOptional()
  @IsString()
  @IsIn(['ship_only', 'pick_ship', 'pick_pack_ship'])
  deliverySteps?: 'ship_only' | 'pick_ship' | 'pick_pack_ship';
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

  @IsOptional()
  @IsString()
  @IsIn(['one_step', 'two_steps', 'three_steps'])
  receptionSteps?: 'one_step' | 'two_steps' | 'three_steps';

  @IsOptional()
  @IsString()
  @IsIn(['ship_only', 'pick_ship', 'pick_pack_ship'])
  deliverySteps?: 'ship_only' | 'pick_ship' | 'pick_pack_ship';
}

export class CreateStockLocationDto {
  @IsNotEmpty({ message: 'Location name is required' })
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNotEmpty({ message: 'Location code is required' })
  @Matches(/^[A-Za-z0-9-]{1,20}$/, { message: 'Location code must be 1–20 characters: letters, digits or hyphens' })
  code: string;

  @IsIn(LOCATION_TYPES, { message: 'Invalid location type' })
  type: (typeof LOCATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid parent location ID' })
  parentId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid storage category ID' })
  storageCategoryId?: string | null;
}

export class UpdateStockLocationDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid parent location ID' })
  parentId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid storage category ID' })
  storageCategoryId?: string | null;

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
  @IsUUID('all', { message: 'Invalid product ID' })
  productId: string;

  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Planned quantity must be a number (max. 4 decimals)' })
  @Min(0, { message: 'Planned quantity cannot be negative' })
  @Max(99999999999)
  plannedQuantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Done quantity must be a number (max. 4 decimals)' })
  @Min(0, { message: 'Done quantity cannot be negative' })
  @Max(99999999999)
  doneQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Counted quantity must be a number (max. 4 decimals)' })
  @Min(0, { message: 'Counted quantity cannot be negative' })
  @Max(99999999999)
  countedQuantity?: number;

  @IsOptional()
  @IsUUID('all')
  lotId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  lotNumber?: string | null;

  @IsOptional()
  @IsDateString()
  expirationDate?: string | null;
}

export class CreateStockOperationDto {
  @IsIn(OPERATION_TYPES, { message: 'Invalid operation type' })
  type: (typeof OPERATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid operation type ID' })
  operationTypeId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid source location ID' })
  sourceLocationId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid destination location ID' })
  destinationLocationId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid partner ID' })
  partnerId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid scheduled date format' })
  scheduledDate?: string;

  @IsOptional()
  @IsIn(ADJUSTMENT_REASONS, { message: 'Invalid adjustment reason' })
  adjustmentReason?: (typeof ADJUSTMENT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'A stock operation needs at least 1 product line' })
  @ValidateNested({ each: true })
  @Type(() => StockOperationLineDto)
  @ArrayMaxSize(500)
  lines: StockOperationLineDto[];
}

export class UpdateStockOperationDto {
  @Type(() => Number)
  @IsInt({ message: 'The document version is required' })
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
  @IsDateString({}, { message: 'Invalid scheduled date format' })
  scheduledDate?: string;

  @IsOptional()
  @IsIn(ADJUSTMENT_REASONS, { message: 'Invalid adjustment reason' })
  adjustmentReason?: (typeof ADJUSTMENT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'A stock operation needs at least 1 product line' })
  @ValidateNested({ each: true })
  @Type(() => StockOperationLineDto)
  @ArrayMaxSize(500)
  lines?: StockOperationLineDto[];
}

export class OperationVersionDto {
  @Type(() => Number)
  @IsInt({ message: 'The document version is required' })
  version: number;
}

export class DoneQuantityDto {
  @IsUUID('all')
  lineId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Done quantity must be a number (max. 4 decimals)' })
  @Min(0, { message: 'Done quantity cannot be negative' })
  @Max(99999999999)
  doneQuantity: number;

  @IsOptional()
  @IsUUID('all')
  lotId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  lotNumber?: string | null;

  @IsOptional()
  @IsDateString()
  expirationDate?: string | null;
}

export class ValidateStockOperationDto extends OperationVersionDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DoneQuantityDto)
  @ArrayMaxSize(500)
  lines?: DoneQuantityDto[];

  @IsOptional()
  @IsBoolean()
  createBackorder?: boolean;

  /** Confirms delivering lots that are expired or past their removal date (Odoo expiry confirmation) */
  @IsOptional()
  @IsBoolean()
  confirmExpired?: boolean;
}

export class CancelStockOperationDto extends OperationVersionDto {
  @IsString()
  @MinLength(3, { message: 'The cancellation reason needs at least 3 characters' })
  @MaxLength(500)
  reason: string;
}

export class QueryOperationsDto {
  @IsOptional()
  @IsIn(QUERY_OPERATION_TYPES)
  type?: (typeof QUERY_OPERATION_TYPES)[number];

  @IsOptional()
  @IsUUID('all')
  operationTypeId?: string;

  @IsOptional()
  @IsIn(OPERATION_STATUSES)
  status?: (typeof OPERATION_STATUSES)[number];

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  late?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  backorders?: boolean;

  @IsOptional()
  @IsIn(SCHEDULE_BUCKETS)
  scheduleBucket?: (typeof SCHEDULE_BUCKETS)[number];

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

  /** The returns of one operation */
  @IsOptional()
  @IsUUID('all')
  returnOfId?: string;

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
  @IsDateString({}, { message: 'Invalid start date format' })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid end date format' })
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

export class QueryValuationDto {
  @IsOptional()
  @IsUUID('all')
  categoryId?: string;

  @IsOptional()
  @IsIn(['AVCO', 'FIFO', 'STANDARD'])
  costingMethod?: 'AVCO' | 'FIFO' | 'STANDARD';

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

export class QueryValuationLayersDto {
  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsUUID('all')
  operationId?: string;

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


// -------------------------------------------------------------
// LOTS & SERIALS (Phase 18.5a)
// -------------------------------------------------------------
export const LOT_EXPIRATION_STATUSES = ['GOOD', 'EXPIRING_SOON', 'EXPIRED', 'NO_EXPIRY'] as const;

export class QueryLotsDto {
  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(LOT_EXPIRATION_STATUSES)
  expirationStatus?: (typeof LOT_EXPIRATION_STATUSES)[number];

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CreateLotSerialDto {
  @IsUUID('all', { message: 'Product ID is required' })
  productId: string;

  @IsNotEmpty({ message: 'Lot / Serial number is required' })
  @IsString()
  @MaxLength(100)
  lotNumber: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid expiration date' })
  expirationDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid use date' })
  useDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid removal date' })
  removalDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid alert date' })
  alertDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateLotSerialDto {
  @IsOptional()
  @IsDateString({}, { message: 'Invalid expiration date' })
  expirationDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid use date' })
  useDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid removal date' })
  removalDate?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid alert date' })
  alertDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}


// -------------------------------------------------------------
// REORDERING RULES (Phase 18.5b)
// -------------------------------------------------------------
export class QueryReorderingRulesDto {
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
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CreateReorderingRuleDto {
  @IsUUID('all', { message: 'Product ID is required' })
  productId: string;

  @IsUUID('all', { message: 'Location ID is required' })
  locationId: string;

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string | null;

  @IsOptional()
  @IsUUID('all')
  vendorId?: string | null;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Min quantity must be a valid number' })
  @Min(0, { message: 'Min quantity cannot be negative' })
  minQuantity: number;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Max quantity must be a valid number' })
  @Min(0, { message: 'Max quantity cannot be negative' })
  maxQuantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Multiple quantity must be a valid number' })
  @Min(0.0001, { message: 'Multiple quantity must be greater than 0' })
  multipleQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Lead time must be an integer' })
  @Min(0)
  leadTimeDays?: number;
}

export class UpdateReorderingRuleDto {
  @IsOptional()
  @IsUUID('all')
  vendorId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Min quantity must be a valid number' })
  @Min(0)
  minQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Max quantity must be a valid number' })
  @Min(0)
  maxQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY, { message: 'Multiple quantity must be a valid number' })
  @Min(0.0001)
  multipleQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  leadTimeDays?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplenishmentItemDto {
  @IsUUID('all', { message: 'Rule ID is required' })
  ruleId: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001)
  quantity?: number;

  @IsOptional()
  @IsUUID('all')
  vendorId?: string | null;
}

export class RunReplenishmentDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one replenishment item to order' })
  @ValidateNested({ each: true })
  @Type(() => ReplenishmentItemDto)
  @ArrayMaxSize(500)
  items: ReplenishmentItemDto[];
}

// -------------------------------------------------------------
// SCRAP ORDERS (Phase 18.5c)
// -------------------------------------------------------------

const SCRAP_STATUSES = ['DRAFT', 'VALIDATED', 'CANCELLED'] as const;

export class QueryScrapOrdersDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(SCRAP_STATUSES)
  status?: 'DRAFT' | 'VALIDATED' | 'CANCELLED';

  @IsOptional()
  @IsUUID('all')
  productId?: string;

  @IsOptional()
  @IsUUID('all')
  locationId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class CreateScrapOrderDto {
  @IsUUID('all', { message: 'Product ID is required' })
  productId: string;

  @IsOptional()
  @IsUUID('all')
  lotId?: string | null;

  @IsOptional()
  @IsUUID('all')
  sourceLocationId?: string | null;

  @IsOptional()
  @IsUUID('all')
  scrapLocationId?: string | null;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Quantity must be a valid number (max. 4 decimals)' })
  @Min(0.0001, { message: 'Quantity must be greater than zero' })
  quantity: number;

  @IsOptional()
  @IsUUID('all')
  uomId?: string | null;

  @IsOptional()
  @IsString()
  reason?: string | null;

  @IsOptional()
  @IsString()
  origin?: string | null;

  @IsOptional()
  @IsBoolean()
  autoValidate?: boolean;
}

export class ValidateScrapOrderDto {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

export class CreateReturnLineDto {
  @IsUUID('all', { message: 'Line ID is required' })
  lineId: string;

  @Type(() => Number)
  @IsNumber(QTY, { message: 'Quantity must be a valid number (max. 4 decimals)' })
  @Min(0.0001, { message: 'Quantity must be greater than zero' })
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  lotNumber?: string | null;
}

export class CreateReturnOperationDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'At least one line to return is required' })
  @ValidateNested({ each: true })
  @Type(() => CreateReturnLineDto)
  @ArrayMaxSize(500)
  lines: CreateReturnLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

// -------------------------------------------------------------
// OPERATION TYPES CONFIGURATION (Odoo 19 stock.picking.type parity)
// -------------------------------------------------------------

const BACKORDER_POLICIES = ['ASK', 'ALWAYS', 'NEVER'] as const;
const RESERVATION_METHODS = ['AT_CONFIRM', 'MANUAL', 'BY_DATE'] as const;

export class QueryOperationTypesDto {
  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @IsIn(OPERATION_TYPES)
  type?: (typeof OPERATION_TYPES)[number];

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;

  @IsOptional()
  @IsString()
  search?: string;
}

export class CreateOperationTypeConfigDto {
  @IsOptional()
  @IsUUID('all')
  warehouseId?: string | null;

  @IsIn(OPERATION_TYPES, { message: 'Invalid operation type' })
  type: (typeof OPERATION_TYPES)[number];

  @IsNotEmpty({ message: 'Operation type name is required' })
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNotEmpty({ message: 'Sequence prefix is required' })
  @Matches(/^[A-Za-z0-9/-]{1,20}$/, { message: 'Sequence prefix must be 1–20 characters: letters, digits, slashes or hyphens' })
  sequencePrefix: string;

  @IsOptional()
  @IsUUID('all')
  defaultSourceLocationId?: string | null;

  @IsOptional()
  @IsUUID('all')
  defaultDestinationLocationId?: string | null;

  @IsOptional()
  @IsIn(BACKORDER_POLICIES)
  createBackorder?: (typeof BACKORDER_POLICIES)[number];

  @IsOptional()
  @IsIn(RESERVATION_METHODS)
  reservationMethod?: (typeof RESERVATION_METHODS)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  reservationDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  useCreateLots?: boolean;

  @IsOptional()
  @IsBoolean()
  useExistingLots?: boolean;

  @IsOptional()
  @IsBoolean()
  showOnDashboard?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sequence?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateOperationTypeConfigDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9/-]{1,20}$/, { message: 'Sequence prefix must be 1–20 characters: letters, digits, slashes or hyphens' })
  sequencePrefix?: string;

  @IsOptional()
  @IsUUID('all')
  defaultSourceLocationId?: string | null;

  @IsOptional()
  @IsUUID('all')
  defaultDestinationLocationId?: string | null;

  @IsOptional()
  @IsIn(BACKORDER_POLICIES)
  createBackorder?: (typeof BACKORDER_POLICIES)[number];

  @IsOptional()
  @IsIn(RESERVATION_METHODS)
  reservationMethod?: (typeof RESERVATION_METHODS)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  reservationDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  useCreateLots?: boolean;

  @IsOptional()
  @IsBoolean()
  useExistingLots?: boolean;

  @IsOptional()
  @IsBoolean()
  showOnDashboard?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sequence?: number;
}

export class QueryMovesAnalysisDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsUUID('all')
  warehouseId?: string;

  @IsOptional()
  @IsUUID('all')
  categoryId?: string;

  @IsOptional()
  @IsString()
  @IsIn(['month', 'category', 'warehouse', 'product'])
  groupBy?: 'month' | 'category' | 'warehouse' | 'product';
}

export class QueryFefoDto {
  @IsUUID('all')
  productId: string;

  @IsUUID('all')
  locationId: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  quantity: number;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeExpired?: boolean;
}
