import { computed, ref, watch, type Ref } from 'vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { posApi } from '../api/pos.service';
import { usePosNavigation } from './usePosNavigation';

/**
 * "POS Orders" Smart Button on a product or contact, with a real count; inert when POS is not installed.
 * One order opens its form, several open the filtered list (inside the current tab).
 */
export function usePosOrdersButton(kind: 'product' | 'contact', recordId: Ref<string | undefined>) {
  const auth = useAuthStore();
  const registry = useModuleRegistryStore();
  const nav = usePosNavigation();
  const available = computed(() => registry.isModuleInstalled('pos') && auth.hasPermission('pos.read'));
  const count = ref<number | null>(null);

  watch(
    [recordId, available],
    async () => {
      count.value = null;
      if (!available.value || !recordId.value) return;
      try {
        count.value = (kind === 'product' ? await posApi.getProductOrders(recordId.value) : await posApi.getContactOrders(recordId.value)).count;
      } catch {
        count.value = null;
      }
    },
    { immediate: true },
  );

  return computed<SmartButtonItem[]>(() => {
    if (!available.value || !recordId.value) return [];
    const key = kind === 'product' ? 'productId' : 'customerId';
    const query = `${key}=${recordId.value}`;
    return [
      {
        id: `pos-orders-${kind}-${recordId.value}`,
        icon: 'mdi-storefront-outline',
        label: 'POS Orders',
        count: count.value,
        module: 'pos',
        permission: 'pos.read',
        onClick: async () => {
          if (count.value === 1) {
            const page = await posApi.getOrders({ [key]: recordId.value, limit: 1 }).catch(() => null);
            const only = page?.items[0];
            if (only) return nav.openOrder(only);
          }
          nav.open(`/pos/orders?${query}`, 'POS Orders', 'mdi-storefront-outline', 'orders', query);
        },
      },
    ];
  });
}
