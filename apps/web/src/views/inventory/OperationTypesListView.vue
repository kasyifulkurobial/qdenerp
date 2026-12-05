<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { OperationTypeConfigDto, StockOperationType } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { OPERATION_TYPE_META } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const nav = useInventoryNavigation();

const scope = ref<'active' | 'all'>('active');
const warehouseId = ref<string | null>((route.query.warehouseId as string) || null);
const typeFilter = ref<StockOperationType | 'all'>('all');
const search = ref('');
const page = ref(1);
const limit = ref(50);

const warehouses = useRequest(() => inventoryApi.getWarehouses(true));
const list = useRequest(() =>
  inventoryApi.getOperationTypes({
    warehouseId: warehouseId.value ?? undefined,
    type: typeFilter.value === 'all' ? undefined : typeFilter.value,
    search: search.value.trim() || undefined,
    includeInactive: scope.value === 'all' ? true : undefined,
  }),
);

onMounted(() => warehouses.run());

watch([warehouseId, typeFilter, search, scope], () => {
  page.value = 1;
  list.run();
}, { immediate: true });

const scopeOptions: FilterOption[] = [
  { id: 'active', label: 'Active types' },
  { id: 'all', label: 'All, including archived' },
];

const warehouseOptions = computed(() => [
  { value: null, title: 'All warehouses' },
  ...(warehouses.data.value ?? []).map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
]);

const typeOptions = [
  { value: 'all', title: 'All types' },
  { value: 'RECEIPT', title: 'Receipt' },
  { value: 'DELIVERY', title: 'Delivery' },
  { value: 'INTERNAL_TRANSFER', title: 'Internal Transfer' },
  { value: 'ADJUSTMENT', title: 'Adjustment' },
];

const BACKORDER_LABELS: Record<string, string> = {
  ASK: 'Ask User',
  ALWAYS: 'Always Create',
  NEVER: 'Never Create',
};

const RESERVATION_LABELS: Record<string, string> = {
  AT_CONFIRM: 'At Confirmation',
  MANUAL: 'Manually',
  BY_DATE: 'Before Scheduled Date',
};

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Operation Type' },
  { key: 'type', label: 'Type', width: '160px' },
  { key: 'sequencePrefix', label: 'Prefix', width: '120px' },
  { key: 'warehouseCode', label: 'Warehouse', width: '120px' },
  { key: 'route', label: 'Default Route' },
  { key: 'createBackorder', label: 'Backorder Policy', width: '140px' },
  { key: 'showOnDashboard', label: 'Dashboard', width: '100px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];

const rows = computed(() => list.data.value ?? []);
const pageRows = computed(() => rows.value.slice((page.value - 1) * limit.value, page.value * limit.value));

const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));

function openNew() {
  nav.open('/inventory/operation-types/new', 'New Operation Type', 'mdi-plus-box-outline', 'operation-type-new');
}

function openRow(item: OperationTypeConfigDto) {
  if (!canManage.value) return;
  nav.open(`/inventory/operation-types/${item.id}/edit`, item.name, 'mdi-cog-outline', 'operation-type-edit', item.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Operation Types"
      subtitle="Define picking and adjustment behaviors, default locations, sequence prefixes, and kanban visibility."
    >
      <template #actions>
        <v-btn
          v-if="canManage"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="openNew"
        >
          New operation type
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="scope" :options="scopeOptions" class="mb-4">
      <template #append>
        <v-select
          v-model="warehouseId"
          :items="warehouseOptions"
          density="compact"
          variant="outlined"
          hide-details
          class="wh-select"
          aria-label="Filter by warehouse"
        />
        <v-select
          v-model="typeFilter"
          :items="typeOptions"
          density="compact"
          variant="outlined"
          hide-details
          class="type-select"
          aria-label="Filter by operation type"
        />
        <SearchField v-model="search" placeholder="Search operation type or prefix…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ list.error.value }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="list.loading.value"
      :total="rows.length"
      :page="page"
      :limit="limit"
      empty-icon="mdi-cog-transfer-outline"
      empty-title="No operation types found"
      empty-description="Operation types are initialized automatically per warehouse, or you can create custom types."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openRow"
    >
      <template #cell:name="{ item }">
        <span class="font-weight-medium">{{ item.name }}</span>
      </template>

      <template #cell:type="{ item }">
        <v-chip
          size="small"
          color="primary"
          variant="tonal"
          class="text-capitalize"
        >
          <v-icon :icon="OPERATION_TYPE_META[item.type as StockOperationType]?.icon" size="14" class="mr-1" />
          {{ OPERATION_TYPE_META[item.type as StockOperationType]?.singular ?? item.type }}
        </v-chip>
      </template>

      <template #cell:sequencePrefix="{ item }">
        <span class="font-mono text-body-2 font-weight-bold">{{ item.sequencePrefix }}</span>
      </template>

      <template #cell:warehouseCode="{ item }">
        <span>{{ item.warehouseCode || '—' }}</span>
      </template>

      <template #cell:route="{ item }">
        <span class="text-caption text-medium-emphasis">
          {{ item.defaultSourceLocationCode || 'Any' }} → {{ item.defaultDestinationLocationCode || 'Any' }}
        </span>
      </template>

      <template #cell:createBackorder="{ item }">
        <span class="text-body-2">{{ BACKORDER_LABELS[item.createBackorder] || item.createBackorder }}</span>
      </template>

      <template #cell:showOnDashboard="{ item }">
        <v-icon
          :icon="item.showOnDashboard ? 'mdi-check-circle' : 'mdi-minus-circle-outline'"
          :color="item.showOnDashboard ? 'success' : 'grey'"
          size="18"
        />
      </template>

      <template #cell:isActive="{ item }">
        <v-chip size="x-small" :color="item.isActive ? 'success' : 'default'" variant="tonal">
          {{ item.isActive ? 'Active' : 'Archived' }}
        </v-chip>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}
.wh-select {
  max-width: 200px;
}
.type-select {
  max-width: 170px;
}
.font-mono {
  font-family: monospace;
}
</style>
