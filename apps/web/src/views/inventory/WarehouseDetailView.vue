<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { StockBalanceRowDto, StockLocationDto, WarehouseDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { LOCATION_TYPE_LABELS, formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();

const warehouse = ref<WarehouseDto | null>(null);
const locations = ref<StockLocationDto[]>([]);
const stock = ref<StockBalanceRowDto[]>([]);
const stockTotal = ref(0);
const stockPage = ref(1);
const movementCount = ref<number | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  const id = route.params.id as string;
  loading.value = true;
  error.value = null;
  try {
    const [w, l] = await Promise.all([inventoryApi.getWarehouse(id), inventoryApi.getLocations({ warehouseId: id, includeInactive: true })]);
    warehouse.value = w;
    locations.value = l;
    workspace.updateTabTitle(`inventory:warehouse:${w.id}`, w.code);
    void loadMovementCount(w.id);
    await loadStock();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the warehouse';
  } finally {
    loading.value = false;
  }
}

async function loadStock() {
  if (!warehouse.value || !auth.hasPermission('inventory.reports.read')) return;
  const res = await inventoryApi.getStock({ groupBy: 'location', warehouseId: warehouse.value.id, page: stockPage.value, limit: 20 });
  stock.value = res.items;
  stockTotal.value = res.total;
}

async function loadMovementCount(id: string) {
  movementCount.value = null;
  try {
    movementCount.value = (await inventoryApi.getMovements({ warehouseId: id, limit: 1 })).total;
  } catch {
    movementCount.value = null;
  }
}

watch(() => route.params.id, (id) => id && route.name === 'inventory-warehouse-detail' && load(), { immediate: true });
watch(stockPage, loadStock);

const smartButtons = computed<SmartButtonItem[]>(() =>
  warehouse.value
    ? [
        {
          id: `wh-moves-${warehouse.value.id}`,
          icon: 'mdi-history',
          label: 'Stock Moves',
          count: movementCount.value,
          to: { path: '/inventory/movements', query: { warehouseId: warehouse.value.id } },
          module: 'inventory',
        },
        {
          id: `wh-locs-${warehouse.value.id}`,
          icon: 'mdi-map-marker-radius-outline',
          label: 'Locations',
          count: locations.value.length,
          to: { path: '/inventory/locations', query: { warehouseId: warehouse.value.id } },
          module: 'inventory',
        },
      ]
    : [],
);

const locationColumns: DataTableColumn[] = [
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type', width: '140px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];
const stockColumns: DataTableColumn[] = [
  { key: 'locationCode', label: 'Location', width: '200px' },
  { key: 'productName', label: 'Product' },
  { key: 'onHand', label: 'On hand', width: '130px' },
  { key: 'reserved', label: 'Reserved', width: '130px' },
  { key: 'available', label: 'Available', width: '130px' },
];

const ARCHIVED_TONE = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };

const actions = computed<RecordAction[]>(() => {
  const w = warehouse.value;
  if (!w || !auth.hasPermission('inventory.warehouses.manage')) return [];
  return [
    {
      id: 'edit',
      label: 'Edit',
      icon: 'mdi-pencil-outline',
      onClick: () => nav.open(`/inventory/warehouses/${w.id}/edit`, `Edit ${w.code}`, 'mdi-pencil-outline', 'warehouse-edit', w.id),
    },
  ];
});
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !warehouse" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !warehouse" icon="mdi-alert-circle-outline" title="The warehouse could not be loaded" :description="error" />

    <template v-else-if="warehouse">
      <RecordHeader
        :title="warehouse.name"
        :subtitle="`Code ${warehouse.code}`"
        :status="warehouse.isActive ? null : ARCHIVED_TONE"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <section class="doc-card mb-4">
        <dl class="facts">
          <div><dt>Main stock location</dt><dd>{{ warehouse.stockLocationCode || '—' }}</dd></div>
          <div><dt>Address</dt><dd>{{ warehouse.address || '—' }}</dd></div>
          <div>
            <dt>Incoming shipments</dt>
            <dd>
              {{
                warehouse.receptionSteps === 'three_steps'
                  ? 'Receive, Quality Control, then Store (3 steps)'
                  : warehouse.receptionSteps === 'two_steps'
                  ? 'Receive then Store (2 steps)'
                  : 'Receive and Store (1 step)'
              }}
              <span v-if="warehouse.inputLocationCode" class="text-caption text-medium-emphasis ms-1">({{ warehouse.inputLocationCode }})</span>
            </dd>
          </div>
          <div>
            <dt>Outgoing shipments</dt>
            <dd>
              {{
                warehouse.deliverySteps === 'pick_pack_ship'
                  ? 'Pick, Pack, then Deliver (3 steps)'
                  : warehouse.deliverySteps === 'pick_ship'
                  ? 'Pick then Deliver (2 steps)'
                  : 'Deliver (1 step)'
              }}
              <span v-if="warehouse.outputLocationCode" class="text-caption text-medium-emphasis ms-1">({{ warehouse.outputLocationCode }})</span>
            </dd>
          </div>
        </dl>
      </section>

      <h2 class="section-title">Locations</h2>
      <DataTable :columns="locationColumns" :rows="locations" hide-pagination :clickable-rows="false" class="mb-6" empty-title="No locations yet">
        <template #cell:code="{ item }"><span class="code">{{ item.code }}</span></template>
        <template #cell:type="{ item }">{{ LOCATION_TYPE_LABELS[item.type as keyof typeof LOCATION_TYPE_LABELS] }}</template>
        <template #cell:isActive="{ item }">{{ item.isActive ? 'Active' : 'Archived' }}</template>
      </DataTable>

      <template v-if="auth.hasPermission('inventory.reports.read')">
        <h2 class="section-title">Stock in this warehouse</h2>
        <DataTable
          :columns="stockColumns"
          :rows="stock"
          :total="stockTotal"
          :page="stockPage"
          :limit="20"
          :clickable-rows="false"
          empty-icon="mdi-package-variant"
          empty-title="No stock yet"
          empty-description="Stock increases once a receipt or inventory adjustment into this warehouse is validated."
          @update:page="stockPage = $event"
        >
          <template #cell:locationCode="{ item }"><span class="code">{{ item.locationCode }}</span></template>
          <template #cell:onHand="{ item }"><span class="num">{{ formatQty(item.onHand) }}</span> <span class="uom">{{ item.baseUomSymbol }}</span></template>
          <template #cell:reserved="{ item }"><span class="num">{{ formatQty(item.reserved) }}</span></template>
          <template #cell:available="{ item }"><span class="num strong">{{ formatQty(item.available) }}</span></template>
        </DataTable>
      </template>
    </template>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.doc-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.facts dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.facts dd {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-primary);
  white-space: pre-line;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.code {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.uom {
  font-size: 12px;
  color: var(--erp-text-muted);
}

a:focus-visible,
button:focus-visible,
.router-link:focus-visible {
  outline: 2px solid var(--erp-primary, #1664C0);
  outline-offset: 2px;
}
</style>
