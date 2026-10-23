<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PaymentListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { METHOD_LABELS, formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInvoicingNavigation();

const filter = ref<'all' | 'INBOUND' | 'OUTBOUND' | 'CANCELLED'>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);
const link = computed(() => ({ partnerId: (route.query.partnerId as string) || undefined, invoiceId: (route.query.invoiceId as string) || undefined }));
const hasLink = computed(() => Boolean(link.value.partnerId || link.value.invoiceId));

const list = useRequest(() =>
  invoicingApi.getPayments({
    ...(filter.value === 'INBOUND' || filter.value === 'OUTBOUND' ? { direction: filter.value } : {}),
    ...(filter.value === 'CANCELLED' ? { status: 'CANCELLED' } : {}),
    ...link.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  }),
);
watch([filter, search, link], () => (page.value = 1));
watch([filter, search, link, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'INBOUND', label: 'Masuk', icon: 'mdi-arrow-down' },
  { id: 'OUTBOUND', label: 'Keluar', icon: 'mdi-arrow-up' },
  { id: 'CANCELLED', label: 'Dibatalkan' },
];
const columns: DataTableColumn[] = [
  { key: 'paymentNumber', label: 'Nomor', width: '170px' },
  { key: 'paymentDate', label: 'Tanggal', width: '120px' },
  { key: 'partnerName', label: 'Mitra' },
  { key: 'journalCode', label: 'Jurnal', width: '90px' },
  { key: 'method', label: 'Metode', width: '130px' },
  { key: 'reference', label: 'Referensi', width: '170px' },
  { key: 'amount', label: 'Nominal', width: '160px' },
  { key: 'status', label: 'Status', width: '150px' },
];
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader title="Pembayaran" subtitle="Pembayaran tercatat langsung diposting ke jurnal kas/bank. Status rekonsiliasi bank belum tersedia.">
      <template #actions>
        <v-btn
          v-if="auth.hasPermission('invoicing.payments.register')"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="nav.open('/invoicing/payments/new', 'Pembayaran Baru', 'mdi-cash-plus', 'payment-new')"
        >
          Pembayaran Baru
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Cari nomor, mitra, atau referensi…" />
      </template>
    </FilterToolbar>
    <div v-if="hasLink" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Menampilkan pembayaran yang terhubung</span>
      <button type="button" class="link-clear" @click="router.replace({ path: route.path })">Hapus filter</button>
    </div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-cash-multiple"
      empty-title="Belum ada pembayaran"
      empty-description="Catat pembayaran dari halaman faktur atau tagihan yang sudah diposting."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(p: PaymentListItemDto) => nav.openPayment(p)"
    >
      <template #cell:paymentNumber="{ item }"><span class="doc">{{ item.paymentNumber }}</span></template>
      <template #cell:paymentDate="{ item }">{{ formatDate(item.paymentDate) }}</template>
      <template #cell:method="{ item }">{{ METHOD_LABELS[item.method as keyof typeof METHOD_LABELS] }}</template>
      <template #cell:reference="{ item }"><span class="muted">{{ item.reference || '—' }}</span></template>
      <template #cell:amount="{ item }">
        <span class="num" :class="item.direction === 'INBOUND' ? 'in' : 'out'">{{ item.direction === 'INBOUND' ? '+' : '−' }} {{ formatIdr(item.amount) }}</span>
      </template>
      <template #cell:status="{ item }">
        <span class="chip" :class="item.status === 'POSTED' ? 'posted' : 'cancelled'">{{ item.status === 'POSTED' ? 'Tercatat' : 'Dibatalkan' }}</span>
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

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.num {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.in {
  color: var(--erp-status-success);
}

.out {
  color: var(--erp-text-primary);
}

.chip {
  padding: 3px 10px;
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  font-weight: 600;
}

.posted {
  color: var(--erp-status-info);
  background-color: var(--erp-status-info-bg);
}

.cancelled {
  color: var(--erp-status-error);
  background-color: var(--erp-status-error-bg);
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
