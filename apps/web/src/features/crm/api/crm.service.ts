import { apiClient } from '@/lib/api-client';
import type {
  CrmRecordListItemDto,
  CrmRecordDetailDto,
  PaginatedCrmRecordsResponse,
  PaginatedCrmActivitiesResponse,
  CrmActivityDto,
  CrmStageDto,
  PipelineBoardResponse,
  CrmDashboardMetricsDto,
  LeadConversionRequestDto,
  CrmSettingsDto,
  UpdateCrmSettingsDto,
} from '@nusa-erp/core-manifest';

export interface CrmQueryParams {
  search?: string;
  status?: string;
  priority?: string;
  priorityStars?: number;
  stageId?: string;
  ownerId?: string;
  teamId?: string;
  tagId?: string;
  myOnly?: boolean;
  source?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ActivityQueryParams {
  crmRecordId?: string;
  type?: string;
  status?: string;
  assignedToId?: string;
  isOverdue?: boolean;
  page?: number;
  limit?: number;
}

export interface CrmCustomerItem {
  id: string;
  name: string;
  type: 'PERSON' | 'COMPANY';
  email: string | null;
  phone: string | null;
  city: string | null;
  leadsCount: number;
  opportunitiesCount: number;
  wonCount: number;
  openExpectedRevenue: number;
  lastRecordAt: string | null;
  isActive: boolean;
}

export interface CrmCustomersResponse {
  data: CrmCustomerItem[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface CrmCustomerQueryParams {
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: 'name' | 'opportunitiesCount' | 'expectedRevenue';
  sortOrder?: 'asc' | 'desc';
}

export interface CrmRecurringPlan {
  id: string;
  name: string;
  numberOfMonths: number;
  sequence: number;
  isActive: boolean;
}

export interface CrmRecurringPlanInput {
  name: string;
  numberOfMonths: number;
  sequence: number;
  isActive: boolean;
}

export interface CrmListResponse<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export type ActivityPlanResponsibleType = 'SALESPERSON' | 'OTHER';
export type ActivityPlanDelayUnit = 'DAYS' | 'WEEKS' | 'MONTHS';
export type ActivityPlanDelayFrom = 'PLAN_DATE' | 'PREVIOUS_ACTIVITY';

export interface CrmActivityPlanTemplate {
  id?: string;
  sequence: number;
  activityTypeId: string;
  activityTypeName?: string;
  summary: string | null;
  note: string | null;
  responsibleType: ActivityPlanResponsibleType;
  responsibleUserId?: string | null;
  delayCount: number;
  delayUnit: ActivityPlanDelayUnit;
  delayFrom: ActivityPlanDelayFrom;
}

export interface CrmActivityPlan {
  id: string;
  name: string;
  isActive: boolean;
  templates: CrmActivityPlanTemplate[];
}

export interface CrmActivityPlanInput {
  name: string;
  isActive: boolean;
  templates: CrmActivityPlanTemplate[];
}

// ---------------------------------------------------------------
// REPORT ANALYSIS (GET /crm/reports/analysis, /crm/reports/activities-analysis)
// ---------------------------------------------------------------
export type CrmAnalysisDataset = 'pipeline' | 'leads' | 'forecast';
export type CrmAnalysisDimension =
  | 'stage' | 'salesperson' | 'team' | 'source' | 'campaign' | 'tag' | 'lostReason'
  | 'month' | 'quarter' | 'year' | 'status' | 'priority';
export type CrmActivitiesDimension = 'type' | 'user' | 'state' | 'month';

export interface CrmAnalysisParams {
  dataset: CrmAnalysisDataset;
  rowBy?: CrmAnalysisDimension;
  colBy?: CrmAnalysisDimension;
  dateFrom?: string;
  dateTo?: string;
  stageId?: string;
  teamId?: string;
  ownerId?: string;
  status?: string;
}

export interface CrmAnalysisGroup {
  rowKey: string;
  rowLabel: string;
  colKey: string | null;
  colLabel: string | null;
  count: number;
  expectedRevenue: number;
  weightedRevenue: number;
  wonCount: number;
  lostCount: number;
}

export interface CrmAnalysisResponse {
  dataset: CrmAnalysisDataset;
  rowBy: CrmAnalysisDimension;
  colBy: CrmAnalysisDimension | null;
  groups: CrmAnalysisGroup[];
}

export interface CrmActivitiesAnalysisParams {
  rowBy?: CrmActivitiesDimension;
  colBy?: CrmActivitiesDimension;
  dateFrom?: string;
  dateTo?: string;
  userId?: string;
  typeId?: string;
}

export interface CrmActivitiesAnalysisGroup {
  rowKey: string;
  rowLabel: string;
  colKey: string | null;
  colLabel: string | null;
  count: number;
  doneCount: number;
  overdueCount: number;
}

export interface CrmActivitiesAnalysisResponse {
  rowBy: CrmActivitiesDimension;
  colBy: CrmActivitiesDimension | null;
  groups: CrmActivitiesAnalysisGroup[];
}

function toQuery(params: object): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.append(key, String(value));
  }
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

export const crmApiService = {
  /** Contacts used by CRM (have leads or opportunities), with their pipeline totals. */
  async getCrmCustomers(params?: CrmCustomerQueryParams): Promise<CrmCustomersResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<CrmCustomersResponse>(`/crm/customers${qs ? `?${qs}` : ''}`);
  },

