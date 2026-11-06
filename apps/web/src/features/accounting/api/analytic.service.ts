import { apiClient } from '@/lib/api-client';
import type {
  AnalyticAccountDto,
  AnalyticAccountPayload,
  AnalyticPlanDto,
  AnalyticPlanPayload,
  AnalyticReportDto,
  DunningLevelDto,
  DunningLevelPayload,
  FollowUpLogDto,
  FollowUpPartnerDto,
  SendFollowUpPayload,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const analyticApiService = {
  listPlans: (includeArchived = false) => apiClient.get<AnalyticPlanDto[]>(`/accounting/analytic/plans${qs({ includeArchived })}`),
  createPlan: (payload: { name: string }) => apiClient.post<AnalyticPlanDto>('/accounting/analytic/plans', payload),
  updatePlan: (id: string, payload: Partial<AnalyticPlanPayload>) => apiClient.put<AnalyticPlanDto>(`/accounting/analytic/plans/${id}`, payload),

  listAccounts: (params: { planId?: string; search?: string; includeArchived?: boolean } = {}) =>
    apiClient.get<AnalyticAccountDto[]>(`/accounting/analytic/accounts${qs(params)}`),
  createAccount: (payload: AnalyticAccountPayload) => apiClient.post<AnalyticAccountDto>('/accounting/analytic/accounts', payload),
  updateAccount: (id: string, payload: Partial<Omit<AnalyticAccountPayload, 'planId'>>) =>
    apiClient.put<AnalyticAccountDto>(`/accounting/analytic/accounts/${id}`, payload),

  report: (params: { dateFrom?: string; dateTo?: string; planId?: string } = {}) =>
    apiClient.get<AnalyticReportDto>(`/accounting/analytic/report${qs(params)}`),

  followUps: (search?: string) => apiClient.get<FollowUpPartnerDto[]>(`/accounting/follow-ups${qs({ search })}`),
  levels: () => apiClient.get<DunningLevelDto[]>('/accounting/follow-ups/levels'),
  updateLevel: (id: string, payload: Partial<DunningLevelPayload>) => apiClient.put<DunningLevelDto>(`/accounting/follow-ups/levels/${id}`, payload),
  sendFollowUp: (partnerId: string, payload: SendFollowUpPayload) => apiClient.post<FollowUpLogDto>(`/accounting/follow-ups/${partnerId}/send`, payload),
  letterUrl: (partnerId: string, levelId?: string) => `${(import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1'}/accounting/follow-ups/${partnerId}/letter${qs({ levelId })}`,
  followUpLog: (partnerId?: string) => apiClient.get<FollowUpLogDto[]>(`/accounting/follow-ups/log${qs({ partnerId })}`),
};
