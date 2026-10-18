import { defineStore } from 'pinia';
import { computed } from 'vue';
import type { CompanyContext, TenantInfo } from '@nusa-erp/core-manifest';
import { useAuthStore } from './auth';

export const useTenantStore = defineStore('tenant', () => {
  const authStore = useAuthStore();

  const fallbackTenant: TenantInfo = {
    id: 'nusa-dev',
    slug: 'nusa-dev',
    name: 'PT Nusa Teknologi Mandiri',
    isActive: true,
    edition: 'community',
  };

  const fallbackCompany: CompanyContext = {
    id: 'HQ',
    tenantId: 'nusa-dev',
    code: 'HQ',
    name: 'PT Nusa Teknologi Mandiri',
    currency: 'IDR',
    country: 'ID',
    isDefault: true,
  };

  const currentTenant = computed<TenantInfo>(() => {
    return authStore.tenant || fallbackTenant;
  });

  const companies = computed<CompanyContext[]>(() => {
    if (authStore.companies.length > 0) {
      return authStore.companies.map((m) => ({
        id: m.companyId,
        tenantId: authStore.tenant?.id || 'nusa-dev',
        code: m.companyCode,
        name: m.companyName,
        currency: m.currency,
        country: m.country,
        isDefault: m.isDefault,
      }));
    }
    return [fallbackCompany];
  });

  const activeCompanyId = computed<string>(() => {
    return authStore.activeCompany?.id || fallbackCompany.id;
  });

  async function switchCompany(companyId: string): Promise<boolean> {
    return authStore.switchCompany(companyId);
  }

  function getActiveCompany(): CompanyContext {
    return authStore.activeCompany || fallbackCompany;
  }

  return {
    currentTenant,
    companies,
    activeCompanyId,
    switchCompany,
    getActiveCompany,
  };
});
