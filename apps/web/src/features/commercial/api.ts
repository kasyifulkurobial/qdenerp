import { apiClient } from '@/lib/api-client';
import type {
  CreateCrmLostReasonDto,
  CreateSalesTeamDto,
  CreateTagDto,
  CreateUtmDto,
  CrmLostReasonDto,
  SalesTeamDto,
  TagDto,
  UpdateCrmLostReasonDto,
  UpdateSalesTeamDto,
  UpdateTagDto,
  UtmCampaignDto,
  UtmMediumDto,
  UtmSourceDto,
} from '@nusa-erp/core-manifest';

export const commercialApi = {
  // Sales Teams
  listSalesTeams: (includeInactive = false) =>
    apiClient.get<SalesTeamDto[]>(`/sales-teams${includeInactive ? '?includeInactive=true' : ''}`),
  getCompanyUsers: () =>
    apiClient.get<Array<{ id: string; fullName: string }>>('/sales-teams/users'),
  getSalesTeam: (id: string) =>
    apiClient.get<SalesTeamDto>(`/sales-teams/${id}`),
  createSalesTeam: (dto: CreateSalesTeamDto) =>
    apiClient.post<SalesTeamDto>('/sales-teams', dto),
  updateSalesTeam: (id: string, dto: UpdateSalesTeamDto) =>
    apiClient.patch<SalesTeamDto>(`/sales-teams/${id}`, dto),
  deleteSalesTeam: (id: string) =>
    apiClient.delete(`/sales-teams/${id}`),

  // Tags
  listTags: () =>
    apiClient.get<TagDto[]>('/tags'),
  createTag: (dto: CreateTagDto) =>
    apiClient.post<TagDto>('/tags', dto),
  updateTag: (id: string, dto: UpdateTagDto) =>
    apiClient.patch<TagDto>(`/tags/${id}`, dto),
  deleteTag: (id: string) =>
    apiClient.delete(`/tags/${id}`),

  // UTM
  listCampaigns: () =>
    apiClient.get<UtmCampaignDto[]>('/utm/campaigns'),
  createCampaign: (dto: CreateUtmDto) =>
    apiClient.post<UtmCampaignDto>('/utm/campaigns', dto),

  listMediums: () =>
    apiClient.get<UtmMediumDto[]>('/utm/mediums'),
  createMedium: (dto: CreateUtmDto) =>
    apiClient.post<UtmMediumDto>('/utm/mediums', dto),

  listSources: () =>
    apiClient.get<UtmSourceDto[]>('/utm/sources'),
  createSource: (dto: CreateUtmDto) =>
    apiClient.post<UtmSourceDto>('/utm/sources', dto),

  // CRM Lost Reasons
  listLostReasons: (includeInactive = false) =>
    apiClient.get<CrmLostReasonDto[]>(`/crm-lost-reasons${includeInactive ? '?includeInactive=true' : ''}`),
  createLostReason: (dto: CreateCrmLostReasonDto) =>
    apiClient.post<CrmLostReasonDto>('/crm-lost-reasons', dto),
  updateLostReason: (id: string, dto: UpdateCrmLostReasonDto) =>
    apiClient.patch<CrmLostReasonDto>(`/crm-lost-reasons/${id}`, dto),
  deleteLostReason: (id: string) =>
    apiClient.delete(`/crm-lost-reasons/${id}`),
};
