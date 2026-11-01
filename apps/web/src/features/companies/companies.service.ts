import type { CompanyProfileDto, UpdateCompanyProfileInput } from '@nusa-erp/core-manifest';
import { apiClient } from '@/lib/api-client';

const apiBase = (import.meta.env.VITE_API_BASE_URL as string) || 'http://localhost:4000/api/v1';

export interface CompanyListRow {
  id: string;
  code: string;
  name: string;
  currency: string;
  country: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  _count?: { memberships: number };
}

export interface CreateCompanyInput {
  code: string;
  name: string;
  currency: string;
  country: string;
}

export const companiesApi = {
  list: () => apiClient.get<CompanyListRow[]>('/companies'),
  get: (id: string) => apiClient.get<CompanyProfileDto>(`/companies/${id}`),
  create: (payload: CreateCompanyInput) => apiClient.post<CompanyListRow>('/companies', payload),
  update: (id: string, payload: UpdateCompanyProfileInput) => apiClient.patch<CompanyProfileDto>(`/companies/${id}`, payload),
  uploadLogo: (id: string, file: File) => apiClient.putBinary<{ logoUpdatedAt: string }>(`/companies/${id}/logo`, file, file.type),
  removeLogo: (id: string) => apiClient.delete<{ logoUpdatedAt: null }>(`/companies/${id}/logo`),
  /** Image URL (session cookie); `version` busts the browser cache after a change. */
  logoUrl: (id: string, version: string) => `${apiBase}/companies/${id}/logo?v=${encodeURIComponent(version)}`,
};
