import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  IsEnum,
  IsNumber,
  Min,
  Max,
  IsBoolean,
  IsDateString,
  IsInt,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CRM_SORT } from '../crm-sort';
import {
  CrmRecordType,
  CrmRecordStatus,
  CrmPriority,
  CrmActivityType,
  CrmActivityStatus,
} from '@prisma/client';

export class CreateLeadDto {
  @IsString()
  @IsNotEmpty({ message: 'Lead title is required' })
  title: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Invalid email format' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Expected revenue must be a number' })
  @Min(0, { message: 'Expected revenue cannot be negative' })
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt({ message: 'Probability must be a whole number' })
  @Min(0, { message: 'Probability must be at least 0%' })
  @Max(100, { message: 'Probability must be at most 100%' })
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsEnum(CrmPriority, { message: 'Invalid priority' })
  @IsOptional()
  priority?: CrmPriority;

  @IsInt({ message: 'Priority stars must be between 0 and 3' })
  @Min(0)
  @Max(3)
  @IsOptional()
  @Type(() => Number)
  priorityStars?: number;

  @IsString()
  @IsOptional()
  contactTitle?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsString()
  @IsOptional()
  street2?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  province?: string;

  @IsString()
  @IsOptional()
  postalCode?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString({ each: true })
  @IsOptional()
  tagIds?: string[];

  @IsString()
  @IsOptional()
  utmCampaignId?: string;

  @IsString()
  @IsOptional()
  utmMediumId?: string;

  @IsString()
  @IsOptional()
  utmSourceId?: string;
}

export class UpdateLeadDto {
  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Invalid email format' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Expected revenue must be a number' })
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsInt()
  @Min(0)
  @Max(3)
  @IsOptional()
  @Type(() => Number)
  priorityStars?: number;

  @IsString()
  @IsOptional()
  contactTitle?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsString()
  @IsOptional()
  street2?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  province?: string;

  @IsString()
  @IsOptional()
  postalCode?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString({ each: true })
  @IsOptional()
  tagIds?: string[];

  @IsString()
  @IsOptional()
  utmCampaignId?: string;

  @IsString()
  @IsOptional()
  utmMediumId?: string;

  @IsString()
  @IsOptional()
  utmSourceId?: string;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  version?: number;
}

export class ConvertLeadDto {
  @IsString()
  @IsOptional()
  contactId?: string;

  @IsBoolean()
  @IsOptional()
  createNewContact?: boolean;

  @IsString()
  @IsOptional()
  newContactName?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;
}

export class CreateOpportunityDto {
  @IsString()
  @IsNotEmpty({ message: 'Opportunity title is required' })
  title: string;

  @IsString()
  @IsOptional()
  contactId?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Invalid email format' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Expected revenue must be a number' })
  @Min(0, { message: 'Expected revenue cannot be negative' })
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt({ message: 'Probability must be a whole number' })
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsInt({ message: 'Priority stars must be between 0 and 3' })
  @Min(0)
  @Max(3)
  @IsOptional()
  @Type(() => Number)
  priorityStars?: number;

  @IsString()
  @IsOptional()
  contactTitle?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsString()
  @IsOptional()
  street2?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  province?: string;

  @IsString()
  @IsOptional()
  postalCode?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString({ each: true })
  @IsOptional()
  tagIds?: string[];

  @IsString()
  @IsOptional()
  utmCampaignId?: string;

  @IsString()
  @IsOptional()
  utmMediumId?: string;

  @IsString()
  @IsOptional()
  utmSourceId?: string;
}

export class UpdateOpportunityDto {
  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  contactId?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Invalid email format' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsInt()
  @Min(0)
  @Max(3)
  @IsOptional()
  @Type(() => Number)
  priorityStars?: number;

  @IsString()
  @IsOptional()
  contactTitle?: string;

  @IsString()
  @IsOptional()
  website?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsString()
  @IsOptional()
  street2?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  province?: string;

