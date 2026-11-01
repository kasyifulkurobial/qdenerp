<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { StockLocationDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { LOCATION_TYPE_LABELS } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const nav = useInventoryNavigation();

const scope = ref<'owned' | 'virtual' | 'all'>('owned');
const warehouseId = ref<string | null>((route.query.warehouseId as string) || null);
const search = ref('');
const page = ref(1);
const limit = ref(50);

const warehouses = useRequest(() => inventoryApi.getWarehouses(true));
const list = useRequest(() =>
  inventoryApi.getLocations({ warehouseId: warehouseId.value ?? undefined, search: search.value.trim() || undefined, includeInactive: scope.value === 'all' }),
);
onMounted(() => warehouses.run());
watch([warehouseId, search, scope], () => {
  page.value = 1;
  list.run();
}, { immediate: true });

const options: FilterOption[] = [
  { id: 'owned', label: 'Internal and transit' },
  { id: 'virtual', label: 'Virtual locations' },
  { id: 'all', label: 'All, including archived' },
];

const rows = computed(() => {
  const all = list.data.value ?? [];
  const byId = new Map(all.map((l) => [l.id, l]));
  const depth = (l: StockLocationDto): number => {
    let d = 0;
    let parent = l.parentId ? byId.get(l.parentId) : undefined;
    while (parent && d < 10) {
      d++;
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return d;
  };
  return all
    .filter((l) => (scope.value === 'owned' ? !l.isSystem : scope.value === 'virtual' ? l.isSystem : true))
    .map((l) => ({ ...l, depth: depth(l) }));
});
const pageRows = computed(() => rows.value.slice((page.value - 1) * limit.value, page.value * limit.value));

const warehouseOptions = computed(() => [
  { value: null, title: 'All warehouses' },
  ...(warehouses.data.value ?? []).map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
]);

const columns: DataTableColumn[] = [
  { key: 'code', label: 'Location code' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type', width: '170px' },
  { key: 'warehouseCode', label: 'Warehouse', width: '120px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));
const openNew = () => nav.open('/inventory/locations/new', 'New location', 'mdi-plus-box-outline', 'location-new');
function openRow(l: StockLocationDto) {
  if (l.isSystem || !canManage.value) return;
  nav.open(`/inventory/locations/${l.id}/edit`, l.code, 'mdi-map-marker-outline', 'location-edit', l.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Locations" subtitle="Company stock is counted from internal and transit locations. Virtual locations are only the other side of a move.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openNew">New location</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="scope" :options="options" class="mb-4">
      <template #append>
        <v-select v-model="warehouseId" :items="warehouseOptions" density="compact" variant="outlined" hide-details class="wh-select" aria-label="Filter by warehouse" />
        <SearchField v-model="search" placeholder="Search location code or name…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="list.loading.value"
      :total="rows.length"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      empty-icon="mdi-map-marker-radius-outline"
      empty-title="No locations"
      empty-description="The main stock location is created with each warehouse. Add shelves or areas as sub-locations."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openRow"
    >
      <template #cell:code="{ item }">
        <span class="code" :style="{ paddingLeft: `${item.depth * 20}px` }">
          <v-icon v-if="item.depth > 0" icon="mdi-subdirectory-arrow-right" size="14" class="branch" />
          {{ item.code }}
        </span>
      </template>
      <template #cell:type="{ item }">
        <span :class="{ muted: item.isSystem }">{{ LOCATION_TYPE_LABELS[item.type as keyof typeof LOCATION_TYPE_LABELS] }}</span>
      </template>
      <template #cell:warehouseCode="{ item }">{{ item.warehouseCode || '—' }}</template>
      <template #cell:isActive="{ item }">{{ item.isActive ? 'Active' : 'Archived' }}</template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.wh-select {
  width: 220px;
  flex: none;
}

.code {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}

.branch {
  color: var(--erp-text-muted);
}

.muted {
  color: var(--erp-text-secondary);
}
</style>
