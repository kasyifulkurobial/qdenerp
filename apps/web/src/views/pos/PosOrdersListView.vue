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
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { ORDER_STATUS_META, formatDateTime, formatIdr } from '@/features/pos/pos.meta';

const route = useRoute();
const router = useRouter();
const nav = usePosNavigation();
const { openContact } = useMasterDataNavigation();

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
  { id: 'all', label: 'All' },
  ...(Object.keys(ORDER_STATUS_META) as PosOrderStatus[]).map((s) => ({ id: s, label: ORDER_STATUS_META[s].label })),
];
const columns: DataTableColumn[] = [
  { key: 'orderNumber', label: 'Number', width: '170px' },
  { key: 'completedAt', label: 'Time (WIB)', width: '170px' },
  { key: 'registerName', label: 'Register' },
  { key: 'cashierName', label: 'Cashier', width: '160px' },
  { key: 'customerName', label: 'Customer', width: '180px' },
  { key: 'totalAmount', label: 'Total', width: '150px' },
  { key: 'status', label: 'Status', width: '170px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="POS Orders" subtitle="Register sales. Completed orders have reduced stock and are posted; corrections are made with refunds." />

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search order number or customer…" />
      </template>
    </FilterToolbar>
    <div v-if="hasLink" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Showing orders linked to the selected record</span>
      <a href="#" class="link" @click.prevent="router.replace({ path: route.path })">Clear filter</a>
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
      empty-title="No orders yet"
      empty-description="Orders appear once a cashier completes a payment on the register screen."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: PosOrderListItemDto) => nav.openOrder(row)"
    >
      <template #cell:orderNumber="{ item }"><span class="wp-code">{{ item.orderNumber ?? 'Not completed' }}</span></template>
      <template #cell:completedAt="{ item }">{{ formatDateTime(item.completedAt ?? item.createdAt) }}</template>
      <template #cell:registerName="{ item }">{{ item.registerName }} <span class="wp-muted">· {{ item.sessionNumber }}</span></template>
      <template #cell:cashierName="{ item }"><span class="wp-muted">{{ item.cashierName ?? '—' }}</span></template>
      <template #cell:customerName="{ item }">
        <button
          v-if="item.customerId && item.customerName"
          type="button"
          class="link-btn"
          @click.stop="openContact(item.customerId, item.customerName)"
        >
          {{ item.customerName }}
        </button>
        <span v-else class="wp-muted">{{ item.customerName ?? 'Walk-in' }}</span>
      </template>
      <template #cell:totalAmount="{ item }">
        <span class="wp-num">{{ formatIdr(item.totalAmount) }}</span>
        <div v-if="Number(item.refundedAmount)" class="wp-muted wp-num">refunded −{{ formatIdr(item.refundedAmount) }}</div>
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
