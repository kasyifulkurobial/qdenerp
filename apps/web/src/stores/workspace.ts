import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export interface WorkspaceTab {
  id: string;              // Stable identifier: `${moduleId}:${viewId}` or `${moduleId}:${viewId}:${recordId}`
  moduleId: string;        // e.g. 'sales', 'inventory', 'crm'
  viewId: string;          // e.g. 'overview', 'orders', 'order-detail'
  recordId?: string;       // route id or filter query of the record/list
  title: string;           // Display title: 'Orders', 'SO-001', 'Sales Overview'
  icon?: string;
  path: string;            // Router path e.g. '/sales/orders' or '/sales/orders/SO-001'
  closable: boolean;
  /** Restored without its stored title; the next openTab supplies the real one. */
  placeholderTitle?: boolean;
}

/**
 * Tabs are kept per user in sessionStorage (cleared with the browser session, never shared between accounts).
 * Record tabs are stored without their titles (names, document numbers); on restore they get their view's title.
 */
const STORAGE_PREFIX = 'nusa_erp_workspace_tabs_v5';
const LEGACY_KEYS = ['nusa_erp_workspace_tabs_v3', 'nusa_erp_workspace_tabs_v4'];

const HOME_TAB: WorkspaceTab = {
  id: 'workspace:home',
  moduleId: 'workspace',
  viewId: 'home',
  title: 'Beranda',
  icon: 'mdi-home-outline',
  path: '/',
  closable: false,
};

