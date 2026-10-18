import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { CompanyContext, TenantInfo } from '@nusa-erp/core-manifest';

export const useTenantStore = defineStore('tenant', () => {
  const currentTenant = ref<TenantInfo>({
    id: 't-demo-001',
    slug: 'pt-nusa-sejahtera',
    name: 'PT Nusa Sejahtera Bersama',
    isActive: true,
    edition: 'community',
  });

  const companies = ref<CompanyContext[]>([
    {
      id: 'c-hq-001',
      tenantId: 't-demo-001',
      code: 'HQ-JKT',
      name: 'Kantor Pusat Jakarta',
      currency: 'IDR',
      country: 'ID',
      isDefault: true,
    },
    {
      id: 'c-branch-002',
      tenantId: 't-demo-001',
      code: 'CAB-SBY',
      name: 'Cabang Jawa Timur (Surabaya)',
      currency: 'IDR',
      country: 'ID',
      isDefault: false,
    },
    {
      id: 'c-branch-003',
      tenantId: 't-demo-001',
      code: 'CAB-BDG',
      name: 'Cabang Jawa Barat (Bandung)',
      currency: 'IDR',
      country: 'ID',
      isDefault: false,
    },
  ]);

  const activeCompanyId = ref<string>('c-hq-001');

  function switchCompany(companyId: string) {
    const target = companies.value.find((c) => c.id === companyId);
    if (target) {
      activeCompanyId.value = companyId;
    }
  }

  function getActiveCompany(): CompanyContext {
    return companies.value.find((c) => c.id === activeCompanyId.value) || companies.value[0]!;
  }

  return {
    currentTenant,
    companies,
    activeCompanyId,
    switchCompany,
    getActiveCompany,
  };
});
