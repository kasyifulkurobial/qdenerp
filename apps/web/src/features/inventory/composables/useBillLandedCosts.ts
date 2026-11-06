import { computed, ref, watch, type Ref } from 'vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import type { RecordAction } from '@/components/common/RecordHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { landedCostsApi, type BillLandedCostStatus } from '../api/landed-costs.service';
import { useInventoryNavigation } from './useInventoryNavigation';

/**
 * Vendor bill -> landed costs (Odoo stock_landed_costs "Create Landed Costs" and the smart button).
 * Inert when Inventory is not installed or the user cannot read it.
 */
export function useBillLandedCosts(invoiceId: Ref<string | undefined>, isBill: Ref<boolean>, refreshKey: Ref<unknown>) {
  const auth = useAuthStore();
  const registry = useModuleRegistryStore();
  const nav = useInventoryNavigation();
  const status = ref<BillLandedCostStatus | null>(null);
  const busy = ref(false);
  const error = ref<string | null>(null);

  const available = computed(() => registry.isModuleInstalled('inventory') && auth.hasPermission('inventory.read'));

  watch(
    [invoiceId, isBill, refreshKey, available],
    async () => {
      status.value = null;
      if (!available.value || !invoiceId.value || !isBill.value) return;
      try {
        status.value = await landedCostsApi.billStatus(invoiceId.value);
      } catch {
        status.value = null;
      }
    },
    { immediate: true },
  );

  const open = (c: { id: string; documentNumber: string }) =>
    nav.open(`/inventory/landed-costs/${c.id}`, c.documentNumber, 'mdi-truck-cargo-container', 'landed-cost', c.id);

  const live = computed(() => (status.value?.landedCosts ?? []).filter((c) => c.status !== 'CANCELLED'));

  const buttons = computed<SmartButtonItem[]>(() => {
    if (live.value.length === 0) return [];
    return [
      {
        id: `lc-${invoiceId.value}`,
        icon: 'mdi-truck-cargo-container',
        label: 'Landed Costs',
        count: live.value.length,
        onClick: () => (live.value.length === 1 ? open(live.value[0]!) : nav.open('/inventory/landed-costs', 'Landed Costs', 'mdi-truck-cargo-container', 'landed-costs')),
      },
    ];
  });

  /** "Create Landed Costs": shown for a bill with landed cost lines and no landed cost yet. */
  const action = computed<RecordAction | null>(() => {
    if (!status.value || status.value.eligibleLineCount === 0 || live.value.length > 0) return null;
    if (!auth.hasPermission('inventory.landed-costs.manage')) return null;
    return {
      id: 'landed-costs',
      label: 'Create landed costs',
      icon: 'mdi-truck-cargo-container',
      loading: busy.value,
      onClick: async () => {
        if (!invoiceId.value) return;
        busy.value = true;
        error.value = null;
        try {
          open(await landedCostsApi.fromBill(invoiceId.value));
        } catch (e: any) {
          error.value = e?.message || 'The landed cost could not be created.';
        } finally {
          busy.value = false;
        }
      },
    };
  });

  return { buttons, action, error };
}
