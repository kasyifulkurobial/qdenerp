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
  { id: 'OPEN', label: 'Open' },
  { id: 'PAID', label: 'Paid' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];
const columns: DataTableColumn[] = [
  { key: 'orderNumber', label: 'Number', width: '170px' },
  { key: 'type', label: 'Type', width: '200px' },
  { key: 'createdAt', label: 'Opened (WIB)', width: '170px' },
  { key: 'registerName', label: 'Register' },
  { key: 'estimatedTotal', label: 'Estimated total', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
];
const openOrder = (o: RestaurantOrderListItemDto) => open(`/restaurant/orders/${o.id}`, o.orderNumber, 'mdi-receipt-text-outline', 'order', o.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Restaurant Orders" subtitle="Dine-in and takeaway. Payment is recorded in Point of Sale; the final total is calculated when the order is charged." />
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
      empty-title="No orders"
      empty-description="Open an order from the Tables page."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openOrder"
    >
      <template #cell:orderNumber="{ item }"><span class="wp-code">{{ item.orderNumber }}</span></template>
      <template #cell:type="{ item }">{{ item.type === 'DINE_IN' ? `Table ${item.tableName ?? '—'}, ${item.guestCount} guests` : `Takeaway${item.customerName ? `, ${item.customerName}` : ''}` }}</template>
      <template #cell:createdAt="{ item }">{{ formatDateTime(item.createdAt) }}</template>
      <template #cell:estimatedTotal="{ item }"><span class="wp-num">{{ formatIdr(item.estimatedTotal) }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="ORDER_STATUS[item.status as RestaurantOrderStatus]" /></template>
    </DataTable>
  </div>
</template>
