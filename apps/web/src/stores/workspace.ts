import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface WorkspaceTab {
  id: string;
  title: string;
  icon: string;
  path: string;
  closable: boolean;
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const defaultTab: WorkspaceTab = {
    id: 'tab-overview',
    title: 'Business Desktop',
    icon: 'mdi-view-dashboard-outline',
    path: '/',
    closable: false,
  };

  const tabs = ref<WorkspaceTab[]>([defaultTab]);
  const activeTabId = ref<string>('tab-overview');

  function openTab(tab: Omit<WorkspaceTab, 'closable'> & { closable?: boolean }) {
    const existingIndex = tabs.value.findIndex((t) => t.id === tab.id || t.path === tab.path);
    if (existingIndex !== -1) {
      activeTabId.value = tabs.value[existingIndex]!.id;
      return tabs.value[existingIndex]!;
    }

    const newTab: WorkspaceTab = {
      id: tab.id,
      title: tab.title,
      icon: tab.icon || 'mdi-file-document-outline',
      path: tab.path,
      closable: tab.closable ?? true,
    };

    tabs.value.push(newTab);
    activeTabId.value = newTab.id;
    return newTab;
  }

  function closeTab(tabId: string) {
    const index = tabs.value.findIndex((t) => t.id === tabId);
    if (index === -1) return;

    const tab = tabs.value[index]!;
    if (!tab.closable) return;

    tabs.value.splice(index, 1);

    if (activeTabId.value === tabId) {
      const nextTab = tabs.value[index] || tabs.value[index - 1] || defaultTab;
      activeTabId.value = nextTab.id;
    }
  }

  function setActiveTab(tabId: string) {
    const exists = tabs.value.some((t) => t.id === tabId);
    if (exists) {
      activeTabId.value = tabId;
    }
  }

  return {
    tabs,
    activeTabId,
    openTab,
    closeTab,
    setActiveTab,
  };
});
