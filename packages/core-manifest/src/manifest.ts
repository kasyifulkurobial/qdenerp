import { NavigationItem } from './navigation.js';
import { PermissionDefinition } from './permissions.js';

export type ModuleEdition = 'community' | 'enterprise';

export type ModuleCategory =
  | 'core'
  | 'operations'
  | 'finance'
  | 'sales'
  | 'hr'
  | 'supply_chain'
  | 'system';

export type ModuleInstallationStatus = 'AVAILABLE' | 'INSTALLED' | 'DISABLED' | 'ERROR';

export interface ModuleManifest {
  id: string;
  name: string;
  version: string;
  summary: string;
  description?: string;
  author: string;
  edition: ModuleEdition;
  category: ModuleCategory;
  sequence: number;
  isCore: boolean;
  dependencies: string[];
  permissions: PermissionDefinition[];
  navigation: NavigationItem[];
  capabilities?: string[];
  settingsPath?: string;
  icon?: string;
  color?: string;
}

export interface ModuleInstallationPlan {
  moduleId: string;
  moduleName: string;
  dependenciesToInstall: string[];
  alreadyInstalledDependencies: string[];
  canInstall: boolean;
  requiresEnterprise: boolean;
  isEntitled: boolean;
  warnings?: string[];
}

export interface ModuleCatalogItem {
  id: string;
  name: string;
  version: string;
  summary: string;
  description?: string;
  author: string;
  edition: ModuleEdition;
  category: ModuleCategory;
  sequence: number;
  isCore: boolean;
  dependencies: string[];
  capabilities?: string[];
  icon?: string;
  color?: string;
  status: ModuleInstallationStatus;
  installedVersion?: string | null;
  installedAt?: string | null;
  canInstall: boolean;
  canDisable: boolean;
  canEnable: boolean;
  reverseDependencies: string[];
  /** False when an enterprise module has no entitlement in the verified license (installed data is kept). */
  isEntitled: boolean;
}

export interface InstalledModuleRecord {
  id: string;
  tenantId: string;
  moduleId: string;
  name: string;
  version: string;
  isInstalled: boolean;
  isEnterprise: boolean;
  installedAt: Date;
}

