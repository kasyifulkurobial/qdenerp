<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { BillMatchClass, BillMatchDto, BillMatchLineDto, PurchaseOrderMatchDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { MATCH_CLASS_META, PO_MATCH_META, formatDate, formatIdr } from '@/features/accounting/accounting.meta';

const route = useRoute();
const openPurchase = useTabNavigation('purchase');
const auth = useAuthStore();
const invoicingNav = useInvoicingNavigation();
const canApprove = computed(() => auth.hasPermission('accounting.matching.approve'));

const purchaseOrderId = route.query.purchaseOrderId as string | undefined;
const filter = ref<'DRAFT' | 'POSTED' | 'all'>('DRAFT');
const page = ref(1);
const limit = ref(20);
const selected = ref<BillMatchDto | null>(null);
const selectError = ref<string | null>(null);

// Either all bills of the company (paged) or the bills of one purchase order
const list = useRequest(() => accountingApi.getMatchingBills({ status: filter.value === 'all' ? undefined : filter.value, page: page.value, limit: limit.value }));
const poSummary = ref<PurchaseOrderMatchDto | null>(null);
const poBills = ref<BillMatchDto[]>([]);
const poLoading = ref(false);
const poError = ref<string | null>(null);

async function loadPurchaseOrder() {
  poLoading.value = true;
  poError.value = null;
  try {
    poSummary.value = await accountingApi.getPurchaseOrderMatch(purchaseOrderId!);
    poBills.value = await Promise.all(poSummary.value.bills.map((b) => accountingApi.getBillMatch(b.invoiceId)));
  } catch (err) {
    poError.value = err instanceof Error ? err.message : 'The purchase order matching could not be loaded';
  } finally {
    poLoading.value = false;
  }
}

async function reload() {
  if (purchaseOrderId) await loadPurchaseOrder();
  else await list.run();
}

watch(filter, () => (page.value = 1));
watch([filter, page, limit], () => !purchaseOrderId && list.run());

onMounted(async () => {
  await reload();
  const billId = route.query.bill as string | undefined;
  if (billId) await openBill(billId);
});

async function openBill(id: string) {
  selectError.value = null;
  try {
    selected.value = await accountingApi.getBillMatch(id);
  } catch (err) {
    selectError.value = err instanceof Error ? err.message : 'The bill matching could not be loaded';
  }
}

const rows = computed(() => (purchaseOrderId ? poBills.value : list.data.value?.items ?? []));
const filters: FilterOption[] = [
  { id: 'DRAFT', label: 'Draft (before posting)' },
  { id: 'POSTED', label: 'Posted' },
  { id: 'all', label: 'All' },
];
const billColumns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Bill', width: '160px' },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'purchaseOrderNumber', label: 'PO', width: '150px' },
  { key: 'overall', label: 'Result', width: '170px' },
];

const qty = (v: string | null) => (v === null ? '—' : Number(v).toLocaleString('id-ID'));

// Approval of one exception line, bound server-side to the current quantities and prices
const approving = ref<BillMatchLineDto | null>(null);
const reason = ref('');
const busy = ref(false);
const actionError = ref<string | null>(null);
async function approve() {
  if (!approving.value || reason.value.trim().length < 5) return;
  busy.value = true;
  actionError.value = null;
  try {
    selected.value = await accountingApi.approveMatch({ invoiceLineId: approving.value.invoiceLineId, reason: reason.value.trim() });
    reason.value = '';
    await reload();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The exception could not be approved';
  } finally {
    busy.value = false;
    approving.value = null;
  }
}

function openPurchaseOrder() {
  if (!purchaseOrderId) return;
  openPurchase(`/purchase/orders/${purchaseOrderId}`, poBills.value[0]?.purchaseOrderNumber ?? 'Purchase order', 'mdi-shopping-outline', 'order-detail', purchaseOrderId);
}

