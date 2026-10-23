<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosPaymentDto, PosPaymentType, PosPaymentVerification } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { METHOD_TYPE_LABELS, VERIFICATION_META, formatDateTime, formatIdr } from '@/features/pos/pos.meta';

const route = useRoute();
const nav = usePosNavigation();
type Filter = 'all' | 'PENDING' | PosPaymentType;
const filter = ref<Filter>('all');
const page = ref(1);
const limit = ref(20);
const sessionId = computed(() => (route.query.sessionId as string) || undefined);

const list = useRequest(() =>
  posApi.getPayments({
    verificationStatus: filter.value === 'PENDING' ? 'PENDING' : undefined,
    methodType: filter.value !== 'all' && filter.value !== 'PENDING' ? filter.value : undefined,
    sessionId: sessionId.value,
    page: page.value,
    limit: limit.value,
  }),
);
watch(filter, () => (page.value = 1));
watch([filter, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'PENDING', label: 'Belum dikonfirmasi' },
  { id: 'CASH', label: 'Tunai' },
  { id: 'BANK_TRANSFER', label: 'Transfer' },
  { id: 'QRIS', label: 'QRIS' },
];
const columns: DataTableColumn[] = [
  { key: 'createdAt', label: 'Waktu (WIB)', width: '170px' },
  { key: 'orderNumber', label: 'Transaksi', width: '170px' },
  { key: 'methodName', label: 'Metode' },
  { key: 'reference', label: 'Referensi', width: '170px' },
  { key: 'amount', label: 'Nominal', width: '150px' },
  { key: 'verificationStatus', label: 'Konfirmasi', width: '220px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Pembayaran POS" subtitle="Nominal yang diterima per transaksi (tunai setelah kembalian). Transfer dan QRIS dikonfirmasi manual oleh kasir, bukan oleh bank." />
    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />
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
      empty-description="Pembayaran tercatat saat kasir menyelesaikan transaksi."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(p: PosPaymentDto) => nav.openOrder({ id: p.orderId, orderNumber: p.orderNumber })"
    >
      <template #cell:createdAt="{ item }">{{ formatDateTime(item.createdAt) }}</template>
      <template #cell:orderNumber="{ item }"><span class="wp-code">{{ item.orderNumber ?? 'Belum selesai' }}</span></template>
      <template #cell:methodName="{ item }">{{ item.methodName }} <span class="wp-muted">· {{ METHOD_TYPE_LABELS[item.methodType as PosPaymentType] }}</span></template>
      <template #cell:reference="{ item }"><span class="wp-muted">{{ item.reference ?? '—' }}</span></template>
      <template #cell:amount="{ item }"><span class="wp-num">{{ formatIdr(item.amount) }}</span></template>
      <template #cell:verificationStatus="{ item }">
        <ToneChip :tone="VERIFICATION_META[item.verificationStatus as PosPaymentVerification]" />
        <span v-if="item.verifiedByName && item.methodType !== 'CASH'" class="wp-muted"> {{ item.verifiedByName }}</span>
      </template>
    </DataTable>
  </div>
</template>
