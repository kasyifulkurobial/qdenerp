export interface TenantContext {
  tenantId: string;
  companyId: string;
  userId: string;
  roles: string[];
  permissions: string[];
}

export interface CompanyContext {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  currency: string;
  country: string;
  isDefault?: boolean;
}

export interface TenantInfo {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
  edition: 'community' | 'enterprise';
}
