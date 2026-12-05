import { Transform, Type } from 'class-transformer';
import { ToNumber } from '../../../common/to-number';
import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export class CreateAnalyticPlanDto {
  @IsString()
  @IsNotEmpty({ message: 'A plan name is required' })
  @MaxLength(100)
  name: string;
}

export class UpdateAnalyticPlanDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'A plan name is required' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateAnalyticAccountDto {
  @IsUUID('all', { message: 'Select a plan' })
  planId: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  code?: string | null;

  @IsString()
  @IsNotEmpty({ message: 'An account name is required' })
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid partner' })
  partnerId?: string | null;
}

export class UpdateAnalyticAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  code?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'An account name is required' })
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid partner' })
  partnerId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryAnalyticAccountsDto {
  @IsOptional()
  @IsUUID('all')
  planId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  includeArchived?: boolean;
}

export class QueryAnalyticReportDto {
  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;

  @IsOptional()
  @IsUUID('all')
  planId?: string;
}

export class QueryFollowUpLetterDto {
  @IsOptional()
  @IsUUID('all', { message: 'levelId must be a valid ID' })
  levelId?: string;
}

export class QueryFollowUpLogDto {
  @IsOptional()
  @IsUUID('all', { message: 'partnerId must be a valid ID' })
  partnerId?: string;
}

export class QueryFollowUpsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class UpdateDunningLevelDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(0)
  @Max(3650)
  delayDays?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  body?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SendFollowUpDto {
  @IsOptional()
  @IsUUID('all', { message: 'Invalid level' })
  levelId?: string;

  @IsOptional()
  @IsBoolean()
  recordOnly?: boolean;

  /** Send a level again although it was already sent to this customer in the last 7 days */
  @IsOptional()
  @IsBoolean()
  sendAgain?: boolean;
}

export class QueryCashFlowDto {
  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;

  /** Comma separated journal ids; empty = all bank and cash journals */
  @IsOptional()
  @IsString()
  journalIds?: string;
}
