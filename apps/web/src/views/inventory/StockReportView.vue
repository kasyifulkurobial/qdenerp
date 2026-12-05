<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockBalanceRowDto, StockReportGroupBy } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInventoryNavigation();
const { openProduct } = useMasterDataNavigation();
const canAdjust = computed(() => auth.hasPermission('inventory.adjustments.manage'));

/** Products page defaults to per-product stock; Reporting defaults to per-warehouse. */
/** Opened from a product's "On Hand" Smart Button: show where that product is stocked. */
const productId = ref<string | null>((route.query.productId as string) || null);
const groupBy = ref<StockReportGroupBy>(productId.value ? 'location' : ((route.meta.stockGroupBy as StockReportGroupBy) ?? 'product'));
const warehouseId = ref<string | null>(null);
const search = ref('');
const page = ref(1);
const limit = ref(50);

const warehouses = useRequest(() => inventoryApi.getWarehouses(true));
const report = useRequest(() =>
  inventoryApi.getStock({
    groupBy: groupBy.value,
    warehouseId: warehouseId.value ?? undefined,
    productId: productId.value ?? undefined,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  }),
);
onMounted(() => warehouses.run());
watch([groupBy, warehouseId, search, productId], () => (page.value = 1));
watch([groupBy, warehouseId, search, productId, page, limit], () => report.run(), { immediate: true });

function clearProduct() {
  productId.value = null;
  router.replace({ path: route.path });
}

const groupOptions: FilterOption[] = [
  { id: 'product', label: 'By product', icon: 'mdi-package-variant-closed' },
  { id: 'warehouse', label: 'By warehouse', icon: 'mdi-warehouse' },
  { id: 'location', label: 'By location', icon: 'mdi-map-marker-radius-outline' },
];
const warehouseItems = computed(() => [
  { value: null, title: 'All warehouses' },
  ...(warehouses.data.value ?? []).map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
]);

const columns = computed<DataTableColumn[]>(() => {
  const qty: DataTableColumn[] = [
    { key: 'onHand', label: 'On hand', width: '130px' },
    { key: 'reserved', label: 'Reserved', width: '110px' },
    { key: 'available', label: 'Available', width: '110px' },
    { key: 'incoming', label: 'Incoming', width: '110px' },
    { key: 'outgoing', label: 'Outgoing', width: '110px' },
    { key: 'forecasted', label: 'Forecasted', width: '120px' },
  ];
  if (groupBy.value === 'warehouse') {
    return [{ key: 'warehouseCode', label: 'Warehouse', width: '150px' }, { key: 'productName', label: 'Product' }, ...qty];
  }
  if (groupBy.value === 'location') {
    return [{ key: 'locationCode', label: 'Location', width: '200px' }, { key: 'productName', label: 'Product' }, ...qty];
  }
  return [{ key: 'productName', label: 'Product' }, { key: 'productSku', label: 'SKU', width: '140px' }, ...qty];
});

function adjustStock(row: StockBalanceRowDto) {
  const params = new URLSearchParams({ type: 'ADJUSTMENT' });
  if (row.locationId) params.set('locationId', row.locationId);
  if (row.productId) params.set('productId', row.productId);
  nav.open(`/inventory/operations/new?${params.toString()}`, 'New inventory adjustment', 'mdi-scale-balance', 'operation-new-ADJUSTMENT');
}

function openRow(row: StockBalanceRowDto) {
  if (groupBy.value === 'warehouse' && row.warehouseId && !row.productId) {
    nav.openWarehouse({ id: row.warehouseId, code: row.warehouseCode ?? 'Warehouse' });
  } else if (row.productId) {
    const query: Record<string, string> = { productId: row.productId };
    if (row.locationId) query.locationId = row.locationId;
    else if (row.warehouseId) query.warehouseId = row.warehouseId;
    const qs = new URLSearchParams(query).toString();
    nav.open(`/inventory/movements?${qs}`, 'Stock Moves', 'mdi-history', 'movements', qs);
  }
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      :title="route.meta.stockGroupBy === 'product' ? 'Stock on Hand' : 'Stock Report'"
      subtitle="Balances are calculated directly from the moves posted to internal and transit locations."
    />

    <FilterToolbar v-model="groupBy" :options="groupOptions" class="mb-4">
      <template #append>
        <v-select v-model="warehouseId" :items="warehouseItems" density="compact" variant="outlined" hide-details class="wh-select" aria-label="Filter by warehouse" />
        <SearchField v-model="search" placeholder="Search product name or SKU…" />
      </template>
    </FilterToolbar>

    <div v-if="productId" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Showing one product only</span>
      <button type="button" class="link-clear" @click="clearProduct">Clear filter</button>
    </div>
    <v-alert v-if="report.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ report.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="report.data.value?.items ?? []"
      :loading="report.loading.value"
      :total="report.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-package-variant"
      empty-title="No stock yet"
      empty-description="Stock appears once a receipt or inventory adjustment is validated."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openRow"
    >
      <template #cell:productName="{ item }">
        <div class="d-flex align-center gap-1">
          <button
            v-if="item.productId"
            type="button"
            class="link-btn strong"
            @click.stop="openProduct(item.productId, item.productName)"
          >
            {{ item.productName }}
          </button>
          <span v-else class="strong">{{ item.productName }}</span>
          <v-tooltip v-if="item.productId" text="Open master product" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                icon="mdi-arrow-top-right"
                variant="text"
                size="x-small"
                color="primary"
                class="product-link-btn"
                aria-label="Open master product"
                @click.stop="openProduct(item.productId, item.productName)"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
      <template #cell:productSku="{ item }"><span class="muted">{{ item.productSku || '—' }}</span></template>
      <template #cell:warehouseCode="{ item }"><span class="strong">{{ item.warehouseCode || 'No warehouse' }}</span></template>
      <template #cell:locationCode="{ item }"><span class="strong">{{ item.locationCode }}</span></template>
      <template #cell:onHand="{ item }">
        <span class="num">{{ formatQty(item.onHand) }}</span> <span v-if="item.baseUomSymbol" class="muted">{{ item.baseUomSymbol }}</span>
      </template>
      <template #cell:reserved="{ item }"><span class="num">{{ formatQty(item.reserved) }}</span></template>
      <template #cell:available="{ item }"><span class="num strong">{{ formatQty(item.available) }}</span></template>
      <template #cell:incoming="{ item }"><span class="num text-primary">{{ formatQty(item.incoming ?? '0') }}</span></template>
      <template #cell:outgoing="{ item }"><span class="num muted">{{ formatQty(item.outgoing ?? '0') }}</span></template>
      <template #cell:forecasted="{ item }">
        <span class="num strong" :class="{ 'text-error': Number(item.forecasted ?? item.onHand) < 0 }">{{ formatQty(item.forecasted ?? item.onHand) }}</span>
      </template>
      <template v-if="groupBy === 'location' && canAdjust" #actions="{ item }">
        <v-btn
          v-if="item.locationId && item.productId"
          size="x-small"
          variant="tonal"
          color="primary"
          class="text-none"
          @click.stop="adjustStock(item)"
        >
          Adjust
        </v-btn>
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
  width: 220px;
  flex: none;
}

.link-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.link-clear {
  background: none;
  border: none;
  padding: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-primary-hover);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.link-clear:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-muted);
}
</style>
