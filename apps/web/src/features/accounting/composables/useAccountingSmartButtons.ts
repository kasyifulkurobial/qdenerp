import { computed, ref, watch, type Ref } from 'vue';
import type { BillMatchDto, PurchaseOrderMatchDto } from '@nusa-erp/core-manifest';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { accountingApi } from '../api/accounting.service';
import { MATCH_CLASS_META, PO_MATCH_META } from '../accounting.meta';
import { useAccountingNavigation } from './useAccountingNavigation';

function useAccountingAvailable() {
  const auth = useAuthStore();
  const registry = useModuleRegistryStore();
  return computed(() => registry.isModuleInstalled('accounting') && auth.hasPermission('accounting.read'));
}

/** Three-way matching status of a purchase order (inert when Accounting is not installed). */
export function usePurchaseOrderMatchButtons(purchaseOrderId: Ref<string | undefined>, refreshKey: Ref<unknown>) {
  const available = useAccountingAvailable();
  const nav = useAccountingNavigation();
  const summary = ref<PurchaseOrderMatchDto | null>(null);
  const loading = ref(false);

  watch(
    [purchaseOrderId, refreshKey, available],
    async () => {
      summary.value = null;
      if (!available.value || !purchaseOrderId.value) return;
      loading.value = true;
      try {
        summary.value = await accountingApi.getPurchaseOrderMatch(purchaseOrderId.value);
      } catch {
        summary.value = null;
      } finally {
        loading.value = false;
      }
    },
    { immediate: true },
  );

  return computed<SmartButtonItem[]>(() => {
    if (!available.value || !purchaseOrderId.value) return [];
    const s = summary.value;
    const id = purchaseOrderId.value;
    return [
      {
        id: `po-match-${id}`,
        icon: 'mdi-compare-horizontal',
        label: s ? `Pencocokan: ${PO_MATCH_META[s.status].label}` : 'Pencocokan Tagihan',
        count: s ? s.bills.length : null,
        loading: loading.value,
        module: 'accounting',
        permission: 'accounting.read',
        disabled: s !== null && s.bills.length === 0,
        disabledTooltip: 'Belum ada tagihan vendor untuk pesanan ini',
        onClick: () =>
          s && s.bills.length === 1
            ? nav.openBillMatch(s.bills[0]!.invoiceId, s.bills[0]!.documentNumber ?? 'draf')
            : nav.open(`/accounting/matching?purchaseOrderId=${id}`, 'Pencocokan pesanan', 'mdi-compare-horizontal', 'matching', `purchaseOrderId=${id}`),
      },
    ];
  });
}

/** Matching status of one vendor bill. */
export function useBillMatchButtons(invoiceId: Ref<string | undefined>, isVendorBill: Ref<boolean>, refreshKey: Ref<unknown>) {
  const available = useAccountingAvailable();
  const nav = useAccountingNavigation();
  const match = ref<BillMatchDto | null>(null);

  watch(
    [invoiceId, isVendorBill, refreshKey, available],
    async () => {
      match.value = null;
      if (!available.value || !invoiceId.value || !isVendorBill.value) return;
      try {
        match.value = await accountingApi.getBillMatch(invoiceId.value);
      } catch {
        match.value = null;
      }
    },
    { immediate: true },
  );

  const buttons = computed<SmartButtonItem[]>(() => {
    if (!available.value || !invoiceId.value || !isVendorBill.value) return [];
    const m = match.value;
    return [
      {
        id: `bill-match-${invoiceId.value}`,
        icon: 'mdi-compare-horizontal',
        // Count = product lines checked; the label carries the outcome
        label: !m ? 'Pencocokan Tiga Arah' : m.blockingCount > 0 ? `Diblokir: ${m.blockingCount} baris` : `Pencocokan: ${MATCH_CLASS_META[m.overall].label}`,
        count: m ? m.lines.length : null,
        module: 'accounting',
        permission: 'accounting.read',
        onClick: () => nav.openBillMatch(invoiceId.value!, m?.documentNumber ?? 'draf'),
      },
    ];
  });

  return { buttons, match };
}
