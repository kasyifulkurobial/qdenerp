import { apiClient } from '@/lib/api-client';
import type {
  CompanyUserDto,
  GarmentMatrixOrderPayload,
  GarmentMatrixOrderResult,
  GarmentModelDetailDto,
  GarmentModelListItemDto,
  GarmentModelPayload,
  GarmentWorkOrderDetailDto,
  GarmentWorkOrderPage,
  GarmentWorkOrderPayload,
  GarmentWorkOrderStatus,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const garmentApi = {
  getModels: () => apiClient.get<GarmentModelListItemDto[]>('/garment/models'),
  getModel: (id: string) => apiClient.get<GarmentModelDetailDto>(`/garment/models/${id}`),
  createModel: (payload: GarmentModelPayload) => apiClient.post<GarmentModelDetailDto>('/garment/models', payload),
  createMatrixOrder: (id: string, payload: GarmentMatrixOrderPayload) => apiClient.post<GarmentMatrixOrderResult>(`/garment/models/${id}/sales-orders`, payload),
  getWorkOrders: (params: { status?: GarmentWorkOrderStatus; salesOrderId?: string; modelId?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<GarmentWorkOrderPage>(`/garment/work-orders${qs({ ...params })}`),
  getWorkOrder: (id: string) => apiClient.get<GarmentWorkOrderDetailDto>(`/garment/work-orders/${id}`),
  createWorkOrder: (payload: GarmentWorkOrderPayload) => apiClient.post<GarmentWorkOrderDetailDto>('/garment/work-orders', payload),
  setStatus: (id: string, version: number, status: GarmentWorkOrderStatus) => apiClient.post<GarmentWorkOrderDetailDto>(`/garment/work-orders/${id}/status`, { version, status }),
  progress: (id: string, version: number, note: string, lines: Array<{ lineId: string; quantity: number }>) =>
    apiClient.post<GarmentWorkOrderDetailDto>(`/garment/work-orders/${id}/progress`, { version, note, lines }),
  getUsers: () => apiClient.get<CompanyUserDto[]>('/garment/users'),
  forSalesOrder: (salesOrderId: string) => apiClient.get<{ workOrderCount: number; model: { id: string; name: string } | null }>(`/garment/integrations/sales-orders/${salesOrderId}`),
};
