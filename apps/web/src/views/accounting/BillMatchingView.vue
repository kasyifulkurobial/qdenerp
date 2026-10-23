<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { BillMatchClass, BillMatchDto, BillMatchLineDto, PurchaseOrderMatchDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { MATCH_CLASS_META, PO_MATCH_META, formatDate, formatIdr } from '@/features/accounting/accounting.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const invoicingNav = useInvoicingNavigation();
const canApprove = computed(() => auth.hasPermission('accounting.reconcile'));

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
    poError.value = err instanceof Error ? err.message : 'Gagal memuat pencocokan pesanan';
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
    selectError.value = err instanceof Error ? err.message : 'Gagal memuat pencocokan tagihan';
  }
}

const rows = computed(() => (purchaseOrderId ? poBills.value : list.data.value?.items ?? []));
const filters: FilterOption[] = [
  { id: 'DRAFT', label: 'Draf (sebelum posting)' },
  { id: 'POSTED', label: 'Diposting' },
  { id: 'all', label: 'Semua' },
];
const billColumns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Tagihan', width: '160px' },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'purchaseOrderNumber', label: 'PO', width: '150px' },
  { key: 'overall', label: 'Hasil', width: '170px' },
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
    actionError.value = err instanceof Error ? err.message : 'Gagal menyetujui pengecualian';
  } finally {
    busy.value = false;
    approving.value = null;
  }
}

