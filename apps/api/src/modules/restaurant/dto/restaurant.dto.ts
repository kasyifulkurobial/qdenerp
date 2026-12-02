import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { CheckoutPaymentDto } from '../../pos/dto/pos.dto';

const QTY = { maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false };
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));

export class AreaDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;
}

export class TableDto {
  @IsUUID('all', { message: 'Choose an area' })
  areaId: string;

  @IsString()
  @MinLength(1, { message: 'Enter the table name' })
  @MaxLength(30)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'The capacity must be at least 1' })
  @Max(100)
  capacity: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateOrderDto {
  @IsIn(['DINE_IN', 'TAKEAWAY'])
  type: 'DINE_IN' | 'TAKEAWAY';

  @IsUUID('all', { message: 'Choose a register' })
  registerId: string;

  @IsOptional()
  @IsUUID('all')
  tableId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  guestCount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  customerName?: string | null;
}

export class OrderLineInputDto {
  @IsOptional()
  @IsUUID('all')
  id?: string;

  @IsUUID('all', { message: 'Invalid menu item' })
  productId: string;

  @Type(() => Number)
  @IsNumber(QTY)
  @Min(0.0001, { message: 'The quantity must be greater than 0' })
  @Max(1000)
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string | null;
}

export class OrderLinesDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderLineInputDto)
  lines: OrderLineInputDto[];
}

export class SendToKitchenDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsUUID('all', { message: 'Invalid send key' })
  sendKey: string;
}

export class TicketStatusDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsIn(['PREPARING', 'READY', 'SERVED', 'CANCELLED'])
  status: 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';
}

export class PayOrderDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  /** Member, voucher and points; the server recomputes the reward at checkout */
  @IsOptional()
  @IsUUID('all')
  customerId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  couponCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  loyaltyPointsSpent?: number;

  @IsUUID('all', { message: 'Choose a session' })
  sessionId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => CheckoutPaymentDto)
  payments: CheckoutPaymentDto[];
}

export class CancelRestaurantOrderDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsString()
  @MinLength(3, { message: 'The reason needs at least 3 characters' })
  @MaxLength(500)
  reason: string;
}

export class QueryRestaurantOrdersDto {
  @IsOptional()
  @IsIn(['OPEN', 'PAID', 'CANCELLED'])
  status?: 'OPEN' | 'PAID' | 'CANCELLED';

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

export class TransferTableDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsUUID('all')
  tableId: string;
}

export class SplitLineDto {
  @IsUUID('all')
  lineId: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  quantity: number;
}

/** Split bill: LINES moves the chosen quantities to one new order; EQUAL cuts every line into `parts` equal orders. */
export class SplitOrderDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsIn(['LINES', 'EQUAL'])
  mode: 'LINES' | 'EQUAL';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SplitLineDto)
  @ArrayMaxSize(300)
  lines?: SplitLineDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(10)
  parts?: number;
}

export class MergeOrderDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  /** The open order whose items and kitchen tickets move into this one */
  @IsUUID('all')
  sourceId: string;
}
