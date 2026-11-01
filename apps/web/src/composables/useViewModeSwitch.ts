import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * Switches between modes of one view (kanban ↔ list) inside the active tab: same menu item, same breadcrumb,
 * no new tab and no browser-history step.
 */
export function useViewModeSwitch() {
  const router = useRouter();
  const workspace = useWorkspaceStore();
  return function switchTo(path: string) {
    workspace.replaceActivePath(path);
    router.replace(path);
  };
}
