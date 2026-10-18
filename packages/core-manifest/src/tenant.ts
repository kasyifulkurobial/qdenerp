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

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  isActive: boolean;
  tenantId: string;
  lastLoginAt?: string | null;
}

export interface UserMembershipDto {
  id: string;
  companyId: string;
  companyName: string;
  companyCode: string;
  currency: string;
  country: string;
  isDefault: boolean;
  roles: Array<{ id: string; code: string; name: string }>;
}

export interface AuthSessionResponse {
  user: AuthUser;
  tenant: TenantInfo;
  activeCompany: CompanyContext;
  companies: UserMembershipDto[];
  roles: string[];
  permissions: string[];
}

