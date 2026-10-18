export interface PermissionDefinition {
  code: string;
  name: string;
  description: string;
  category?: string;
}

export const CORE_PERMISSIONS = {
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  COMPANIES_READ: 'companies.read',
  COMPANIES_MANAGE: 'companies.manage',
  ROLES_READ: 'roles.read',
  ROLES_MANAGE: 'roles.manage',
} as const;

export type CorePermission = typeof CORE_PERMISSIONS[keyof typeof CORE_PERMISSIONS];

