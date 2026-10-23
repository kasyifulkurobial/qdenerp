<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockBalanceRowDto, StockReportGroupBy } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();

/** Products page defaults to per-product stock; Reporting defaults to per-warehouse. */
/** Opened from a product's "Stok di Tangan" Smart Button: show where that product is stocked. */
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
  { id: 'product', label: 'Per produk', icon: 'mdi-package-variant-closed' },
  { id: 'warehouse', label: 'Per gudang', icon: 'mdi-warehouse' },
  { id: 'location', label: 'Per lokasi', icon: 'mdi-map-marker-radius-outline' },
];
const warehouseItems = computed(() => [
  { value: null, title: 'Semua gudang' },
  ...(warehouses.data.value ?? []).map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
]);

const columns = computed<DataTableColumn[]>(() => {
  const qty: DataTableColumn[] = [
    { key: 'onHand', label: 'Stok di tangan', width: '150px' },
    { key: 'reserved', label: 'Dicadangkan', width: '130px' },
    { key: 'available', label: 'Tersedia', width: '130px' },
  ];
  if (groupBy.value === 'warehouse') {
    return [{ key: 'warehouseCode', label: 'Gudang', width: '160px' }, { key: 'productName', label: 'Produk' }, ...qty];
  }
  if (groupBy.value === 'location') {
    return [{ key: 'locationCode', label: 'Lokasi', width: '220px' }, { key: 'productName', label: 'Produk' }, ...qty];
  }
  return [{ key: 'productName', label: 'Produk' }, { key: 'productSku', label: 'SKU', width: '150px' }, ...qty];
});

function openRow(row: StockBalanceRowDto) {
  if (groupBy.value === 'warehouse' && row.warehouseId && !row.productId) {
    workspace.openTab({ moduleId: 'inventory', viewId: 'warehouse', recordId: row.warehouseId, title: row.warehouseCode ?? 'Gudang', icon: 'mdi-warehouse', path: `/inventory/warehouses/${row.warehouseId}` });
    router.push(`/inventory/warehouses/${row.warehouseId}`);
  } else if (row.productId) {
    const query: Record<string, string> = { productId: row.productId };
    if (row.locationId) query.locationId = row.locationId;
    else if (row.warehouseId) query.warehouseId = row.warehouseId;
    workspace.openTab({ moduleId: 'inventory', viewId: 'movements', title: 'Stock Movements', icon: 'mdi-history', path: '/inventory/movements' });
    router.push({ path: '/inventory/movements', query });
  }
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      :title="route.meta.stockGroupBy === 'product' ? 'Stok Produk' : 'Laporan Stok'"
      subtitle="Saldo dihitung langsung dari mutasi yang diposting pada lokasi internal dan transit."
    />

    <FilterToolbar v-model="groupBy" :options="groupOptions" class="mb-4">
      <template #append>
        <v-select v-model="warehouseId" :items="warehouseItems" density="compact" variant="outlined" hide-details class="wh-select" aria-label="Filter gudang" />
        <SearchField v-model="search" placeholder="Cari nama produk atau SKU…" />
      </template>
    </FilterToolbar>

    <div v-if="productId" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Hanya menampilkan satu produk</span>
      <button type="button" class="link-clear" @click="clearProduct">Hapus filter</button>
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
      empty-title="Belum ada stok"
      empty-description="Stok muncul setelah penerimaan atau penyesuaian divalidasi."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openRow"
    >
      <template #cell:productName="{ item }"><span class="strong">{{ item.productName }}</span></template>
      <template #cell:productSku="{ item }"><span class="muted">{{ item.productSku || '—' }}</span></template>
      <template #cell:warehouseCode="{ item }"><span class="strong">{{ item.warehouseCode || 'Tanpa gudang' }}</span></template>
      <template #cell:locationCode="{ item }"><span class="strong">{{ item.locationCode }}</span></template>
      <template #cell:onHand="{ item }">
        <span class="num">{{ formatQty(item.onHand) }}</span> <span v-if="item.baseUomSymbol" class="muted">{{ item.baseUomSymbol }}</span>
      </template>
      <template #cell:reserved="{ item }"><span class="num">{{ formatQty(item.reserved) }}</span></template>
      <template #cell:available="{ item }"><span class="num strong">{{ formatQty(item.available) }}</span></template>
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
