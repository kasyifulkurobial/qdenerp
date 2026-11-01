import { IsString, IsNotEmpty, IsEnum, IsNumber, IsOptional, IsBoolean, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum LoyaltyProgramTypeDto {
  PROMOTION = 'PROMOTION',
  COUPON = 'COUPON',
  LOYALTY_CARD = 'LOYALTY_CARD',
  EWALLET = 'EWALLET',
}

export enum LoyaltyRewardTypeDto {
  PERCENT = 'PERCENT',
  FIXED = 'FIXED',
  POINTS = 'POINTS',
}

export class CreateLoyaltyProgramDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(LoyaltyProgramTypeDto)
  programType!: LoyaltyProgramTypeDto;

  @IsEnum(LoyaltyRewardTypeDto)
  rewardType!: LoyaltyRewardTypeDto;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  rewardValue!: number;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  minPurchase!: number;

  @IsString()
  @IsOptional()
  promoCode?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsString()
  @IsOptional()
  startDate?: string;

  @IsString()
  @IsOptional()
  endDate?: string;
}

export class QueryLoyaltyProgramDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsEnum(LoyaltyProgramTypeDto)
  @IsOptional()
  programType?: LoyaltyProgramTypeDto;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  isActive?: boolean;
}

