<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { OPERATION_TYPE_META, formatDate, formatQty } from '@/features/inventory/inventory.meta';

const router = useRouter();
const auth = useAuthStore();
const nav = useInventoryNavigation();
const overview = useRequest(() => inventoryApi.getOverview());
onMounted(() => overview.run());

const tiles = computed(() => {
  const d = overview.data.value;
  if (!d) return [];
  return [
    { label: 'Gudang aktif', value: d.warehouseCount, path: '/inventory/warehouses' },
    { label: 'Produk berstok', value: d.stockedProductCount, path: '/inventory/products' },
    { label: 'Penerimaan tertunda', value: d.pendingReceipts, path: OPERATION_TYPE_META.RECEIPT.listPath },
    { label: 'Pengiriman tertunda', value: d.pendingDeliveries, path: OPERATION_TYPE_META.DELIVERY.listPath },
    { label: 'Transfer tertunda', value: d.pendingTransfers, path: OPERATION_TYPE_META.INTERNAL_TRANSFER.listPath },
    { label: 'Penyesuaian tertunda', value: d.pendingAdjustments, path: OPERATION_TYPE_META.ADJUSTMENT.listPath },
  ];
});

const columns: DataTableColumn[] = [
  { key: 'effectiveAt', label: 'Waktu', width: '160px' },
  { key: 'operationNumber', label: 'Dokumen', width: '160px' },
  { key: 'productName', label: 'Produk' },
  { key: 'route', label: 'Dari → Ke' },
  { key: 'quantity', label: 'Kuantitas', width: '140px' },
];
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Ringkasan Inventori" subtitle="Semua angka dihitung dari mutasi stok yang telah diposting di perusahaan aktif." />

    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>

    <EmptyState
      v-if="overview.data.value && overview.data.value.warehouseCount === 0"
      icon="mdi-warehouse"
      title="Mulai dengan membuat gudang"
      description="Setiap gudang otomatis memiliki lokasi stok utama. Setelah itu, penerimaan dari pesanan pembelian dan pengiriman dari pesanan penjualan dapat diproses."
      :action-label="auth.hasPermission('inventory.warehouses.manage') ? 'Buat Gudang' : undefined"
      action-icon="mdi-plus"
      class="mb-4 empty-panel"
      @action="nav.open('/inventory/warehouses/new', 'Gudang Baru', 'mdi-plus-box-outline', 'warehouse-new')"
    />

    <div class="stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 6" :key="n" class="stat skeleton" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="stat" @click="router.push(tile.path)">
        <span class="stat-value">{{ tile.value }}</span>
        <span class="stat-label">{{ tile.label }}</span>
      </button>
    </div>

    <h2 class="section-title">Mutasi stok terbaru</h2>
    <DataTable
      :columns="columns"
      :rows="overview.data.value?.recentMovements ?? []"
      :loading="overview.loading.value"
      hide-pagination
      empty-icon="mdi-history"
      empty-title="Belum ada mutasi stok"
      empty-description="Mutasi muncul setelah penerimaan, pengiriman, transfer, atau penyesuaian divalidasi."
      @row-click="(m) => nav.openOperation({ id: m.operationId, documentNumber: m.operationNumber, type: m.operationType })"
    >
      <template #cell:effectiveAt="{ item }">{{ formatDate(item.effectiveAt, true) }}</template>
      <template #cell:operationNumber="{ item }"><span class="doc-number">{{ item.operationNumber }}</span></template>
      <template #cell:route="{ item }">
        <span class="route-cell">{{ item.sourceLocationCode }} → {{ item.destinationLocationCode }}</span>
      </template>
      <template #cell:quantity="{ item }">
        <span class="num">{{ formatQty(item.quantity) }}</span> <span class="uom">{{ item.uomSymbol }}</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.empty-panel {
  border: 1px solid var(--erp-border);
}

.stat-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 16px 20px;
  text-align: left;
  background: none;
  border: none;
  border-right: 1px solid var(--erp-divider);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.stat:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.stat:hover {
  background-color: var(--erp-hover);
}

.stat.skeleton {
  min-height: 70px;
  cursor: default;
}

.stat-value {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
  font-variant-numeric: tabular-nums;
}

.stat-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.doc-number {
  font-weight: 600;
}

.route-cell,
.uom {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.num {
  font-variant-numeric: tabular-nums;
}
</style>
