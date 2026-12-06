/**
 * CRM Module Types & DTO Contracts
 * Shared between backend API core and frontend applications.
 */

export type CrmRecordType = 'LEAD' | 'OPPORTUNITY';
export type CrmRecordStatus = 'ACTIVE' | 'WON' | 'LOST' | 'ARCHIVED';
export type CrmPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type CrmActivityType = 'CALL' | 'EMAIL' | 'MEETING' | 'TODO';
export type CrmActivityStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export interface CrmStageDto {
  id: string;
  companyId: string;
  name: string;
  sequence: number;
  isActive: boolean;
  isDefault: boolean;
  isWonStage?: boolean;
  isFolded?: boolean;
  requirements?: string | null;
  opportunityCount?: number;
  totalExpectedRevenue?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmActivityDto {
  id: string;
  companyId: string;
  crmRecordId: string;
  crmRecordTitle?: string;
  crmRecordType?: CrmRecordType;
  type: CrmActivityType;
  title: string;
  description: string | null;
  assignedToId: string | null;
  assignedToName?: string | null;
  dueAt: string;
  completedAt: string | null;
  status: CrmActivityStatus;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue?: boolean;
}

export interface CrmRecordListItemDto {
  id: string;
  companyId: string;
  recordType: CrmRecordType;
  title: string;
  contactId: string | null;
  contactName: string | null;
  contactTitle?: string | null;
  email: string | null;
  phone: string | null;
  website?: string | null;
  street?: string | null;
  street2?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
  source: string | null;
  stageId: string | null;
  stageName?: string | null;
  ownerId: string | null;
  ownerName?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  expectedRevenue: string; // Serialized Decimal string e.g. "50000000.00"
  currencyCode: string;
  probability: number;
  expectedClosingDate: string | null;
  priority: CrmPriority;
  priorityStars?: number;
  status: CrmRecordStatus;
  lostReason: string | null;
  lostReasonId?: string | null;
  lostReasonName?: string | null;
  lostReasonDetail?: string | null;
  convertedAt: string | null;
  dateClosed?: string | null;
  dateStageChange?: string | null;
  utmCampaignId?: string | null;
  utmCampaignName?: string | null;
  utmMediumId?: string | null;
  utmMediumName?: string | null;
  utmSourceId?: string | null;
  utmSourceName?: string | null;
  tags?: Array<{ id: string; name: string; colorHex: string | null }>;
  version: number;
  autoAssigned?: boolean;
  assignedAt?: string | null;
  pendingActivitiesCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCrmRecordDto {
  recordType?: CrmRecordType;
  title: string;
  contactId?: string | null;
  contactName?: string | null;
  contactTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  street?: string | null;
  street2?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
  description?: string | null;
  source?: string | null;
  stageId?: string | null;
  ownerId?: string | null;
  teamId?: string | null;
  expectedRevenue?: number | string;
  currencyCode?: string;
  probability?: number;
  expectedClosingDate?: string | null;
  priority?: CrmPriority;
  priorityStars?: number;
  tagIds?: string[];
  utmCampaignId?: string | null;
  utmMediumId?: string | null;
  utmSourceId?: string | null;
}

export interface UpdateCrmRecordDto extends Partial<CreateCrmRecordDto> {
  status?: CrmRecordStatus;
  lostReason?: string | null;
  lostReasonId?: string | null;
  lostReasonDetail?: string | null;
}

export interface CrmRecordDetailDto extends CrmRecordListItemDto {
  description: string | null;
  createdById: string | null;
  updatedById: string | null;
  activities?: CrmActivityDto[];
  contact?: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    type: string;
  } | null;
  owner?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface PaginatedCrmRecordsResponse {
  data: CrmRecordListItemDto[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface PaginatedCrmActivitiesResponse {
  data: CrmActivityDto[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface PipelineStageColumnDto {
  stage: CrmStageDto;
  opportunities: CrmRecordListItemDto[];
  totalRevenue: string;
  opportunityCount: number;
  hasMore: boolean;
}

export interface PipelineBoardResponse {
  stages: PipelineStageColumnDto[];
  totalPipelineRevenue: string;
  totalActiveOpportunities: number;
}

export interface CrmDashboardMetricsDto {
  totalActiveLeads: number;
  totalActiveOpportunities: number;
  wonOpportunitiesCount: number;
  lostOpportunitiesCount: number;
  totalExpectedPipelineRevenue: string;
  weightedPipelineRevenue: string;
  overdueActivitiesCount: number;
  conversionRate: number; // e.g. 25.5 (%)
  opportunitiesByStage: Array<{
    stageId: string;
    stageName: string;
    count: number;
    totalRevenue: string;
  }>;
  recentOpportunities: CrmRecordListItemDto[];
  upcomingActivities: CrmActivityDto[];
}

export interface LeadConversionRequestDto {
  contactId?: string; // If linking to existing contact
  createNewContact?: boolean; // If creating new contact
  newContactName?: string;
  stageId?: string; // Target initial pipeline stage
  expectedRevenue?: number | string;
  probability?: number;
  expectedClosingDate?: string;
}

export interface AutoAssignLeadsResultDto {
  totalProcessed: number;
  totalAssigned: number;
  skippedCount: number;
  assignments: Array<{
    leadId: string;
    leadTitle: string;
    teamId: string;
    teamName: string;
    salespersonId: string;
    salespersonName: string;
  }>;
}

export interface CrmForecastTrajectoryPoint {
  period: string; // e.g. "2026-11"
  unweightedRevenue: number;
  weightedRevenue: number;
  dealCount: number;
}

export interface CrmForecastStageBreakdown {
  stageId: string;
  stageName: string;
  probability: number;
  count: number;
  totalRevenue: number;
  weightedRevenue: number;
}

export interface CrmForecastReportDto {
  kpis: {
    totalPipelineRevenue: number;
    weightedForecastRevenue: number;
    totalOpenOpportunities: number;
    avgWinProbability: number;
  };
  trajectory: CrmForecastTrajectoryPoint[];
  stageBreakdown: CrmForecastStageBreakdown[];
}

/** A contact used by CRM records (GET /crm/customers), with the counts of its leads and opportunities */
export interface CrmCustomerItemDto {
  id: string;
  name: string;
  type: 'PERSON' | 'COMPANY';
  email: string | null;
  phone: string | null;
  city: string | null;
  leadsCount: number;
  opportunitiesCount: number;
  wonCount: number;
  /** Sum of the expected revenue of its ACTIVE opportunities */
  openExpectedRevenue: number;
  lastRecordAt: string | null;
  isActive: boolean;
}

export type CrmCustomerSortBy = 'name' | 'opportunitiesCount' | 'expectedRevenue';

export interface PaginatedCrmCustomersResponse {
  data: CrmCustomerItemDto[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

// -------------------------------------------------------------
// Reporting analysis (GET /crm/reports/analysis, /crm/reports/activities-analysis)
// -------------------------------------------------------------

export type CrmAnalysisDataset = 'pipeline' | 'leads' | 'forecast';
export type CrmAnalysisGroupBy =
  | 'stage' | 'salesperson' | 'team' | 'source' | 'campaign' | 'tag'
  | 'lostReason' | 'month' | 'quarter' | 'year' | 'status' | 'priority';

export interface CrmAnalysisGroupDto {
  rowKey: string;
  rowLabel: string;
  colKey: string | null;
  colLabel: string | null;
  count: number;
  expectedRevenue: number;
  /** expectedRevenue x probability / 100, summed per record */
  weightedRevenue: number;
  wonCount: number;
  lostCount: number;
}

export interface CrmAnalysisReportDto {
  dataset: CrmAnalysisDataset;
  rowBy: CrmAnalysisGroupBy;
  colBy: CrmAnalysisGroupBy | null;
  groups: CrmAnalysisGroupDto[];
}

export type CrmActivitiesAnalysisGroupBy = 'type' | 'user' | 'state' | 'month';

export interface CrmActivitiesAnalysisGroupDto {
  rowKey: string;
  rowLabel: string;
  colKey: string | null;
  colLabel: string | null;
  count: number;
  doneCount: number;
  overdueCount: number;
}

export interface CrmActivitiesAnalysisReportDto {
  rowBy: CrmActivitiesAnalysisGroupBy;
  colBy: CrmActivitiesAnalysisGroupBy | null;
  groups: CrmActivitiesAnalysisGroupDto[];
}

// -------------------------------------------------------------
// Configuration: recurring plans, activity plans, settings
// -------------------------------------------------------------

export interface CrmRecurringPlanDto {
  id: string;
  companyId: string;
  name: string;
  numberOfMonths: number;
  sequence: number;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCrmRecurringPlanDto {
  name: string;
  numberOfMonths: number;
  sequence?: number;
  isActive?: boolean;
}

export type UpdateCrmRecurringPlanDto = Partial<CreateCrmRecurringPlanDto>;

export type CrmPlanResponsibleType = 'SALESPERSON' | 'OTHER';
export type CrmPlanDelayUnit = 'DAYS' | 'WEEKS' | 'MONTHS';
export type CrmPlanDelayFrom = 'PLAN_DATE' | 'PREVIOUS_ACTIVITY';

export interface CrmActivityPlanTemplateDto {
  id: string;
  sequence: number;
  activityTypeId: string;
  activityTypeName: string;
  summary: string | null;
  note: string | null;
  responsibleType: CrmPlanResponsibleType;
  responsibleUserId: string | null;
  responsibleUserName: string | null;
  delayCount: number;
  delayUnit: CrmPlanDelayUnit;
  delayFrom: CrmPlanDelayFrom;
}

export interface CrmActivityPlanDto {
  id: string;
  companyId: string;
  name: string;
  isActive: boolean;
  version: number;
  templates: CrmActivityPlanTemplateDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CrmActivityPlanTemplateInput {
  sequence?: number;
  activityTypeId: string;
  summary?: string | null;
  note?: string | null;
  responsibleType?: CrmPlanResponsibleType;
  responsibleUserId?: string | null;
  delayCount?: number;
  delayUnit?: CrmPlanDelayUnit;
  delayFrom?: CrmPlanDelayFrom;
}

export interface CreateCrmActivityPlanDto {
  name: string;
  isActive?: boolean;
  templates?: CrmActivityPlanTemplateInput[];
}

/** templates, when sent, replace the whole list */
export type UpdateCrmActivityPlanDto = Partial<CreateCrmActivityPlanDto>;

export interface LaunchCrmActivityPlanDto {
  planId: string;
  /** Plan date (ISO); defaults to today */
  date?: string;
}

export interface CrmSettingsDto {
  /** The scheduled lead assignment (every schedulerIntervalMinutes) processes this company */
  scheduledAssignmentEnabled: boolean;
  /** Days over which assigned leads count against a salesperson's monthly limit */
  assignmentWindowDays: number;
  /** Read only: server-wide interval of the scheduler (CRM_ASSIGNMENT_INTERVAL_MINUTES, 0 = off) */
  schedulerIntervalMinutes: number;
  version: number;
  updatedAt: string | null;
}

export interface UpdateCrmSettingsDto {
  scheduledAssignmentEnabled?: boolean;
  assignmentWindowDays?: number;
}
