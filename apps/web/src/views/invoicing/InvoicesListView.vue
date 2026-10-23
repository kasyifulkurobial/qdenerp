<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { InvoiceListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import InvoiceStateChips from '@/features/invoicing/components/InvoiceStateChips.vue';
import { invoicingApi, type DocumentGroup, type InvoiceQuery } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { DOCUMENT_META, formatDate, formatIdr, isOverdue } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInvoicingNavigation();

const group = computed(() => (route.meta.documentGroup as DocumentGroup) ?? 'customer');
type Filter = 'all' | 'DRAFT' | 'NOT_PAID' | 'PARTIAL' | 'PAID' | 'CANCELLED' | 'DP';
const filter = ref<Filter>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const link = computed(() => ({
  partnerId: (route.query.partnerId as string) || undefined,
  salesOrderId: (route.query.salesOrderId as string) || undefined,
  purchaseOrderId: (route.query.purchaseOrderId as string) || undefined,
  originInvoiceId: (route.query.originInvoiceId as string) || undefined,
  downPayment: route.query.downPayment === 'true' ? true : undefined,
}));
const hasLink = computed(() => Object.values(link.value).some((v) => v !== undefined));

const query = computed<InvoiceQuery>(() => {
  const f = filter.value;
  return {
    group: group.value,
    ...(f === 'DRAFT' || f === 'CANCELLED' ? { status: f } : {}),
    ...(f === 'NOT_PAID' || f === 'PARTIAL' || f === 'PAID' ? { paymentState: f } : {}),
    ...(f === 'DP' ? { downPayment: true } : {}),
    ...link.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  };
});
const list = useRequest(() => invoicingApi.getInvoices(query.value));
watch([filter, search, link], () => (page.value = 1));
watch(query, () => list.run(), { immediate: true, deep: true });

const filters = computed<FilterOption[]>(() => [
  { id: 'all', label: 'Semua' },
  { id: 'DRAFT', label: 'Draf' },
  { id: 'NOT_PAID', label: 'Belum dibayar' },
  { id: 'PARTIAL', label: 'Sebagian' },
  { id: 'PAID', label: 'Lunas' },
  ...(group.value === 'customer' ? [{ id: 'DP', label: 'Uang muka' }] : []),
  { id: 'CANCELLED', label: 'Dibatalkan' },
]);

const titles: Record<DocumentGroup, { title: string; subtitle: string }> = {
  customer: { title: 'Faktur Pelanggan', subtitle: 'Faktur penjualan dan uang muka. Draf tidak berdampak ke jurnal sampai diposting.' },
  vendor: { title: 'Tagihan Vendor', subtitle: 'Tagihan pembelian dari vendor, terpisah dari nomor referensi vendor.' },
  credit: { title: 'Nota Kredit', subtitle: 'Koreksi atas faktur dan tagihan yang sudah diposting. Dibuat dari dokumen asalnya.' },
};

const canCreate = computed(() => auth.hasPermission('invoicing.create') && group.value !== 'credit');
const columns = computed<DataTableColumn[]>(() => [
  { key: 'documentNumber', label: 'Nomor', width: '170px' },
  { key: 'partnerName', label: group.value === 'vendor' ? 'Vendor' : 'Mitra' },
  ...(group.value === 'vendor' ? [{ key: 'vendorReference', label: 'Ref. Vendor', width: '150px' }] : []),
  { key: 'invoiceDate', label: 'Tanggal', width: '120px' },
  { key: 'dueDate', label: 'Jatuh Tempo', width: '120px' },
  { key: 'originDocumentNumber', label: 'Sumber', width: '150px' },
  { key: 'totalAmount', label: 'Total', width: '150px' },
  { key: 'amountDue', label: 'Sisa', width: '150px' },
  { key: 'status', label: 'Status', width: '150px' },
]);

function clearLink() {
  router.replace({ path: route.path });
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader :title="titles[group].title" :subtitle="titles[group].subtitle">
      <template #actions>
        <v-btn
          v-if="canCreate"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="nav.newInvoice(group === 'vendor' ? 'VENDOR_BILL' : 'CUSTOMER_INVOICE')"
        >
          {{ group === 'vendor' ? 'Tagihan Baru' : 'Faktur Baru' }}
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Cari nomor, mitra, referensi, atau SO/PO…" />
      </template>
    </FilterToolbar>
    <div v-if="hasLink" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Menampilkan dokumen yang terhubung dengan catatan terpilih</span>
      <button type="button" class="link-clear" @click="clearLink">Hapus filter</button>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :empty-icon="group === 'vendor' ? DOCUMENT_META.VENDOR_BILL.icon : DOCUMENT_META.CUSTOMER_INVOICE.icon"
      empty-title="Belum ada dokumen"
      :empty-description="group === 'credit' ? 'Nota kredit dibuat dari halaman faktur atau tagihan yang sudah diposting.' : 'Buat dokumen manual atau tagih langsung dari pesanan yang sudah dikonfirmasi.'"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: InvoiceListItemDto) => nav.openInvoice(row)"
    >
      <template #cell:documentNumber="{ item }">
        <span class="doc">{{ item.documentNumber ?? 'Draf' }}</span>
        <span v-if="item.isDownPayment" class="tag">Uang muka</span>
      </template>
      <template #cell:vendorReference="{ item }"><span class="muted">{{ item.vendorReference || '—' }}</span></template>
      <template #cell:invoiceDate="{ item }">{{ formatDate(item.invoiceDate) }}</template>
      <template #cell:dueDate="{ item }">
        <span :class="{ overdue: isOverdue(item.dueDate, item.amountDue) }">{{ formatDate(item.dueDate) }}</span>
      </template>
      <template #cell:originDocumentNumber="{ item }"><span class="muted">{{ item.originDocumentNumber || '—' }}</span></template>
      <template #cell:totalAmount="{ item }"><span class="num">{{ formatIdr(item.totalAmount) }}</span></template>
      <template #cell:amountDue="{ item }"><span class="num strong">{{ item.status === 'POSTED' ? formatIdr(item.amountDue) : '—' }}</span></template>
      <template #cell:status="{ item }">
        <InvoiceStateChips :status="item.status" :payment-state="item.paymentState" :overdue="isOverdue(item.dueDate, item.amountDue)" />
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.doc {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tag {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-primary-active);
  background-color: var(--erp-primary-soft);
  padding: 2px 6px;
  border-radius: var(--erp-radius-sm);
}

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.num {
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.overdue {
  color: var(--erp-status-error);
  font-weight: 600;
}

.link-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.link-clear {
  background: none;
  border: none;
  padding: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-primary-hover);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.link-clear:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
