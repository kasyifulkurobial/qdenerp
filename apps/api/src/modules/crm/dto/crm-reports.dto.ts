import { IsEnum, IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { CrmRecordStatus } from '@prisma/client';

export const CRM_ANALYSIS_DATASETS = ['pipeline', 'leads', 'forecast'] as const;
export const CRM_ANALYSIS_GROUP_BY = [
  'stage', 'salesperson', 'team', 'source', 'campaign', 'tag',
  'lostReason', 'month', 'quarter', 'year', 'status', 'priority',
] as const;
export const CRM_ACTIVITY_ANALYSIS_GROUP_BY = ['type', 'user', 'state', 'month'] as const;

const ISO_DATE = { strict: true, strictSeparator: true } as const;

export class CrmAnalysisQueryDto {
  @IsIn(CRM_ANALYSIS_DATASETS, { message: `dataset must be one of: ${CRM_ANALYSIS_DATASETS.join(', ')}` })
  dataset: (typeof CRM_ANALYSIS_DATASETS)[number];

  @IsIn(CRM_ANALYSIS_GROUP_BY, { message: `rowBy must be one of: ${CRM_ANALYSIS_GROUP_BY.join(', ')}` })
  rowBy: (typeof CRM_ANALYSIS_GROUP_BY)[number];

  @IsOptional()
  @IsIn(CRM_ANALYSIS_GROUP_BY, { message: `colBy must be one of: ${CRM_ANALYSIS_GROUP_BY.join(', ')}` })
  colBy?: (typeof CRM_ANALYSIS_GROUP_BY)[number];

  @IsOptional()
  @IsISO8601(ISO_DATE, { message: 'dateFrom must be an ISO 8601 date (YYYY-MM-DD)' })
  dateFrom?: string;

  @IsOptional()
  @IsISO8601(ISO_DATE, { message: 'dateTo must be an ISO 8601 date (YYYY-MM-DD)' })
  dateTo?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'stageId must be a UUID' })
  stageId?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'teamId must be a UUID' })
  teamId?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'ownerId must be a UUID' })
  ownerId?: string;

  @IsOptional()
  @IsEnum(CrmRecordStatus, { message: 'status must be ACTIVE, WON, LOST or ARCHIVED' })
  status?: CrmRecordStatus;
}

export class CrmActivitiesAnalysisQueryDto {
  @IsIn(CRM_ACTIVITY_ANALYSIS_GROUP_BY, { message: `rowBy must be one of: ${CRM_ACTIVITY_ANALYSIS_GROUP_BY.join(', ')}` })
  rowBy: (typeof CRM_ACTIVITY_ANALYSIS_GROUP_BY)[number];

  @IsOptional()
  @IsIn(CRM_ACTIVITY_ANALYSIS_GROUP_BY, { message: `colBy must be one of: ${CRM_ACTIVITY_ANALYSIS_GROUP_BY.join(', ')}` })
  colBy?: (typeof CRM_ACTIVITY_ANALYSIS_GROUP_BY)[number];

  @IsOptional()
  @IsISO8601(ISO_DATE, { message: 'dateFrom must be an ISO 8601 date (YYYY-MM-DD)' })
  dateFrom?: string;

  @IsOptional()
  @IsISO8601(ISO_DATE, { message: 'dateTo must be an ISO 8601 date (YYYY-MM-DD)' })
  dateTo?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'userId must be a UUID' })
  userId?: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'typeId must be a UUID' })
  typeId?: string;
}
