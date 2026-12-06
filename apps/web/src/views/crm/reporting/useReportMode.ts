import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { ViewMode } from '@/components/common/ViewSwitcher.vue';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';

/** View mode of a report page, kept in the query (?view=) and switched inside the active tab. */
export function useReportMode<M extends ViewMode>(allowed: M[], fallback: M) {
  const route = useRoute();
  const switchMode = useViewModeSwitch();

  const mode = computed<M>(() => {
    const v = route.query.view;
    return typeof v === 'string' && (allowed as string[]).includes(v) ? (v as M) : fallback;
  });

  function setMode(next: ViewMode) {
    switchMode(next === fallback ? route.path : `${route.path}?view=${next}`);
  }

  return { mode, setMode };
}
