<script setup lang="ts">
import { onMounted } from 'vue';
import type { PriceListDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { retailApi } from '@/features/retail/retail.service';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const open = useTabNavigation('retail');
const list = useRequest(() => retailApi.getPriceLists());
onMounted(() => list.run());

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Price list' },
  { key: 'registerName', label: 'Applies to', width: '200px' },
  { key: 'priority', label: 'Priority', width: '100px' },
  { key: 'period', label: 'Period', width: '240px' },
  { key: 'itemCount', label: 'Lines', width: '90px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];
const openList = (l: PriceListDto) => open(`/retail/price-lists/${l.id}`, l.name, 'mdi-tag-multiple-outline', 'price-list', l.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Price Lists" subtitle="Applied automatically by Point of Sale. Order: register-specific lists first, then the highest priority; within a list, product lines win over template lines. Without a match, the master price applies.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('retail.pricelists.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/retail/price-lists/new', 'New price list', 'mdi-plus-box-outline', 'price-list-new')">New price list</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination empty-icon="mdi-tag-multiple-outline" empty-title="No price lists yet" empty-description="Without a price list, Point of Sale charges the product's master sales price." @row-click="openList">
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:registerName="{ item }"><span class="wp-muted">{{ item.registerName ?? 'All registers' }}</span></template>
      <template #cell:priority="{ item }"><span class="wp-num">{{ item.priority }}</span></template>
      <template #cell:period="{ item }"><span class="wp-muted">{{ item.startDate || item.endDate ? `${formatDate(item.startDate) } – ${formatDate(item.endDate)}` : 'No time limit' }}</span></template>
      <template #cell:itemCount="{ item }"><span class="wp-num">{{ item.itemCount }}</span></template>
      <template #cell:isActive="{ item }"><span :class="item.isActive ? 'wp-ok' : 'wp-muted'">{{ item.isActive ? 'Active' : 'Inactive' }}</span></template>
    </DataTable>
  </div>
</template>
