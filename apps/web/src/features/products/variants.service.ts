import { apiClient } from '@/lib/api-client';
import type {
  CreateTemplatePayload,
  GenerateVariantsPayload,
  GenerateVariantsResult,
  ProductAttributeDto,
  ProductTemplateDetailDto,
  ProductTemplateListItemDto,
  ProductVariantInfoDto,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Product templates and variants (shared Products extension used by Retail and Garment). */
export const variantsApi = {
  getAttributes: () => apiClient.get<ProductAttributeDto[]>('/product-variants/attributes'),
  createAttribute: (payload: { name: string; values: Array<{ name: string; code: string }> }) => apiClient.post<ProductAttributeDto[]>('/product-variants/attributes', payload),
  addValue: (attributeId: string, payload: { name: string; code: string }) => apiClient.post<ProductAttributeDto[]>(`/product-variants/attributes/${attributeId}/values`, payload),
  getTemplates: (search?: string) => apiClient.get<ProductTemplateListItemDto[]>(`/product-variants/templates${qs({ search })}`),
  getTemplate: (id: string) => apiClient.get<ProductTemplateDetailDto>(`/product-variants/templates/${id}`),
  createTemplate: (payload: CreateTemplatePayload) => apiClient.post<ProductTemplateDetailDto>('/product-variants/templates', payload),
  generateVariants: (id: string, payload: GenerateVariantsPayload) => apiClient.post<GenerateVariantsResult>(`/product-variants/templates/${id}/variants`, payload),
  getVariantInfo: (productId: string) => apiClient.get<ProductVariantInfoDto>(`/product-variants/products/${productId}`),
};
