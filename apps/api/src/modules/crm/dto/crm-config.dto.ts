import {
  ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID,
  Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { CrmPlanDelayFrom, CrmPlanDelayUnit, CrmPlanResponsibleType } from '@prisma/client';

const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class QueryCrmPlansDto {
  @IsOptional() @IsString() @MaxLength(120)
  search?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  isActive?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page?: number = 1;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number = 20;
}

export class CreateRecurringPlanDto {
  @IsString() @IsNotEmpty({ message: 'Name is required' }) @MaxLength(120)
  name: string;

  @Type(() => Number) @IsInt({ message: 'Number of months must be a whole number' }) @Min(1, { message: 'Number of months must be at least 1' }) @Max(600)
  numberOfMonths: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  sequence?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class UpdateRecurringPlanDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120)
  name?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(600)
  numberOfMonths?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  sequence?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class ActivityPlanTemplateDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  sequence?: number;

  @IsUUID(undefined, { message: 'activityTypeId must be a UUID' })
  activityTypeId: string;

  @IsOptional() @IsString() @MaxLength(255)
  summary?: string | null;

  @IsOptional() @IsString() @MaxLength(5000)
  note?: string | null;

  @IsOptional() @IsEnum(CrmPlanResponsibleType, { message: 'responsibleType must be SALESPERSON or OTHER' })
  responsibleType?: CrmPlanResponsibleType;

  @IsOptional() @IsUUID(undefined, { message: 'responsibleUserId must be a UUID' })
  responsibleUserId?: string | null;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650)
  delayCount?: number;

  @IsOptional() @IsEnum(CrmPlanDelayUnit, { message: 'delayUnit must be DAYS, WEEKS or MONTHS' })
  delayUnit?: CrmPlanDelayUnit;

  @IsOptional() @IsEnum(CrmPlanDelayFrom, { message: 'delayFrom must be PLAN_DATE or PREVIOUS_ACTIVITY' })
  delayFrom?: CrmPlanDelayFrom;
}

export class CreateActivityPlanDto {
  @IsString() @IsNotEmpty({ message: 'Name is required' }) @MaxLength(120)
  name: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ActivityPlanTemplateDto)
  templates?: ActivityPlanTemplateDto[];
}

export class UpdateActivityPlanDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ActivityPlanTemplateDto)
  templates?: ActivityPlanTemplateDto[];
}

export class LaunchActivityPlanDto {
  @IsUUID(undefined, { message: 'planId must be a UUID' })
  planId: string;

  @IsOptional() @IsISO8601({ strict: true, strictSeparator: true }, { message: 'date must be an ISO 8601 date (YYYY-MM-DD)' })
  date?: string;
}

export class UpdateCrmSettingsBodyDto {
  @IsOptional() @IsBoolean()
  scheduledAssignmentEnabled?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365)
  assignmentWindowDays?: number;
}
