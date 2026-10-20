import { apiClient } from '@/lib/api-client';
import type { AuthSessionResponse } from '@nusa-erp/core-manifest';

export const authApiService = {
  async getMe(): Promise<AuthSessionResponse> {
    return apiClient.get<AuthSessionResponse>('/auth/me');
  },

  async login(email: string, password: string): Promise<{ message: string; session: AuthSessionResponse; token: string }> {
    return apiClient.post('/auth/login', { email, password });
  },

  async logout(): Promise<{ message: string }> {
    return apiClient.post('/auth/logout');
  },

  async switchCompany(companyId: string): Promise<{ message: string; session: AuthSessionResponse }> {
    return apiClient.post('/auth/switch-company', { companyId });
  },
};
