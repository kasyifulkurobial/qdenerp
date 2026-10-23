<script setup lang="ts">
import { ref, watch } from 'vue';
import type { RestaurantOrderListItemDto, RestaurantOrderStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { ORDER_STATUS } from '@/features/restaurant/restaurant.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatDateTime } from '@/features/pos/pos.meta';

const open = useTabNavigation('restaurant');
const filter = ref<'all' | RestaurantOrderStatus>('OPEN');
const page = ref(1);
const limit = ref(20);
const list = useRequest(() => restaurantApi.getOrders({ status: filter.value === 'all' ? undefined : filter.value, page: page.value, limit: limit.value }));
watch(filter, () => (page.value = 1));
watch([filter, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'OPEN', label: 'Berjalan' },
  { id: 'PAID', label: 'Lunas' },
  { id: 'CANCELLED', label: 'Dibatalkan' },
  { id: 'all', label: 'Semua' },
];
const columns: DataTableColumn[] = [
  { key: 'orderNumber', label: 'Nomor', width: '170px' },
  { key: 'type', label: 'Jenis', width: '200px' },
  { key: 'createdAt', label: 'Dibuka (WIB)', width: '170px' },
  { key: 'registerName', label: 'Kasir' },
  { key: 'estimatedTotal', label: 'Perkiraan total', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
];
const openOrder = (o: RestaurantOrderListItemDto) => open(`/restaurant/orders/${o.id}`, o.orderNumber, 'mdi-receipt-text-outline', 'order', o.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Pesanan Restoran" subtitle="Makan di tempat dan bawa pulang. Pembayaran dicatat di POS; total final dihitung saat ditagih." />
    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-silverware-fork-knife"
      empty-title="Tidak ada pesanan"
      empty-description="Buka pesanan dari halaman Meja."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openOrder"
    >
      <template #cell:orderNumber="{ item }"><span class="wp-code">{{ item.orderNumber }}</span></template>
      <template #cell:type="{ item }">{{ item.type === 'DINE_IN' ? `Meja ${item.tableName ?? '—'}, ${item.guestCount} tamu` : `Bawa pulang${item.customerName ? `, ${item.customerName}` : ''}` }}</template>
      <template #cell:createdAt="{ item }">{{ formatDateTime(item.createdAt) }}</template>
      <template #cell:estimatedTotal="{ item }"><span class="wp-num">{{ formatIdr(item.estimatedTotal) }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="ORDER_STATUS[item.status as RestaurantOrderStatus]" /></template>
    </DataTable>
  </div>
</template>
