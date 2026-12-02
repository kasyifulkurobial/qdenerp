import { IsString, IsNotEmpty, IsEnum, IsInt, IsNumber, IsOptional, IsBoolean, Max, Min, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';

export enum BillingPeriodUnitDto {
  WEEK = 'WEEK',
  MONTH = 'MONTH',
  YEAR = 'YEAR',
}

export enum SubscriptionStateDto {
  DRAFT = 'DRAFT',
  IN_PROGRESS = 'IN_PROGRESS',
  PAUSED = 'PAUSED',
  CLOSED = 'CLOSED',
  RENEWED = 'RENEWED',
}

export class CreateSubscriptionPlanDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsNumber()
  @Min(1)
  @Type(() => Number)
  @IsOptional()
  billingPeriodValue?: number;

  @IsEnum(BillingPeriodUnitDto)
  @IsOptional()
  billingPeriodUnit?: BillingPeriodUnitDto;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  @IsOptional()
  autoCloseLimit?: number;

  @IsNumber()
  @Type(() => Number)
  @IsOptional()
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdateSubscriptionPlanDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsNumber()
  @Min(1)
  @Type(() => Number)
  @IsOptional()
  billingPeriodValue?: number;

  @IsEnum(BillingPeriodUnitDto)
  @IsOptional()
  billingPeriodUnit?: BillingPeriodUnitDto;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  @IsOptional()
  autoCloseLimit?: number;

  @IsNumber()
  @Type(() => Number)
  @IsOptional()
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class CreateSubscriptionCloseReasonDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsNumber()
  @Type(() => Number)
  @IsOptional()
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdateSubscriptionCloseReasonDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsNumber()
  @Type(() => Number)
  @IsOptional()
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class QuerySubscriptionsDto {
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

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(SubscriptionStateDto)
  status?: SubscriptionStateDto;

  @IsOptional()
  @IsEnum(SubscriptionStateDto)
  subscriptionState?: SubscriptionStateDto;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;
}

export class CloseSubscriptionDto {
  @IsUUID()
  @IsNotEmpty()
  closeReasonId!: string;

  @IsString()
  @IsOptional()
  closeReasonDetail?: string;
}

export class UpdateSubscriptionSettingsDto {
  @IsUUID()
  @IsOptional()
  planId?: string;

  @IsString()
  @IsOptional()
  nextInvoiceDate?: string;

  @IsString()
  @IsOptional()
  subscriptionEndDate?: string;
}
