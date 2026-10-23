import { computed, ref, watch, type Ref } from 'vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { posApi } from '../api/pos.service';
import { usePosNavigation } from './usePosNavigation';

/** "POS Orders" Smart Button on a product or contact, with a real count; inert when POS is not installed. */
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
        label: 'Transaksi POS',
        count: count.value,
        module: 'pos',
        permission: 'pos.read',
        disabled: count.value === 0,
        disabledTooltip: 'Belum ada transaksi POS',
        onClick: () => nav.open(`/pos/orders?${query}`, 'Transaksi POS terkait', 'mdi-storefront-outline', 'orders', query),
      },
    ];
  });
}