function openInvoice(b: BillMatchDto) {
  invoicingNav.openInvoice({ id: b.invoiceId, documentNumber: b.documentNumber, documentType: 'VENDOR_BILL' });
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Pencocokan Tagihan"
      subtitle="Pencocokan tiga arah: pesanan pembelian, penerimaan barang, dan tagihan vendor. Selisih di luar toleransi memblokir posting sampai disetujui."
    />

    <template v-if="purchaseOrderId">
      <v-alert v-if="poError" type="error" variant="tonal" density="compact" class="mb-4">{{ poError }}</v-alert>
      <section v-if="poSummary" class="wp-card mb-4">
        <div class="head-row">
          <h2 class="wp-section-title mb-0">Ringkasan pesanan</h2>
          <ToneChip :tone="PO_MATCH_META[poSummary.status]" />
          <v-spacer />
          <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-shopping-outline" @click="router.push(`/purchase/orders/${purchaseOrderId}`)">Buka PO</v-btn>
        </div>
        <div class="wp-table-scroll mt-3">
          <table class="wp-table">
            <thead><tr><th>Produk</th><th class="wp-num">Dipesan</th><th class="wp-num">Diterima</th><th class="wp-num">Ditagih (diposting)</th></tr></thead>
            <tbody>
              <tr v-for="l in poSummary.lines" :key="l.purchaseOrderLineId">
                <td>{{ l.productName }}</td>
                <td class="wp-num">{{ qty(l.ordered) }}</td>
                <td class="wp-num">{{ l.received === null ? 'Jasa' : qty(l.received) }}</td>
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
      <section aria-label="Tagihan vendor">
        <DataTable
          :columns="billColumns"
          :rows="rows"
          :loading="purchaseOrderId ? poLoading : list.loading.value"
          :total="purchaseOrderId ? rows.length : list.data.value?.total ?? 0"
          :page="page"
          :limit="limit"
          :hide-pagination="Boolean(purchaseOrderId)"
          empty-icon="mdi-compare-horizontal"
          empty-title="Tidak ada tagihan"
          empty-description="Tagihan vendor dari pesanan pembelian akan muncul di sini untuk dicocokkan sebelum posting."
          @update:page="page = $event"
          @update:limit="limit = $event"
          @row-click="(b: BillMatchDto) => openBill(b.invoiceId)"
        >
          <template #cell:documentNumber="{ item }">
            <span class="wp-code" :class="{ current: selected?.invoiceId === item.invoiceId }">{{ item.documentNumber ?? 'Draf' }}</span>
          </template>
          <template #cell:purchaseOrderNumber="{ item }"><span class="wp-muted">{{ item.purchaseOrderNumber ?? 'Tanpa PO' }}</span></template>
          <template #cell:overall="{ item }">
            <ToneChip :tone="MATCH_CLASS_META[item.overall as BillMatchClass]" />
            <div v-if="item.blockingCount" class="blocked">{{ item.blockingCount }} baris memblokir</div>
          </template>
        </DataTable>
      </section>

      <section class="wp-card" aria-label="Detail pencocokan">
        <v-alert v-if="selectError" type="error" variant="tonal" density="compact" class="mb-3">{{ selectError }}</v-alert>
        <EmptyState v-if="!selected" icon="mdi-gesture-tap" title="Pilih tagihan" description="Pilih tagihan untuk membandingkan kuantitas dan harga per baris dengan PO dan penerimaan barang." />
        <template v-else>
          <div class="head-row">
            <div>
              <h2 class="wp-section-title mb-1">{{ selected.documentNumber ?? 'Draf tagihan' }}, {{ selected.vendorName }}</h2>
              <p class="wp-hint">{{ selected.purchaseOrderNumber ? `PO ${selected.purchaseOrderNumber}` : 'Tidak terhubung ke PO' }}, {{ selected.status === 'POSTED' ? 'Dinilai sesuai kondisi saat diposting' : 'Dinilai dengan penerimaan dan tagihan terkini' }}</p>
            </div>
            <ToneChip :tone="MATCH_CLASS_META[selected.overall]" />
          </div>
          <div class="wp-toolbar mt-2">
            <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-file-document-arrow-right-outline" @click="openInvoice(selected)">Buka tagihan</v-btn>
          </div>

          <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="my-3" closable @click:close="actionError = null">{{ actionError }}</v-alert>
          <v-alert v-if="selected.status === 'DRAFT' && selected.blockingCount > 0" type="warning" variant="tonal" density="compact" class="my-3">
            {{ selected.blockingCount }} baris memblokir posting. Perbaiki tagihan (kuantitas/harga) atau setujui pengecualian dengan alasan yang jelas.
          </v-alert>

          <div class="wp-table-scroll mt-3">
            <table class="wp-table lines">
              <thead>
                <tr>
                  <th>Produk</th>
                  <th class="wp-num">Dipesan</th>
                  <th class="wp-num">Diterima</th>
                  <th class="wp-num">Ditagih lain</th>
                  <th class="wp-num">Tagihan ini</th>
                  <th class="wp-num">Harga PO</th>
                  <th class="wp-num">Harga tagihan</th>
                  <th>Hasil</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="l in selected.lines" :key="l.invoiceLineId">
                  <tr>
                    <td><span class="wp-strong">{{ l.productName }}</span> <span class="wp-muted">{{ l.uomName ?? '' }}</span></td>
                    <td class="wp-num">{{ qty(l.orderedQuantity) }}</td>
                    <td class="wp-num">{{ l.receivedQuantity === null ? 'Jasa' : qty(l.receivedQuantity) }}</td>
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
                        Disetujui {{ l.approval.approvedByName ?? '' }} pada {{ formatDate(l.approval.createdAt) }}: “{{ l.approval.reason }}”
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
                        Setujui pengecualian
                      </v-btn>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <p class="wp-hint mt-3">Persetujuan terikat pada kuantitas, harga, dan penerimaan saat ini. Jika salah satunya berubah, baris perlu disetujui ulang.</p>
        </template>
      </section>
    </div>

    <ConfirmDialog
      :model-value="approving !== null"
      title="Setujui pengecualian?"
      :message="approving ? `${approving.productName}: ${MATCH_CLASS_META[approving.classification].label}. Persetujuan dicatat di jejak audit dengan nama Anda.` : ''"
      confirm-text="Setujui"
      icon="mdi-check-circle-outline"
      :loading="busy"
      @update:model-value="(v: boolean) => !v && (approving = null)"
      @confirm="approve"
    >
      <v-textarea v-model="reason" label="Alasan persetujuan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 5 ? 'Minimal 5 karakter' : ''" persistent-hint />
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
