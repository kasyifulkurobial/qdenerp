import { apiClient } from '@/lib/api-client';
import type {
  PriceListDto,
  PriceListPayload,
  ResolvedPriceDto,
  RetailCatalogItemDto,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const retailApi = {
  getCatalog: (params: { search?: string; templateId?: string; registerId?: string } = {}) => apiClient.get<RetailCatalogItemDto[]>(`/retail/catalog${qs({ ...params })}`),
  lookup: (code: string, registerId?: string) => apiClient.get<RetailCatalogItemDto>(`/retail/lookup${qs({ code, registerId })}`),
  pricePreview: (productId: string, registerId?: string) => apiClient.get<ResolvedPriceDto>(`/retail/price-preview${qs({ productId, registerId })}`),
  getPriceLists: () => apiClient.get<PriceListDto[]>('/retail/price-lists'),
  getPriceList: (id: string) => apiClient.get<PriceListDto>(`/retail/price-lists/${id}`),
  createPriceList: (payload: PriceListPayload) => apiClient.post<PriceListDto>('/retail/price-lists', payload),
  updatePriceList: (id: string, payload: PriceListPayload) => apiClient.put<PriceListDto>(`/retail/price-lists/${id}`, payload),
};
