import { apiClient } from '@/lib/api-client';
import type {
  LicenseActivationResultDto,
  LicenseDeploymentDto,
  LicenseEntitlementsDto,
  LicenseHistoryPageDto,
  LicenseStatusDto,
  LicenseUsageDto,
  LicenseVerificationDto,
} from '@nusa-erp/core-manifest';

/** Licensing endpoints. Verification happens on the server only; the client never interprets license files. */
export const licensingApi = {
  getEntitlements: () => apiClient.get<LicenseEntitlementsDto>('/licensing/entitlements'),
  getStatus: () => apiClient.get<LicenseStatusDto>('/licensing/status'),
  getDeployment: () => apiClient.get<LicenseDeploymentDto>('/licensing/deployment'),
  getUsage: () => apiClient.get<LicenseUsageDto>('/licensing/usage'),
  getHistory: (page: number, pageSize: number, action?: string) => {
    const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (action) q.set('action', action);
    return apiClient.get<LicenseHistoryPageDto>(`/licensing/history?${q}`);
  },
  verify: (license: string) => apiClient.post<LicenseVerificationDto>('/licensing/verify', { license }),
  activate: (license: string) => apiClient.post<LicenseActivationResultDto>('/licensing/activate', { license }),
  renew: (license: string) => apiClient.post<LicenseActivationResultDto>('/licensing/renew', { license }),
};