  // -------------------------------------------------------------
  // LEADS
  // -------------------------------------------------------------
  async getLeads(params?: CrmQueryParams): Promise<PaginatedCrmRecordsResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.priority) query.append('priority', params.priority);
      if (params.priorityStars !== undefined) query.append('priorityStars', String(params.priorityStars));
      if (params.ownerId) query.append('ownerId', params.ownerId);
      if (params.teamId) query.append('teamId', params.teamId);
      if (params.tagId) query.append('tagId', params.tagId);
      if (params.myOnly !== undefined) query.append('myOnly', String(params.myOnly));
      if (params.source) query.append('source', params.source);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedCrmRecordsResponse>(`/crm/leads${qs ? `?${qs}` : ''}`);
  },

  async getLeadById(id: string): Promise<CrmRecordDetailDto> {
    return apiClient.get<CrmRecordDetailDto>(`/crm/leads/${id}`);
  },

  async createLead(payload: any): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>('/crm/leads', payload);
  },

  async updateLead(id: string, payload: any): Promise<CrmRecordDetailDto> {
    return apiClient.patch<CrmRecordDetailDto>(`/crm/leads/${id}`, payload);
  },

  async convertLead(id: string, payload: LeadConversionRequestDto): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>(`/crm/leads/${id}/convert`, payload);
  },

  async archiveLead(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.post(`/crm/leads/${id}/archive`);
  },

  // -------------------------------------------------------------
  // OPPORTUNITIES
  // -------------------------------------------------------------
  async getOpportunities(params?: CrmQueryParams): Promise<PaginatedCrmRecordsResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.status) query.append('status', params.status);
      if (params.priority) query.append('priority', params.priority);
      if (params.priorityStars !== undefined) query.append('priorityStars', String(params.priorityStars));
      if (params.stageId) query.append('stageId', params.stageId);
      if (params.ownerId) query.append('ownerId', params.ownerId);
      if (params.teamId) query.append('teamId', params.teamId);
      if (params.tagId) query.append('tagId', params.tagId);
      if (params.myOnly !== undefined) query.append('myOnly', String(params.myOnly));
      if (params.source) query.append('source', params.source);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedCrmRecordsResponse>(`/crm/opportunities${qs ? `?${qs}` : ''}`);
  },

  async getOpportunityById(id: string): Promise<CrmRecordDetailDto> {
    return apiClient.get<CrmRecordDetailDto>(`/crm/opportunities/${id}`);
  },

  async createOpportunity(payload: any): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>('/crm/opportunities', payload);
  },

  async updateOpportunity(id: string, payload: any): Promise<CrmRecordDetailDto> {
    return apiClient.patch<CrmRecordDetailDto>(`/crm/opportunities/${id}`, payload);
  },

  async changeOpportunityStage(id: string, stageId: string): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>(`/crm/opportunities/${id}/change-stage`, { stageId });
  },

  async markOpportunityWon(id: string): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>(`/crm/opportunities/${id}/won`);
  },

  async markOpportunityLost(
    id: string,
    payload: string | { lostReason?: string; lostReasonId?: string; lostReasonDetail?: string },
    kind: 'opportunities' | 'leads' = 'opportunities',
  ): Promise<CrmRecordDetailDto> {
    const body = typeof payload === 'string' ? { lostReason: payload } : payload;
    return apiClient.post<CrmRecordDetailDto>(`/crm/${kind}/${id}/lost`, body);
  },

  async reopenOpportunity(id: string, kind: 'opportunities' | 'leads' = 'opportunities'): Promise<CrmRecordDetailDto> {
    return apiClient.post<CrmRecordDetailDto>(`/crm/${kind}/${id}/reopen`);
  },

  async archiveOpportunity(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.post(`/crm/opportunities/${id}/archive`);
  },

  // -------------------------------------------------------------
  // PIPELINE (KANBAN)
  // -------------------------------------------------------------
  async getPipeline(params?: { teamId?: string; myOnly?: boolean }): Promise<PipelineBoardResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.teamId) query.append('teamId', params.teamId);
      if (params.myOnly !== undefined) query.append('myOnly', String(params.myOnly));
    }
    const qs = query.toString();
    return apiClient.get<PipelineBoardResponse>(`/crm/pipeline${qs ? `?${qs}` : ''}`);
  },

  // -------------------------------------------------------------
  // DUPLICATES
  // -------------------------------------------------------------
  async checkDuplicates(params: {
    email?: string;
    phone?: string;
    name?: string;
    excludeRecordId?: string;
  }): Promise<any[]> {
    const query = new URLSearchParams();
    if (params.email) query.append('email', params.email);
    if (params.phone) query.append('phone', params.phone);
    if (params.name) query.append('name', params.name);
    if (params.excludeRecordId) query.append('excludeRecordId', params.excludeRecordId);
    const qs = query.toString();
    return apiClient.get<any[]>(`/crm/check-duplicate${qs ? `?${qs}` : ''}`);
  },

  // -------------------------------------------------------------
  // ACTIVITIES
  // -------------------------------------------------------------
  async getActivities(params?: ActivityQueryParams): Promise<PaginatedCrmActivitiesResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.crmRecordId) query.append('crmRecordId', params.crmRecordId);
      if (params.type) query.append('type', params.type);
      if (params.status) query.append('status', params.status);
      if (params.assignedToId) query.append('assignedToId', params.assignedToId);
      if (params.isOverdue !== undefined) query.append('isOverdue', String(params.isOverdue));
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
    }
    const qs = query.toString();
    return apiClient.get<PaginatedCrmActivitiesResponse>(`/crm/activities${qs ? `?${qs}` : ''}`);
  },

  async getActivityById(id: string): Promise<CrmActivityDto> {
    return apiClient.get<CrmActivityDto>(`/crm/activities/${id}`);
  },

  async createActivity(payload: any): Promise<CrmActivityDto> {
    return apiClient.post<CrmActivityDto>('/crm/activities', payload);
  },

  async updateActivity(id: string, payload: any): Promise<CrmActivityDto> {
    return apiClient.patch<CrmActivityDto>(`/crm/activities/${id}`, payload);
  },

  // -------------------------------------------------------------
  // STAGES
  // -------------------------------------------------------------
  async getStages(): Promise<CrmStageDto[]> {
    return apiClient.get<CrmStageDto[]>('/crm/stages');
  },

  async createStage(payload: any): Promise<CrmStageDto> {
    return apiClient.post<CrmStageDto>('/crm/stages', payload);
  },

  async updateStage(id: string, payload: any): Promise<CrmStageDto> {
    return apiClient.patch<CrmStageDto>(`/crm/stages/${id}`, payload);
  },

  async deleteStage(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete(`/crm/stages/${id}`);
  },

  // -------------------------------------------------------------
  // DASHBOARD / REPORTING & FORECAST
  // -------------------------------------------------------------
  async getDashboard(): Promise<CrmDashboardMetricsDto> {
    return apiClient.get<CrmDashboardMetricsDto>('/crm/dashboard');
  },

  async getReportAnalysis(params: CrmAnalysisParams): Promise<CrmAnalysisResponse> {
    return apiClient.get<CrmAnalysisResponse>(`/crm/reports/analysis${toQuery(params)}`);
  },

  async getActivitiesAnalysis(params: CrmActivitiesAnalysisParams): Promise<CrmActivitiesAnalysisResponse> {
    return apiClient.get<CrmActivitiesAnalysisResponse>(`/crm/reports/activities-analysis${toQuery(params)}`);
  },

  async getSalesForecast(): Promise<any> {
    return apiClient.get('/crm/reports/forecast');
  },

  // -------------------------------------------------------------
  // RULE-BASED AUTO-ASSIGNMENT (Odoo 19 crm_assignment parity)
  // -------------------------------------------------------------
  async runAutoAssignment(): Promise<any> {
    return apiClient.post('/crm/assignment/run');
  },

  async autoAssignSingleLead(id: string): Promise<any> {
    return apiClient.post(`/crm/records/${id}/auto-assign`);
  },
  // -------------------------------------------------------------
  // RECURRING PLANS & ACTIVITY PLANS (Odoo 19 crm configuration)
  // -------------------------------------------------------------
  async listRecurringPlans(params: { search?: string; page?: number; limit?: number; isActive?: boolean } = {}): Promise<CrmListResponse<CrmRecurringPlan>> {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.isActive !== undefined) q.set('isActive', String(params.isActive));
    const qs = q.toString();
    return apiClient.get<CrmListResponse<CrmRecurringPlan>>(`/crm/recurring-plans${qs ? `?${qs}` : ''}`);
  },
  async createRecurringPlan(payload: CrmRecurringPlanInput): Promise<CrmRecurringPlan> {
    return apiClient.post<CrmRecurringPlan>('/crm/recurring-plans', payload);
  },
  async updateRecurringPlan(id: string, payload: Partial<CrmRecurringPlanInput>): Promise<CrmRecurringPlan> {
    return apiClient.put<CrmRecurringPlan>(`/crm/recurring-plans/${id}`, payload);
  },
  async deleteRecurringPlan(id: string): Promise<void> {
    await apiClient.delete(`/crm/recurring-plans/${id}`);
  },

  async listActivityPlans(params: { search?: string; page?: number; limit?: number; isActive?: boolean } = {}): Promise<CrmListResponse<CrmActivityPlan>> {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.isActive !== undefined) q.set('isActive', String(params.isActive));
    const qs = q.toString();
    return apiClient.get<CrmListResponse<CrmActivityPlan>>(`/crm/activity-plans${qs ? `?${qs}` : ''}`);
  },
  async getActivityPlan(id: string): Promise<CrmActivityPlan> {
    return apiClient.get<CrmActivityPlan>(`/crm/activity-plans/${id}`);
  },
  async createActivityPlan(payload: CrmActivityPlanInput): Promise<CrmActivityPlan> {
    return apiClient.post<CrmActivityPlan>('/crm/activity-plans', payload);
  },
  async updateActivityPlan(id: string, payload: Partial<CrmActivityPlanInput>): Promise<CrmActivityPlan> {
    return apiClient.put<CrmActivityPlan>(`/crm/activity-plans/${id}`, payload);
  },
  async deleteActivityPlan(id: string): Promise<void> {
    await apiClient.delete(`/crm/activity-plans/${id}`);
  },
  async launchActivityPlan(kind: 'leads' | 'opportunities', id: string, payload: { planId: string; date?: string }): Promise<unknown> {
    return apiClient.post(`/crm/${kind}/${id}/launch-plan`, payload);
  },

  // -------------------------------------------------------------
  // SETTINGS (Odoo 19 res.config.settings: lead assignment)
  // -------------------------------------------------------------
  async getSettings(): Promise<CrmSettingsDto> {
    return apiClient.get<CrmSettingsDto>('/crm/settings');
  },
  async updateSettings(payload: UpdateCrmSettingsDto): Promise<CrmSettingsDto> {
    return apiClient.put<CrmSettingsDto>('/crm/settings', payload);
  },
};

