<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PosOrderListItemDto, PosOrderStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { posApi, type PosOrderQuery } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { ORDER_STATUS_META, formatDateTime, formatIdr } from '@/features/pos/pos.meta';

const route = useRoute();
const router = useRouter();
const nav = usePosNavigation();

const initial = route.query.status as PosOrderStatus | undefined;
const filter = ref<'all' | PosOrderStatus>(initial && initial in ORDER_STATUS_META ? initial : 'all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const link = computed(() => ({
  sessionId: (route.query.sessionId as string) || undefined,
  customerId: (route.query.customerId as string) || undefined,
  productId: (route.query.productId as string) || undefined,
  registerId: (route.query.registerId as string) || undefined,
}));
const hasLink = computed(() => Object.values(link.value).some(Boolean));

const query = computed<PosOrderQuery>(() => ({
  status: filter.value === 'all' ? undefined : filter.value,
  search: search.value.trim() || undefined,
  ...link.value,
  page: page.value,
  limit: limit.value,
}));
const list = useRequest(() => posApi.getOrders(query.value));
watch([filter, search], () => (page.value = 1));
watch(query, () => list.run(), { immediate: true, deep: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  ...(Object.keys(ORDER_STATUS_META) as PosOrderStatus[]).map((s) => ({ id: s, label: ORDER_STATUS_META[s].label })),
];
const columns: DataTableColumn[] = [
  { key: 'orderNumber', label: 'Nomor', width: '170px' },
  { key: 'completedAt', label: 'Waktu (WIB)', width: '170px' },
  { key: 'registerName', label: 'Kasir' },
  { key: 'cashierName', label: 'Petugas', width: '160px' },
  { key: 'customerName', label: 'Pelanggan', width: '180px' },
  { key: 'totalAmount', label: 'Total', width: '150px' },
  { key: 'status', label: 'Status', width: '170px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Transaksi POS" subtitle="Penjualan kasir. Transaksi selesai sudah mengurangi stok dan dijurnal; koreksi dilakukan dengan retur." />

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Cari nomor transaksi atau pelanggan…" />
      </template>
    </FilterToolbar>
    <div v-if="hasLink" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Menampilkan transaksi yang terhubung dengan catatan terpilih</span>
      <a href="#" class="link" @click.prevent="router.replace({ path: route.path })">Hapus filter</a>
    </div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-receipt-text-outline"
      empty-title="Belum ada transaksi"
      empty-description="Transaksi muncul setelah kasir menyelesaikan pembayaran di layar kasir."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: PosOrderListItemDto) => nav.openOrder(row)"
    >
      <template #cell:orderNumber="{ item }"><span class="wp-code">{{ item.orderNumber ?? 'Belum selesai' }}</span></template>
      <template #cell:completedAt="{ item }">{{ formatDateTime(item.completedAt ?? item.createdAt) }}</template>
      <template #cell:registerName="{ item }">{{ item.registerName }} <span class="wp-muted">· {{ item.sessionNumber }}</span></template>
      <template #cell:cashierName="{ item }"><span class="wp-muted">{{ item.cashierName ?? '—' }}</span></template>
      <template #cell:customerName="{ item }"><span class="wp-muted">{{ item.customerName ?? 'Umum' }}</span></template>
      <template #cell:totalAmount="{ item }">
        <span class="wp-num">{{ formatIdr(item.totalAmount) }}</span>
        <div v-if="Number(item.refundedAmount)" class="wp-muted wp-num">retur −{{ formatIdr(item.refundedAmount) }}</div>
      </template>
      <template #cell:status="{ item }"><ToneChip :tone="ORDER_STATUS_META[item.status as PosOrderStatus]" /></template>
    </DataTable>
  </div>
</template>

<style scoped>
.link-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}
</style>
