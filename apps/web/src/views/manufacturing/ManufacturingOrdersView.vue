<script setup lang="ts">
import { ref, watch } from 'vue';
import type { MrpProductionListItemDto, MrpProductionStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useAuthStore } from '@/stores/auth';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { PRODUCTION_STATUS } from '@/features/manufacturing/manufacturing.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatDateTime, formatQty } from '@/features/pos/pos.meta';

const auth = useAuthStore();
const open = useTabNavigation('manufacturing');
const filter = ref<'all' | MrpProductionStatus>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);
const list = useRequest(() => manufacturingApi.getOrders({ status: filter.value === 'all' ? undefined : filter.value, search: search.value.trim() || undefined, page: page.value, limit: limit.value }));
watch([filter, search], () => (page.value = 1));
watch([filter, search, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'CONFIRMED', label: 'Confirmed' },
  { id: 'IN_PROGRESS', label: 'In progress' },
  { id: 'DONE', label: 'Done' },
  { id: 'CANCELLED', label: 'Cancelled' },
];
const columns: DataTableColumn[] = [
  { key: 'number', label: 'Reference', width: '170px' },
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Quantity', width: '150px' },
  { key: 'bomCode', label: 'Bill of materials', width: '170px' },
  { key: 'scheduledDate', label: 'Scheduled', width: '170px' },
  { key: 'totalCost', label: 'Cost', width: '140px' },
  { key: 'status', label: 'Status', width: '130px' },
];
const openOrder = (o: MrpProductionListItemDto) => open(`/manufacturing/orders/${o.id}`, o.number, 'mdi-clipboard-list-outline', 'order', o.id);
const newOrder = () => open('/manufacturing/orders/new', 'New order', 'mdi-plus-box-outline', 'order-new');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Manufacturing Orders" subtitle="Issue a production order from a recipe, consume the raw materials and put the finished goods into stock at their cost.">
      <template #actions><v-btn v-if="auth.hasPermission('manufacturing.orders.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="newOrder">New order</v-btn></template>
    </PageHeader>
    <div class="wp-toolbar mb-4">
      <SearchField v-model="search" placeholder="Search reference or product…" />
      <FilterToolbar v-model="filter" :options="filters" />
    </div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-factory"
      empty-title="No manufacturing orders"
      empty-description="Create a bill of materials first, then issue an order for it."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openOrder"
    >
      <template #cell:number="{ item }"><span class="wp-code">{{ item.number }}</span></template>
      <template #cell:productName="{ item }"><span class="wp-strong">{{ item.productName }}</span></template>
      <template #cell:quantity="{ item }">{{ formatQty(item.producedQuantity && Number(item.producedQuantity) > 0 && item.status === 'DONE' ? item.producedQuantity : item.quantity) }} {{ item.uomSymbol }}</template>
      <template #cell:scheduledDate="{ item }">{{ formatDateTime(item.scheduledDate) }}</template>
      <template #cell:totalCost="{ item }"><span class="wp-num">{{ Number(item.totalCost) ? formatIdr(item.totalCost) : '—' }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="PRODUCTION_STATUS[item.status as MrpProductionStatus]" /></template>
    </DataTable>
  </div>
</template>
