import { apiClient } from '@/lib/api-client';
import type {
  MrpBomDetailDto,
  MrpBomListItemDto,
  MrpBomPayload,
  MrpCostAnalysisRowDto,
  MrpProductionCreatePayload,
  MrpProductionDetailDto,
  MrpProductionDonePayload,
  MrpProductionListItemDto,
  MrpProductionStatus,
  MrpWorkCenterDto,
  MrpWorkCenterPayload,
  PageResult,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const manufacturingApi = {
  getWorkCenters: () => apiClient.get<MrpWorkCenterDto[]>('/manufacturing/work-centers'),
  createWorkCenter: (payload: MrpWorkCenterPayload) => apiClient.post<MrpWorkCenterDto>('/manufacturing/work-centers', payload),
  updateWorkCenter: (id: string, payload: MrpWorkCenterPayload) => apiClient.put<MrpWorkCenterDto>(`/manufacturing/work-centers/${id}`, payload),

  getBoms: (params: { search?: string; productId?: string; includeArchived?: boolean } = {}) => apiClient.get<MrpBomListItemDto[]>(`/manufacturing/boms${qs({ ...params })}`),
  getBom: (id: string) => apiClient.get<MrpBomDetailDto>(`/manufacturing/boms/${id}`),
  createBom: (payload: MrpBomPayload) => apiClient.post<MrpBomDetailDto>('/manufacturing/boms', payload),
  updateBom: (id: string, payload: MrpBomPayload) => apiClient.put<MrpBomDetailDto>(`/manufacturing/boms/${id}`, payload),

  getOrders: (params: { status?: MrpProductionStatus; search?: string; productId?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<PageResult<MrpProductionListItemDto>>(`/manufacturing/productions${qs({ ...params })}`),
  getOrder: (id: string) => apiClient.get<MrpProductionDetailDto>(`/manufacturing/productions/${id}`),
  createOrder: (payload: MrpProductionCreatePayload) => apiClient.post<MrpProductionDetailDto>('/manufacturing/productions', payload),
  updateOrder: (id: string, payload: MrpProductionCreatePayload & { version: number }) => apiClient.put<MrpProductionDetailDto>(`/manufacturing/productions/${id}`, payload),
  confirm: (id: string, version: number) => apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/confirm`, { version }),
  start: (id: string, version: number) => apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/start`, { version }),
  startWorkOrder: (id: string, workOrderId: string, version: number) => apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/work-orders/${workOrderId}/start`, { version }),
  finishWorkOrder: (id: string, workOrderId: string, version: number, actualMinutes?: number) =>
    apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/work-orders/${workOrderId}/finish`, { version, ...(actualMinutes !== undefined ? { actualMinutes } : {}) }),
  done: (id: string, payload: MrpProductionDonePayload) => apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/done`, payload),
  cancel: (id: string, version: number, reason: string) => apiClient.post<MrpProductionDetailDto>(`/manufacturing/productions/${id}/cancel`, { version, reason }),
  getCostAnalysis: (productId: string) => apiClient.get<MrpCostAnalysisRowDto[]>(`/manufacturing/productions/cost-analysis/${productId}`),
};
