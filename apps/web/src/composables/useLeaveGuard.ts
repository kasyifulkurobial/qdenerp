import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * Protects unsaved form changes: leaving the route (menu, tab switch, closing the tab) opens the form's existing
 * discard confirmation instead; a browser reload or close asks the browser's own question.
 *
 *   const guard = useLeaveGuard(isDirty, isDiscardConfirmOpen);
 *   // in the form's confirm handler: if (guard.leave()) return;
 */
export function useLeaveGuard(isDirty: Ref<boolean>, dialogOpen: Ref<boolean>) {
  const router = useRouter();
  const workspace = useWorkspaceStore();
  let pending: string | null = null;

  const guard = (to: RouteLocationNormalized) => {
    if (!isDirty.value) return true;
    pending = to.fullPath;
    dialogOpen.value = true;
    return false;
  };
  onBeforeRouteLeave(guard);
  onBeforeRouteUpdate(guard);

  // Closing the dialog without confirming keeps the user (and their tab) where they are
  watch(dialogOpen, (open) => {
    if (!open && pending) {
      pending = null;
      workspace.cancelPendingClose();
    }
  });

  /** Confirmed discard: continues the interrupted navigation. Returns false when nothing was interrupted. */
  function leave(): boolean {
    if (!pending) return false;
    const target = pending;
    pending = null;
    isDirty.value = false;
    dialogOpen.value = false;
    router.push(target);
    return true;
  }

  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!isDirty.value) return;
    e.preventDefault();
    e.returnValue = '';
  };
  onMounted(() => window.addEventListener('beforeunload', onBeforeUnload));
  onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload));

  return { leave };
}
