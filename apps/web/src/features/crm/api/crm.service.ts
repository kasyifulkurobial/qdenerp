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

export const crmApiService = {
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
};
