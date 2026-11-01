import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * Open a route as a workspace tab of `moduleId`. viewId/recordId must match the route's `meta.tab`
 * (recordId = route id param, or the query string for filtered lists) so the tab is reused, not duplicated.
 */
export function useTabNavigation(moduleId: string) {
  const router = useRouter();
  const workspace = useWorkspaceStore();

  return function open(path: string, title: string, icon: string, viewId: string, recordId?: string) {
    workspace.openTab({ moduleId, viewId, recordId, title, icon, path, closable: true });
    router.push(path);
  };
}

/**
 * Leaves a page the way it was entered: back to the previous breadcrumb of the active tab, or `fallback` when the
 * page is the tab's first step (opened from a menu or a URL).
 */
export function useTabBack() {
  const router = useRouter();
  const workspace = useWorkspaceStore();
  return function back(fallback: () => void) {
    const tab = workspace.getActiveTab();
    if (!tab.trail.length) return fallback();
    router.push(workspace.backTo(tab.trail.length - 1).path);
  };
}
