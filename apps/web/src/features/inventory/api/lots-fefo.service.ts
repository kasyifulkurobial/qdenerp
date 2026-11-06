import { apiClient } from '@/lib/api-client';
import type { AssignFefoResultDto, FefoSuggestionDto } from '@nusa-erp/core-manifest';

export const lotsFefoApi = {
  suggest: (params: { productId: string; locationId: string; quantity: number; includeExpired?: boolean }) =>
    apiClient.get<FefoSuggestionDto>(
      `/inventory/lots/fefo?productId=${params.productId}&locationId=${params.locationId}&quantity=${params.quantity}${params.includeExpired ? '&includeExpired=true' : ''}`,
    ),
  /** Splits the lot-less lines of a draft delivery or transfer into one line per lot, earliest removal date first */
  assign: (operationId: string) => apiClient.post<AssignFefoResultDto>(`/inventory/lots/assign-fefo/${operationId}`, {}),
};
