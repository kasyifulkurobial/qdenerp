<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { StockBalanceRowDto, StockLocationDto, WarehouseDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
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
    await loadStock();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat gudang';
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

watch(() => route.params.id, (id) => id && route.name === 'inventory-warehouse-detail' && load(), { immediate: true });
watch(stockPage, loadStock);

const smartButtons = computed<SmartButtonItem[]>(() =>
  warehouse.value
    ? [
        {
          id: `wh-moves-${warehouse.value.id}`,
          icon: 'mdi-history',
          label: 'Mutasi Stok',
          count: 'Lihat',
          to: { path: '/inventory/movements', query: { warehouseId: warehouse.value.id } },
          module: 'inventory',
        },
        {
          id: `wh-locs-${warehouse.value.id}`,
          icon: 'mdi-map-marker-radius-outline',
          label: 'Lokasi',
          count: locations.value.length,
          to: { path: '/inventory/locations', query: { warehouseId: warehouse.value.id } },
          module: 'inventory',
        },
      ]
    : [],
);

const locationColumns: DataTableColumn[] = [
  { key: 'code', label: 'Kode' },
  { key: 'name', label: 'Nama' },
  { key: 'type', label: 'Tipe', width: '140px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];
const stockColumns: DataTableColumn[] = [
  { key: 'locationCode', label: 'Lokasi', width: '200px' },
  { key: 'productName', label: 'Produk' },
  { key: 'onHand', label: 'Stok', width: '130px' },
  { key: 'reserved', label: 'Dicadangkan', width: '130px' },
  { key: 'available', label: 'Tersedia', width: '130px' },
];
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !warehouse" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !warehouse" icon="mdi-alert-circle-outline" title="Gudang tidak dapat dimuat" :description="error" />

    <template v-else-if="warehouse">
      <PageHeader :title="warehouse.name" :subtitle="`Kode ${warehouse.code}${warehouse.isActive ? '' : ', Diarsipkan'}`">
        <template #actions>
          <v-btn
            v-if="auth.hasPermission('inventory.warehouses.manage')"
            variant="outlined"
            color="primary"
            class="text-none"
            prepend-icon="mdi-pencil-outline"
            @click="nav.open(`/inventory/warehouses/${warehouse.id}/edit`, `Edit ${warehouse.code}`, 'mdi-pencil-outline', 'warehouse-edit', warehouse.id)"
          >
            Ubah
          </v-btn>
        </template>
      </PageHeader>

      <section class="doc-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="facts">
          <div><dt>Lokasi stok utama</dt><dd>{{ warehouse.stockLocationCode || '—' }}</dd></div>
          <div><dt>Alamat</dt><dd>{{ warehouse.address || '—' }}</dd></div>
        </dl>
      </section>

      <h2 class="section-title">Lokasi</h2>
      <DataTable :columns="locationColumns" :rows="locations" hide-pagination :clickable-rows="false" class="mb-6" empty-title="Belum ada lokasi">
        <template #cell:code="{ item }"><span class="code">{{ item.code }}</span></template>
        <template #cell:type="{ item }">{{ LOCATION_TYPE_LABELS[item.type as keyof typeof LOCATION_TYPE_LABELS] }}</template>
        <template #cell:isActive="{ item }">{{ item.isActive ? 'Aktif' : 'Arsip' }}</template>
      </DataTable>

      <template v-if="auth.hasPermission('inventory.reports.read')">
        <h2 class="section-title">Stok di gudang ini</h2>
        <DataTable
          :columns="stockColumns"
          :rows="stock"
          :total="stockTotal"
          :page="stockPage"
          :limit="20"
          :clickable-rows="false"
          empty-icon="mdi-package-variant"
          empty-title="Belum ada stok"
          empty-description="Stok bertambah setelah penerimaan atau penyesuaian divalidasi ke lokasi gudang ini."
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
</style>