function openInvoice(b: BillMatchDto) {
  invoicingNav.openInvoice({ id: b.invoiceId, documentNumber: b.documentNumber, documentType: 'VENDOR_BILL' });
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Bill Matching"
      subtitle="Three-way matching of purchase order, receipt and vendor bill. Differences beyond the tolerance block posting until approved."
    />

    <template v-if="purchaseOrderId">
      <v-alert v-if="poError" type="error" variant="tonal" density="compact" class="mb-4">{{ poError }}</v-alert>
      <section v-if="poSummary" class="wp-card mb-4">
        <div class="head-row">
          <h2 class="wp-section-title mb-0">Purchase order summary</h2>
          <ToneChip :tone="PO_MATCH_META[poSummary.status]" />
          <v-spacer />
          <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-shopping-outline" @click="openPurchaseOrder">Open PO</v-btn>
        </div>
        <div class="wp-table-scroll mt-3">
          <table class="wp-table">
            <thead><tr><th>Product</th><th class="wp-num">Ordered</th><th class="wp-num">Received</th><th class="wp-num">Billed (posted)</th></tr></thead>
            <tbody>
              <tr v-for="l in poSummary.lines" :key="l.purchaseOrderLineId">
                <td>{{ l.productName }}</td>
                <td class="wp-num">{{ qty(l.ordered) }}</td>
                <td class="wp-num">{{ l.received === null ? 'Service' : qty(l.received) }}</td>
                <td class="wp-num">{{ qty(l.billed) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <FilterToolbar v-else v-model="filter" :options="filters" class="mb-4" />

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <div class="workspace">
      <section aria-label="Vendor bills">
        <DataTable
          :columns="billColumns"
          :rows="rows"
          :loading="purchaseOrderId ? poLoading : list.loading.value"
          :total="purchaseOrderId ? rows.length : list.data.value?.total ?? 0"
          :page="page"
          :limit="limit"
          :hide-pagination="Boolean(purchaseOrderId)"
          empty-icon="mdi-compare-horizontal"
          empty-title="No bills"
          empty-description="Vendor bills from purchase orders appear here to be matched before posting."
          @update:page="page = $event"
          @update:limit="limit = $event"
          @row-click="(b: BillMatchDto) => openBill(b.invoiceId)"
        >
          <template #cell:documentNumber="{ item }">
            <span class="wp-code" :class="{ current: selected?.invoiceId === item.invoiceId }">{{ item.documentNumber ?? 'Draft' }}</span>
          </template>
          <template #cell:purchaseOrderNumber="{ item }"><span class="wp-muted">{{ item.purchaseOrderNumber ?? 'No PO' }}</span></template>
          <template #cell:overall="{ item }">
            <ToneChip :tone="MATCH_CLASS_META[item.overall as BillMatchClass]" />
            <div v-if="item.blockingCount" class="blocked">{{ item.blockingCount }} blocking {{ item.blockingCount === 1 ? 'line' : 'lines' }}</div>
          </template>
        </DataTable>
      </section>

      <section class="wp-card" aria-label="Matching details">
        <v-alert v-if="selectError" type="error" variant="tonal" density="compact" class="mb-3">{{ selectError }}</v-alert>
        <EmptyState v-if="!selected" icon="mdi-gesture-tap" title="Select a bill" description="Select a bill to compare quantities and prices per line with the PO and the receipt." />
        <template v-else>
          <div class="head-row">
            <div>
              <h2 class="wp-section-title mb-1">{{ selected.documentNumber ?? 'Draft bill' }}, {{ selected.vendorName }}</h2>
              <p class="wp-hint">{{ selected.purchaseOrderNumber ? `PO ${selected.purchaseOrderNumber}` : 'Not linked to a PO' }}, {{ selected.status === 'POSTED' ? 'Checked as it was at posting' : 'Checked against current receipts and bills' }}</p>
            </div>
            <ToneChip :tone="MATCH_CLASS_META[selected.overall]" />
          </div>
          <div class="wp-toolbar mt-2">
            <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-file-document-arrow-right-outline" @click="openInvoice(selected)">Open bill</v-btn>
          </div>

          <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="my-3" closable @click:close="actionError = null">{{ actionError }}</v-alert>
          <v-alert v-if="selected.status === 'DRAFT' && selected.blockingCount > 0" type="warning" variant="tonal" density="compact" class="my-3">
            {{ selected.blockingCount }} {{ selected.blockingCount === 1 ? 'line blocks' : 'lines block' }} posting. Correct the bill (quantity or price) or approve an exception with a clear reason.
          </v-alert>

          <div class="wp-table-scroll mt-3">
            <table class="wp-table lines">
              <thead>
                <tr>
                  <th>Product</th>
                  <th class="wp-num">Ordered</th>
                  <th class="wp-num">Received</th>
                  <th class="wp-num">Billed elsewhere</th>
                  <th class="wp-num">This bill</th>
                  <th class="wp-num">PO price</th>
                  <th class="wp-num">Bill price</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="l in selected.lines" :key="l.invoiceLineId">
                  <tr>
                    <td><span class="wp-strong">{{ l.productName }}</span> <span class="wp-muted">{{ l.uomName ?? '' }}</span></td>
                    <td class="wp-num">{{ qty(l.orderedQuantity) }}</td>
                    <td class="wp-num">{{ l.receivedQuantity === null ? 'Service' : qty(l.receivedQuantity) }}</td>
                    <td class="wp-num">{{ qty(l.billedOtherQuantity) }}</td>
                    <td class="wp-num wp-strong">{{ qty(l.billQuantity) }}</td>
                    <td class="wp-num">{{ l.purchasePrice === null ? '—' : formatIdr(l.purchasePrice) }}</td>
                    <td class="wp-num" :class="{ 'wp-negative': l.classification === 'PRICE_MISMATCH' }">{{ formatIdr(l.billPrice) }}</td>
                    <td><ToneChip :tone="MATCH_CLASS_META[l.classification]" /></td>
                  </tr>
                  <tr v-if="l.reasons.length || l.approval || (l.blocking && !l.approved)" class="detail-row">
                    <td colspan="8">
                      <div v-for="r in l.reasons" :key="r" class="wp-muted">{{ r }}</div>
                      <div v-if="l.approval" class="approved">
                        Approved by {{ l.approval.approvedByName ?? '' }} on {{ formatDate(l.approval.createdAt) }}: “{{ l.approval.reason }}”
                      </div>
                      <v-btn
                        v-else-if="l.blocking && canApprove && selected.status === 'DRAFT'"
                        size="small"
                        variant="outlined"
                        color="primary"
                        class="text-none mt-1"
                        prepend-icon="mdi-check-circle-outline"
                        @click="approving = l"
                      >
                        Approve exception
                      </v-btn>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <p class="wp-hint mt-3">An approval is tied to the current quantities, prices and receipts. If any of them changes, the line needs a new approval.</p>
        </template>
      </section>
    </div>

    <ConfirmDialog
      :model-value="approving !== null"
      title="Approve this exception?"
      :message="approving ? `${approving.productName}: ${MATCH_CLASS_META[approving.classification].label}. The approval is recorded in the audit trail under your name.` : ''"
      confirm-text="Approve"
      icon="mdi-check-circle-outline"
      :loading="busy"
      @update:model-value="(v: boolean) => !v && (approving = null)"
      @confirm="approve"
    >
      <v-textarea v-model="reason" label="Reason for approval *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 5 ? 'At least 5 characters' : ''" persistent-hint />
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: minmax(320px, 2fr) minmax(400px, 3fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 1100px) {
  .workspace {
    grid-template-columns: 1fr;
  }
}

.head-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.head-row > div {
  flex: 1 1 auto;
}

.lines {
  min-width: 760px;
}

.detail-row td {
  border-top: none;
  padding-top: 0;
}

.approved {
  font-size: 12px;
  color: var(--erp-status-success);
}

.blocked {
  margin-top: 4px;
  font-size: 11px;
  color: var(--erp-status-error);
}

.current {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