export const useWorkspaceStore = defineStore('workspace', () => {
  const tabs = ref<WorkspaceTab[]>([{ ...HOME_TAB }]);
  const activeTabId = ref<string>(HOME_TAB.id);
  /** A close that a form's unsaved-changes guard interrupted; it completes once the user leaves the tab. */
  const pendingCloseId = ref<string | null>(null);
  let storageKey: string | null = null;

  // Remove tab lists written by earlier versions (localStorage, titles included)
  try {
    for (const k of LEGACY_KEYS) localStorage.removeItem(k);
  } catch {
    // storage unavailable
  }

  function persist() {
    if (!storageKey) return;
    try {
      const safe = tabs.value.map((t) => ({
        id: t.id,
        moduleId: t.moduleId,
        viewId: t.viewId,
        recordId: t.recordId,
        title: t.recordId ? undefined : t.title,
        icon: t.icon,
        path: t.path,
        closable: t.closable,
      }));
      sessionStorage.setItem(storageKey, JSON.stringify({ tabs: safe, activeId: activeTabId.value }));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  watch([tabs, activeTabId], persist, { deep: true });

  /**
   * Restores the signed-in user's tabs. `titleFor` supplies the generic title of a record tab's view.
   * Tabs opened before restore (e.g. by the first navigation) are kept.
   */
  function restoreForUser(userId: string, titleFor: (path: string) => string | undefined) {
    const key = `${STORAGE_PREFIX}:${userId}`;
    if (storageKey === key) return;
    storageKey = key;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (!saved || !Array.isArray(saved.tabs)) return persist();
      const restored: WorkspaceTab[] = [];
      const seen = new Set<string>();
      for (const t of saved.tabs) {
        const id = String(t.id);
        if (seen.has(id) || typeof t.path !== 'string' || !t.path.startsWith('/')) continue;
        seen.add(id);
        restored.push({
          id,
          moduleId: String(t.moduleId || 'workspace'),
          viewId: String(t.viewId || 'home'),
          recordId: t.recordId ? String(t.recordId) : undefined,
          title: t.title ? String(t.title) : (titleFor(String(t.path)) ?? 'Dokumen'),
          placeholderTitle: !t.title,
          icon: t.icon ? String(t.icon) : 'mdi-file-outline',
          path: String(t.path),
          closable: t.closable !== false,
        });
      }
      for (const current of tabs.value) if (!seen.has(current.id) && !restored.some((r) => r.path === current.path)) restored.push(current);
      if (!restored.some((t) => t.id === HOME_TAB.id)) restored.unshift({ ...HOME_TAB });
      tabs.value = restored;
      // The current route decides the active tab when it is already open; otherwise the saved one
      if (!restored.some((t) => t.id === activeTabId.value)) {
        activeTabId.value = restored.some((t) => t.id === saved.activeId) ? String(saved.activeId) : HOME_TAB.id;
      }
    } catch {
      persist();
    }
  }

  function openTab(payload: {
    moduleId: string;
    viewId: string;
    recordId?: string;
    title: string;
    icon?: string;
    path: string;
    closable?: boolean;
  }): WorkspaceTab {
    const id = payload.recordId
      ? `${payload.moduleId}:${payload.viewId}:${payload.recordId}`
      : `${payload.moduleId}:${payload.viewId}`;

    // An open record or view gets focus instead of a duplicate
    const existing = tabs.value.find((t) => t.id === id || (Boolean(payload.path) && t.path === payload.path));
    if (existing) {
      if (existing.placeholderTitle && payload.title) {
        existing.title = payload.title;
        existing.placeholderTitle = false;
      }
      activeTabId.value = existing.id;
      return existing;
    }

    const newTab: WorkspaceTab = {
      id,
      moduleId: payload.moduleId,
      viewId: payload.viewId,
      recordId: payload.recordId,
      title: payload.title,
      icon: payload.icon || 'mdi-file-outline',
      path: payload.path,
      closable: payload.closable ?? true,
    };
    tabs.value.push(newTab);
    activeTabId.value = newTab.id;
    return newTab;
  }

  /** The tab that becomes active when `tabId` closes: right neighbour, else left neighbour, else home. */
  function neighbourOf(tabId: string): WorkspaceTab {
    const index = tabs.value.findIndex((t) => t.id === tabId);
    return tabs.value[index + 1] ?? tabs.value[index - 1] ?? { ...HOME_TAB };
  }

  function closeTab(tabId: string) {
    const index = tabs.value.findIndex((t) => t.id === tabId);
    if (index === -1 || !tabs.value[index]!.closable) return;
    const next = activeTabId.value === tabId ? neighbourOf(tabId) : null;
    tabs.value.splice(index, 1);
    if (!tabs.value.length) tabs.value.push({ ...HOME_TAB });
    if (next) activeTabId.value = tabs.value.some((t) => t.id === next.id) ? next.id : tabs.value[0]!.id;
  }

  /** Closes every closable tab except `keepId` (which becomes active). */
  function closeOthers(keepId: string) {
    tabs.value = tabs.value.filter((t) => !t.closable || t.id === keepId);
    activeTabId.value = keepId;
  }

  function closeAll() {
    tabs.value = tabs.value.filter((t) => !t.closable);
    if (!tabs.value.length) tabs.value.push({ ...HOME_TAB });
    activeTabId.value = tabs.value[0]!.id;
  }

  function setActiveTab(tabId: string) {
    const target = tabs.value.find((t) => t.id === tabId);
    if (target) activeTabId.value = tabId;
    return target ?? null;
  }

  function getActiveTab(): WorkspaceTab {
    return tabs.value.find((t) => t.id === activeTabId.value) || tabs.value[0]!;
  }

  function updateTabTitle(tabId: string, newTitle: string) {
    const target = tabs.value.find((t) => t.id === tabId);
    if (target) {
      target.title = newTitle;
      target.placeholderTitle = false;
    }
  }

  function requestClose(tabId: string) {
    pendingCloseId.value = tabId;
  }

  function cancelPendingClose() {
    pendingCloseId.value = null;
  }

  /** Signs the workspace out: forgets the user's tabs. */
  function resetToDefault() {
    if (storageKey) {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // storage unavailable
      }
    }
    storageKey = null;
    tabs.value = [{ ...HOME_TAB }];
    activeTabId.value = HOME_TAB.id;
  }

  return {
    tabs,
    activeTabId,
    openTab,
    closeTab,
    closeOthers,
    closeAll,
    pendingCloseId,
    requestClose,
    cancelPendingClose,
    neighbourOf,
    setActiveTab,
    getActiveTab,
    updateTabTitle,
    restoreForUser,
    resetToDefault,
  };
});
