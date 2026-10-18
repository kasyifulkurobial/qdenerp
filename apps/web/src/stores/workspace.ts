import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export interface WorkspaceTab {
  id: string;              // Stable identifier: `${moduleId}:${viewId}` or `${moduleId}:${viewId}:${recordId}`
  moduleId: string;        // e.g. 'sales', 'inventory', 'crm'
  viewId: string;          // e.g. 'overview', 'orders', 'order-detail'
  recordId?: string;       // e.g. 'SO-001'
  title: string;           // Display title: 'Orders', 'SO-001', 'Sales Overview'
  icon?: string;
  path: string;            // Router path e.g. '/sales/orders' or '/sales/orders/SO-001'
  closable: boolean;
}

const STORAGE_KEY = 'nusa_erp_workspace_tabs_v3';

export const useWorkspaceStore = defineStore('workspace', () => {
  // Default tabs: Beranda (Home), Sales Overview, Orders, SO-001
  const defaultTabs: WorkspaceTab[] = [
    {
      id: 'workspace:home',
      moduleId: 'workspace',
      viewId: 'home',
      title: 'Beranda',
      icon: 'mdi-home-outline',
      path: '/',
      closable: false,
    },
    {
      id: 'sales:overview',
      moduleId: 'sales',
      viewId: 'overview',
      title: 'Sales Overview',
      icon: 'mdi-view-dashboard-outline',
      path: '/sales/overview',
      closable: true,
    },
    {
      id: 'sales:orders',
      moduleId: 'sales',
      viewId: 'orders',
      title: 'Orders',
      icon: 'mdi-clipboard-list-outline',
      path: '/sales/orders',
      closable: true,
    },
    {
      id: 'sales:order-detail:SO-001',
      moduleId: 'sales',
      viewId: 'order-detail',
      recordId: 'SO-001',
      title: 'SO-001',
      icon: 'mdi-file-document-outline',
      path: '/sales/orders/SO-001',
      closable: true,
    },
  ];

  // Try restoring safe tab metadata from localStorage
  function loadPersistedTabs(): { tabs: WorkspaceTab[]; activeId: string } {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
          // Validate metadata shape safely
          const validTabs: WorkspaceTab[] = parsed.tabs.map((t: any) => ({
            id: String(t.id),
            moduleId: String(t.moduleId || 'sales'),
            viewId: String(t.viewId || 'orders'),
            recordId: t.recordId ? String(t.recordId) : undefined,
            title: String(t.title),
            icon: t.icon ? String(t.icon) : 'mdi-file-outline',
            path: String(t.path),
            closable: Boolean(t.closable !== false),
          }));
          const validActiveId = validTabs.some((t) => t.id === parsed.activeId)
            ? String(parsed.activeId)
            : validTabs[0]!.id;
          return { tabs: validTabs, activeId: validActiveId };
        }
      }
    } catch {
      // Fallback if parsing fails
    }
    return { tabs: defaultTabs, activeId: 'workspace:home' };
  }

  const initial = loadPersistedTabs();
  const tabs = ref<WorkspaceTab[]>(initial.tabs);
  const activeTabId = ref<string>(initial.activeId);

  // Persist only safe metadata (never sensitive record details)
  function persistWorkspace() {
    try {
      const safeData = {
        tabs: tabs.value.map((t) => ({
          id: t.id,
          moduleId: t.moduleId,
          viewId: t.viewId,
          recordId: t.recordId,
          title: t.title,
          icon: t.icon,
          path: t.path,
          closable: t.closable,
        })),
        activeId: activeTabId.value,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safeData));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  watch([tabs, activeTabId], persistWorkspace, { deep: true });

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

    // Prevent duplicates by stable id
    const existingIndex = tabs.value.findIndex((t) => t.id === id);
    if (existingIndex !== -1) {
      activeTabId.value = id;
      return tabs.value[existingIndex]!;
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

  function closeTab(tabId: string) {
    const index = tabs.value.findIndex((t) => t.id === tabId);
    if (index === -1) return;

    const tab = tabs.value[index]!;
    if (!tab.closable && tabs.value.length === 1) return; // Prevent closing only tab if not closable

    tabs.value.splice(index, 1);

    // If active tab closed, select an adjacent remaining tab
    if (activeTabId.value === tabId) {
      if (tabs.value.length > 0) {
        const nextTab = tabs.value[index] || tabs.value[index - 1] || tabs.value[0]!;
        activeTabId.value = nextTab.id;
      } else {
        // Fallback default tab if all closed
        const fallback: WorkspaceTab = {
          id: 'workspace:home',
          moduleId: 'workspace',
          viewId: 'home',
          title: 'Beranda',
          icon: 'mdi-home-outline',
          path: '/',
          closable: false,
        };
        tabs.value.push(fallback);
        activeTabId.value = fallback.id;
      }
    }
  }

  function setActiveTab(tabId: string) {
    const target = tabs.value.find((t) => t.id === tabId);
    if (target) {
      activeTabId.value = tabId;
      return target;
    }
    return null;
  }

  function getActiveTab(): WorkspaceTab {
    return tabs.value.find((t) => t.id === activeTabId.value) || tabs.value[0]!;
  }

  function resetToDefault() {
    tabs.value = [...defaultTabs];
    activeTabId.value = 'workspace:home';
  }

  return {
    tabs,
    activeTabId,
    openTab,
    closeTab,
    setActiveTab,
    getActiveTab,
    resetToDefault,
  };
});
