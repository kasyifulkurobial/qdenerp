import { computed, ref, watch, type Ref } from 'vue';
import type { LinkedOperationsSummaryDto, ProductStockSummaryDto } from '@nusa-erp/core-manifest';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { inventoryApi } from '../api/inventory.service';
import { formatQty } from '../inventory.meta';
import { useInventoryNavigation } from './useInventoryNavigation';

function useInventoryAvailable() {
  const auth = useAuthStore();
  const registry = useModuleRegistryStore();
  return computed(() => registry.isModuleInstalled('inventory') && auth.hasPermission('inventory.read'));
}

/**
 * Delivery (Sales Order) or Receipt (Purchase Order) Smart Button with real linked-operation counts.
 * Inert when Inventory is not installed or the user cannot read inventory.
 */
export function useOrderStockButtons(kind: 'sales' | 'purchase', orderId: Ref<string | undefined>, orderStatus: Ref<string | undefined>) {
  const auth = useAuthStore();
  const available = useInventoryAvailable();
  const nav = useInventoryNavigation();
  const summary = ref<LinkedOperationsSummaryDto | null>(null);
  const loading = ref(false);
  const generating = ref(false);
  const error = ref<string | null>(null);

  const label = kind === 'sales' ? 'Delivery' : 'Receipt';
  const listPath = kind === 'sales' ? '/inventory/deliveries' : '/inventory/receipts';
  const linkKey = kind === 'sales' ? 'salesOrderId' : 'purchaseOrderId';

  async function refresh() {
    if (!available.value || !orderId.value) return;
    loading.value = true;
    try {
      summary.value = kind === 'sales'
        ? await inventoryApi.getSalesOrderOperations(orderId.value)
        : await inventoryApi.getPurchaseOrderOperations(orderId.value);
    } catch {
      summary.value = null;
    } finally {
      loading.value = false;
    }
  }

  watch([orderId, orderStatus, available], refresh, { immediate: true });

  function open() {
    const s = summary.value;
    if (s && s.count === 1) {
      nav.openOperation(s.operations[0]!);
      return;
    }
    const path = `${listPath}?${linkKey}=${orderId.value}`;
    nav.open(path, kind === 'sales' ? 'Deliveries' : 'Receipts', kind === 'sales' ? 'mdi-truck-delivery-outline' : 'mdi-tray-arrow-down', kind === 'sales' ? 'deliveries' : 'receipts', `${linkKey}=${orderId.value}`);
  }

  const buttons = computed<SmartButtonItem[]>(() => {
    if (!available.value || !orderId.value) return [];
    const s = summary.value;
    return [
      {
        id: `${kind}-stock-${orderId.value}`,
        icon: kind === 'sales' ? 'mdi-truck-delivery-outline' : 'mdi-tray-arrow-down',
        label: s && s.open > 0 ? `${label} (${s.open} open)` : label,
        count: s ? s.count : null,
        loading: loading.value,
        module: 'inventory',
        permission: 'inventory.read',
        onClick: open,
      },
    ];
  });

  /** A confirmed order without an open stock document can (re)generate one for its outstanding quantities. */
  const canGenerate = computed(
    () =>
      available.value &&
      orderStatus.value === 'CONFIRMED' &&
      summary.value !== null &&
      summary.value.open === 0 &&
      auth.hasPermission(kind === 'sales' ? 'inventory.deliveries.create' : 'inventory.receipts.create'),
  );

  async function generate() {
    if (!orderId.value) return;
    generating.value = true;
    error.value = null;
    try {
      const res = kind === 'sales'
        ? await inventoryApi.createDeliveryForSalesOrder(orderId.value)
        : await inventoryApi.createReceiptForPurchaseOrder(orderId.value);
      await refresh();
      if (res.operation) nav.openOperation(res.operation);
      else error.value = `There is no remaining quantity to ${kind === 'sales' ? 'deliver' : 'receive'}.`;
    } catch (err) {
      error.value = err instanceof Error ? err.message : `Could not create the ${label.toLowerCase()}`;
    } finally {
      generating.value = false;
    }
  }

  return { buttons, canGenerate, generate, generating, error, refresh, label };
}

/** On Hand / Reserved / Stock Movements Smart Buttons for a stockable product. */
export function useProductStockButtons(productId: Ref<string | undefined>, isGoods: Ref<boolean>) {
  const available = useInventoryAvailable();
  const nav = useInventoryNavigation();
  const summary = ref<ProductStockSummaryDto | null>(null);
  const loading = ref(false);

  watch(
    [productId, isGoods, available],
    async () => {
      summary.value = null;
      if (!available.value || !isGoods.value || !productId.value) return;
      loading.value = true;
      try {
        summary.value = await inventoryApi.getProductStockSummary(productId.value);
      } catch {
        summary.value = null;
      } finally {
        loading.value = false;
      }
    },
    { immediate: true },
  );

  return computed<SmartButtonItem[]>(() => {
    if (!available.value || !isGoods.value || !productId.value) return [];
    const s = summary.value;
    const id = productId.value;
    const items: SmartButtonItem[] = [
      {
        id: `stock-onhand-${id}`,
        icon: 'mdi-warehouse',
        label: 'On Hand',
        // No stock is nothing to open: the button hides (RecordSmartButtons hides a null count)
        count: s && Number(s.onHand) !== 0 ? `${formatQty(s.onHand)} ${s.baseUomSymbol}` : null,
        loading: loading.value,
        module: 'inventory',
        permission: 'inventory.reports.read',
        onClick: () => nav.open(`/inventory/products?productId=${id}`, 'Stock on Hand', 'mdi-warehouse', 'products', `productId=${id}`),
      },
    ];
    if (s && Number(s.reserved) > 0) {
      items.push({
        id: `stock-available-${id}`,
        icon: 'mdi-lock-outline',
        label: `Available (${formatQty(s.reserved)} reserved)`,
        count: `${formatQty(s.available)} ${s.baseUomSymbol}`,
        module: 'inventory',
        permission: 'inventory.read',
        onClick: () => nav.open(`/inventory/deliveries?productId=${id}&status=READY`, 'Reserved Deliveries', 'mdi-lock-outline', 'deliveries', `productId=${id}`),
      });
    }
    items.push({
      id: `stock-moves-${id}`,
      icon: 'mdi-history',
      label: 'Stock Moves',
      count: s ? s.movementCount : null,
      loading: loading.value,
      module: 'inventory',
      permission: 'inventory.read',
      onClick: () => nav.open(`/inventory/movements?productId=${id}`, 'Stock Moves', 'mdi-history', 'movements', `productId=${id}`),
    });
    return items;
  });
}
