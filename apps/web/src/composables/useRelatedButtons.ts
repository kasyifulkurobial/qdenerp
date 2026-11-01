import { computed, ref, watch, type Ref } from 'vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';

/**
 * Smart Buttons that another module contributes to a record: fetched only when that module is installed
 * and the user may read it, from a real relationship endpoint; otherwise no button at all.
 */
export function useRelatedButtons<T>(
  moduleId: string,
  permission: string,
  recordId: Ref<string | undefined>,
  fetch: (id: string) => Promise<T>,
  build: (data: T | null, id: string) => SmartButtonItem[],
  /** Changes when the record changed in a way that can affect the related documents (status, version) */
  refreshKey?: Ref<unknown>,
) {
  const auth = useAuthStore();
  const registry = useModuleRegistryStore();
  const available = computed(() => registry.isModuleInstalled(moduleId) && auth.hasPermission(permission));
  const data = ref<T | null>(null) as Ref<T | null>;

  watch(
    [recordId, available, ...(refreshKey ? [refreshKey] : [])],
    async () => {
      data.value = null;
      if (!available.value || !recordId.value) return;
      try {
        data.value = await fetch(recordId.value);
      } catch {
        data.value = null;
      }
    },
    { immediate: true },
  );

  return computed<SmartButtonItem[]>(() => (available.value && recordId.value ? build(data.value, recordId.value).map((b) => ({ module: moduleId, permission, ...b })) : []));
}
