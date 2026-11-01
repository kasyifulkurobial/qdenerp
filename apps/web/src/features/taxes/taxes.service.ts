import type {
  TaxCodeDto,
  TaxCodeInput,
  TaxScope,
  WithholdingTaxCodeDto,
  WithholdingTaxCodeInput,
} from '@nusa-erp/core-manifest';
import { apiClient } from '@/lib/api-client';

export const taxesApi = {
  list: (params: { scope?: TaxScope; includeInactive?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (params.scope) q.set('scope', params.scope);
    if (params.includeInactive) q.set('includeInactive', 'true');
    const qs = q.toString();
    return apiClient.get<TaxCodeDto[]>(`/taxes${qs ? `?${qs}` : ''}`);
  },
  create: (payload: TaxCodeInput) => apiClient.post<TaxCodeDto>('/taxes', payload),
  update: (id: string, payload: Partial<TaxCodeInput> & { isActive?: boolean }) => apiClient.patch<TaxCodeDto>(`/taxes/${id}`, payload),

  listWithholding: (params: { scope?: TaxScope; includeInactive?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (params.scope) q.set('scope', params.scope);
    if (params.includeInactive) q.set('includeInactive', 'true');
    const qs = q.toString();
    return apiClient.get<WithholdingTaxCodeDto[]>(`/taxes/withholding${qs ? `?${qs}` : ''}`);
  },
  createWithholding: (payload: WithholdingTaxCodeInput) =>
    apiClient.post<WithholdingTaxCodeDto>('/taxes/withholding', payload),
  updateWithholding: (id: string, payload: Partial<WithholdingTaxCodeInput> & { isActive?: boolean }) =>
    apiClient.patch<WithholdingTaxCodeDto>(`/taxes/withholding/${id}`, payload),
};