  @IsString()
  @IsOptional()
  postalCode?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString({ each: true })
  @IsOptional()
  tagIds?: string[];

  @IsString()
  @IsOptional()
  utmCampaignId?: string;

  @IsString()
  @IsOptional()
  utmMediumId?: string;

  @IsString()
  @IsOptional()
  utmSourceId?: string;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsString()
  @IsOptional()
  lostReason?: string;

  @IsString()
  @IsOptional()
  lostReasonId?: string;

  @IsString()
  @IsOptional()
  lostReasonDetail?: string;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  version?: number;
}

export class ChangeOpportunityStageDto {
  @IsString()
  @IsNotEmpty({ message: 'Stage ID (stageId) is required' })
  stageId: string;
}

export class OpportunityLostDto {
  @IsString()
  @IsOptional()
  lostReason?: string;

  @IsString()
  @IsOptional()
  lostReasonId?: string;

  @IsString()
  @IsOptional()
  lostReasonDetail?: string;
}

export class QueryCrmRecordDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsInt()
  @Min(0)
  @Max(3)
  @IsOptional()
  @Type(() => Number)
  priorityStars?: number;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsString()
  @IsOptional()
  teamId?: string;

  @IsString()
  @IsOptional()
  tagId?: string;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  myOnly?: boolean;

  @IsString()
  @IsOptional()
  source?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;

  @IsIn(Object.keys(CRM_SORT), { message: 'Cannot sort by this column' })
  @IsOptional()
  sortBy?: string = 'createdAt';

  @IsIn(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc' = 'desc';
}

export class CreateActivityDto {
  @IsString()
  @IsNotEmpty({ message: 'Related CRM record ID is required' })
  crmRecordId: string;

  @IsEnum(CrmActivityType, { message: 'Invalid activity type (CALL | EMAIL | MEETING | TODO)' })
  @IsNotEmpty()
  type: CrmActivityType;

  @IsString()
  @IsNotEmpty({ message: 'Activity title is required' })
  title: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsDateString({}, { message: 'Invalid due date (dueAt) format' })
  @IsNotEmpty({ message: 'Activity due date (dueAt) is required' })
  dueAt: string;
}

export class UpdateActivityDto {
  @IsEnum(CrmActivityType)
  @IsOptional()
  type?: CrmActivityType;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsDateString()
  @IsOptional()
  dueAt?: string;

  @IsEnum(CrmActivityStatus)
  @IsOptional()
  status?: CrmActivityStatus;

  @IsDateString()
  @IsOptional()
  completedAt?: string;
}

export class QueryActivityDto {
  @IsString()
  @IsOptional()
  crmRecordId?: string;

  @IsEnum(CrmActivityType)
  @IsOptional()
  type?: CrmActivityType;

  @IsEnum(CrmActivityStatus)
  @IsOptional()
  status?: CrmActivityStatus;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  isOverdue?: boolean;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;
}

export class CreateStageDto {
  @IsString()
  @IsNotEmpty({ message: 'Stage name is required' })
  name: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  sequence?: number = 10;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean = false;

  @IsBoolean()
  @IsOptional()
  isWonStage?: boolean = false;

  @IsBoolean()
  @IsOptional()
  isFolded?: boolean = false;

  @IsString()
  @IsOptional()
  requirements?: string;
}

export class UpdateStageDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  isWonStage?: boolean;

  @IsBoolean()
  @IsOptional()
  isFolded?: boolean;

  @IsString()
  @IsOptional()
  requirements?: string;
}

export class CheckDuplicatesDto {
  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  excludeRecordId?: string;
}


export class QueryCrmCustomersDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsIn(['name', 'opportunitiesCount', 'expectedRevenue'], { message: 'Cannot sort by this column' })
  sortBy?: 'name' | 'opportunitiesCount' | 'expectedRevenue' = 'name';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'asc';
}
