import { apiClient } from '@/lib/api-client';
import type {
  CreateLandedCostPayload,
  LandedCostDetailDto,
  LandedCostEligibleOperationDto,
  LandedCostListItemDto,
  LandedCostStatus,
  PaginatedResult,
  UpdateLandedCostPayload,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export interface BillLandedCostStatus {
  invoiceId: string;
  eligibleLineCount: number;
  landedCosts: LandedCostListItemDto[];
}

export const landedCostsApi = {
  list: (params: { status?: LandedCostStatus; search?: string; vendorBillId?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<PaginatedResult<LandedCostListItemDto>>(`/inventory/landed-costs${qs(params)}`),
  get: (id: string) => apiClient.get<LandedCostDetailDto>(`/inventory/landed-costs/${id}`),
  eligibleOperations: (search?: string) => apiClient.get<LandedCostEligibleOperationDto[]>(`/inventory/landed-costs/eligible-operations${qs({ search })}`),
  create: (payload: CreateLandedCostPayload) => apiClient.post<LandedCostDetailDto>('/inventory/landed-costs', payload),
  update: (id: string, payload: UpdateLandedCostPayload) => apiClient.patch<LandedCostDetailDto>(`/inventory/landed-costs/${id}`, payload),
  remove: (id: string) => apiClient.delete<void>(`/inventory/landed-costs/${id}`),
  compute: (id: string) => apiClient.post<LandedCostDetailDto>(`/inventory/landed-costs/${id}/compute`, {}),
  validate: (id: string, version: number) => apiClient.post<LandedCostDetailDto>(`/inventory/landed-costs/${id}/validate`, { version }),
  cancel: (id: string, version: number) => apiClient.post<LandedCostDetailDto>(`/inventory/landed-costs/${id}/cancel`, { version }),
  fromBill: (invoiceId: string) => apiClient.post<LandedCostDetailDto>(`/inventory/landed-costs/from-bill/${invoiceId}`, {}),
  billStatus: (invoiceId: string) => apiClient.get<BillLandedCostStatus>(`/inventory/landed-costs/bill-status/${invoiceId}`),
};
