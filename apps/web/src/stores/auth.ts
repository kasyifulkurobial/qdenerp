import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import {
  AuthUser,
  TenantInfo,
  CompanyContext,
  UserMembershipDto,
  AuthSessionResponse,
} from '@nusa-erp/core-manifest';
import { useAppStore } from './app';
import { useWorkspaceStore } from './workspace';

export const useAuthStore = defineStore('auth', () => {
  const appStore = useAppStore();
  const workspaceStore = useWorkspaceStore();

  const user = ref<AuthUser | null>(null);
  const tenant = ref<TenantInfo | null>(null);
  const activeCompany = ref<CompanyContext | null>(null);
  const companies = ref<UserMembershipDto[]>([]);
  const roles = ref<string[]>([]);
  const permissions = ref<string[]>([]);
  const isAuthenticated = ref<boolean>(false);
  const isInitializing = ref<boolean>(true);
  const isInitialized = ref<boolean>(false);
  const error = ref<string | null>(null);

  const isSystemAdmin = computed(() => roles.value.includes('system-admin'));
  const activeCompanyId = computed(() => activeCompany.value?.id ?? null);
  const activeMembership = computed(() =>
    companies.value.find((c) => c.companyId === activeCompany.value?.id) ?? null
  );

  function hasPermission(permission: string): boolean {
    if (isSystemAdmin.value) return true;
    return permissions.value.includes(permission);
  }

  function hasRole(roleCode: string): boolean {
    return roles.value.includes(roleCode);
  }

  function setSessionData(data: AuthSessionResponse) {
    user.value = data.user;
    tenant.value = data.tenant;
    activeCompany.value = data.activeCompany;
    companies.value = data.companies;
    roles.value = data.roles;
    permissions.value = data.permissions;
    isAuthenticated.value = true;
    error.value = null;
  }

  function clearSessionData() {
    user.value = null;
    tenant.value = null;
    activeCompany.value = null;
    companies.value = [];
    roles.value = [];
    permissions.value = [];
    isAuthenticated.value = false;
    error.value = null;
  }

  /**
   * Check active session on app load using HttpOnly cookies
   */
  async function fetchMe(): Promise<boolean> {
    isInitializing.value = true;
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/auth/me`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        credentials: 'include',
      });

      if (res.ok) {
        const data: AuthSessionResponse = await res.json();
        setSessionData(data);
        return true;
      } else {
        clearSessionData();
        return false;
      }
    } catch {
      clearSessionData();
      return false;
    } finally {
      isInitializing.value = false;
      isInitialized.value = true;
    }
  }

  /**
   * Log in user with email & password
   */
  async function login(email: string, password: string): Promise<{ success: boolean; message?: string }> {
    error.value = null;
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email, password }),
        credentials: 'include',
      });

      const body = await res.json();

      if (!res.ok) {
        const msg = Array.isArray(body?.message)
          ? body.message.join(', ')
          : body?.message || 'Login gagal. Periksa kembali email dan password Anda.';
        error.value = msg;
        return { success: false, message: msg };
      }

      setSessionData(body.session);
      return { success: true };
    } catch (err: any) {
      const msg = err.message || 'Gagal terhubung ke server API.';
      error.value = msg;
      return { success: false, message: msg };
    }
  }

  /**
   * Switch active company
   */
  async function switchCompany(companyId: string): Promise<boolean> {
    try {
      const res = await fetch(`${appStore.apiBaseUrl}/auth/switch-company`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ companyId }),
        credentials: 'include',
      });

      if (res.ok) {
        const body = await res.json();
        setSessionData(body.session);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Log out user and clear sensitive state
   */
  async function logout(): Promise<void> {
    try {
      await fetch(`${appStore.apiBaseUrl}/auth/logout`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
        },
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    } finally {
      clearSessionData();
      // Clear sensitive workspace tabs and reload home
      try {
        localStorage.removeItem('nusa_erp_workspace_tabs_v3');
      } catch {}
      workspaceStore.resetToDefault();
    }
  }

  return {
    user,
    tenant,
    activeCompany,
    activeCompanyId,
    activeMembership,
    companies,
    roles,
    permissions,
    isAuthenticated,
    isInitializing,
    isInitialized,
    isSystemAdmin,
    error,
    hasPermission,
    hasRole,
    fetchMe,
    login,
    switchCompany,
    logout,
  };
});
