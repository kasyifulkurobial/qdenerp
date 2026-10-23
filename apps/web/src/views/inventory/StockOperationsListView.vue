<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockOperationListItemDto, StockOperationStatus, StockOperationType } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import OperationStatusChip from '@/features/inventory/components/OperationStatusChip.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { OPERATION_TYPES, OPERATION_TYPE_META, STATUS_META, formatDate } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInventoryNavigation();

/** Fixed by the route for Receipts / Deliveries / Transfers / Adjustments; free on the Operations page. */
const routeType = computed(() => route.meta.operationType as StockOperationType | undefined);
const typeFilter = ref<StockOperationType | ''>('');
const effectiveType = computed(() => routeType.value ?? (typeFilter.value || undefined));

const viewMode = ref<ViewMode>('list');
const initialStatus = route.query.status as StockOperationStatus | undefined;
const status = ref<'all' | StockOperationStatus>(initialStatus && initialStatus in STATUS_META ? initialStatus : 'all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

// Links from Smart Buttons (Sales Order, Purchase Order, Product)
const linkFilter = computed(() => ({
  salesOrderId: (route.query.salesOrderId as string) || undefined,
  purchaseOrderId: (route.query.purchaseOrderId as string) || undefined,
  productId: (route.query.productId as string) || undefined,
}));
const hasLinkFilter = computed(() => Object.values(linkFilter.value).some(Boolean));

const list = useRequest(() =>
  inventoryApi.getOperations({
    type: effectiveType.value,
    status: status.value === 'all' ? undefined : status.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: viewMode.value === 'kanban' ? 100 : limit.value,
    ...linkFilter.value,
  }),
);

watch([effectiveType, status, search, linkFilter], () => (page.value = 1));
watch([effectiveType, status, search, page, limit, viewMode, linkFilter], () => list.run(), { immediate: true });

const statusOptions = computed<FilterOption[]>(() => [
  { id: 'all', label: 'Semua' },
  ...(['DRAFT', 'READY', 'DONE', 'CANCELLED'] as StockOperationStatus[]).map((s) => ({ id: s, label: STATUS_META[s].label })),
]);

const typeOptions = OPERATION_TYPES.map((t) => ({ value: t, title: OPERATION_TYPE_META[t].title }));

const title = computed(() => (routeType.value ? OPERATION_TYPE_META[routeType.value].title : 'Semua Operasi Stok'));
const subtitle = computed(() => {
  switch (routeType.value) {
    case 'RECEIPT':
      return 'Barang masuk dari pemasok. Stok bertambah hanya setelah penerimaan divalidasi.';
    case 'DELIVERY':
      return 'Barang keluar ke pelanggan. Ketersediaan stok diperiksa saat validasi.';
    case 'INTERNAL_TRANSFER':
      return 'Perpindahan stok antar lokasi internal tanpa mengubah total stok perusahaan.';
    case 'ADJUSTMENT':
      return 'Koreksi stok berdasarkan hitung fisik. Selisih dihitung oleh sistem saat diposting.';
    default:
      return 'Penerimaan, pengiriman, transfer, dan penyesuaian dalam satu daftar.';
  }
});

const creatableTypes = computed(() =>
  (routeType.value ? [routeType.value] : OPERATION_TYPES).filter((t) => auth.hasPermission(OPERATION_TYPE_META[t].createPermission)),
);

const columns = computed<DataTableColumn[]>(() => [
  { key: 'documentNumber', label: 'Dokumen', width: '170px' },
  ...(routeType.value ? [] : [{ key: 'type', label: 'Tipe', width: '150px' }]),
  { key: 'route', label: 'Asal → Tujuan' },
  { key: 'partnerName', label: 'Mitra' },
  { key: 'originDocumentNumber', label: 'Dokumen Sumber', width: '160px' },
  { key: 'scheduledDate', label: 'Jadwal', width: '130px' },
  { key: 'status', label: 'Status', width: '110px' },
]);

const kanbanColumns = computed(() =>
  (['DRAFT', 'READY', 'DONE', 'CANCELLED'] as StockOperationStatus[]).map((s) => ({
    status: s,
    label: STATUS_META[s].label,
    items: (list.data.value?.items ?? []).filter((o) => o.status === s),
  })),
);

function clearLinkFilter() {
  router.replace({ path: route.path });
}

function open(item: StockOperationListItemDto) {
  nav.openOperation(item);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader :title="title" :subtitle="subtitle">
      <template #actions>
        <ViewSwitcher v-model="viewMode" :available-views="['list', 'kanban']" />
        <template v-if="creatableTypes.length === 1">
          <v-btn color="primary" prepend-icon="mdi-plus" class="text-none" elevation="0" @click="nav.newOperation(creatableTypes[0]!)">
            {{ OPERATION_TYPE_META[creatableTypes[0]!].singular }} Baru
          </v-btn>
        </template>
        <v-menu v-else-if="creatableTypes.length > 1">
          <template #activator="{ props }">
            <v-btn v-bind="props" color="primary" prepend-icon="mdi-plus" append-icon="mdi-chevron-down" class="text-none" elevation="0">
              Buat Operasi
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item
              v-for="t in creatableTypes"
              :key="t"
              :prepend-icon="OPERATION_TYPE_META[t].icon"
              :title="OPERATION_TYPE_META[t].title"
              @click="nav.newOperation(t)"
            />
          </v-list>
        </v-menu>
      </template>
    </PageHeader>

    <div class="inv-toolbar mb-4">
      <FilterToolbar v-model="status" :options="statusOptions">
        <template #append>
          <v-select
            v-if="!routeType"
            v-model="typeFilter"
            :items="[{ value: '', title: 'Semua tipe' }, ...typeOptions]"
            density="compact"
            variant="outlined"
            hide-details
            class="type-select"
            aria-label="Filter tipe operasi"
          />
          <SearchField v-model="search" placeholder="Cari nomor dokumen, mitra, atau SO/PO…" />
        </template>
      </FilterToolbar>
      <div v-if="hasLinkFilter" class="link-filter mt-2">
        <v-icon icon="mdi-link-variant" size="16" />
        <span>Menampilkan operasi yang terhubung dengan dokumen terpilih</span>
        <button type="button" class="link-clear" @click="clearLinkFilter">Hapus filter</button>
      </div>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ list.error.value }}
    </v-alert>

    <DataTable
      v-if="viewMode === 'list'"
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :empty-icon="routeType ? OPERATION_TYPE_META[routeType].icon : 'mdi-swap-horizontal'"
      empty-title="Belum ada operasi stok"
      :empty-description="hasLinkFilter ? 'Dokumen ini belum memiliki operasi stok terkait.' : 'Operasi yang dibuat manual atau dari pesanan terkonfirmasi akan muncul di sini.'"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="open"
    >
      <template #cell:documentNumber="{ item }">
        <span class="doc-number">{{ item.documentNumber }}</span>
      </template>
      <template #cell:type="{ item }">
        <span class="type-cell">
          <v-icon :icon="OPERATION_TYPE_META[item.type as StockOperationType].icon" size="16" />
          {{ OPERATION_TYPE_META[item.type as StockOperationType].singular }}
        </span>
      </template>
      <template #cell:route="{ item }">
        <span class="route-cell">{{ item.sourceLocationCode }} <span class="route-arrow">→</span> {{ item.destinationLocationCode }}</span>
      </template>
      <template #cell:partnerName="{ item }">{{ item.partnerName || '—' }}</template>
      <template #cell:originDocumentNumber="{ item }">{{ item.originDocumentNumber || '—' }}</template>
      <template #cell:scheduledDate="{ item }">{{ formatDate(item.scheduledDate) }}</template>
      <template #cell:status="{ item }"><OperationStatusChip :status="item.status" /></template>
    </DataTable>

    <div v-else class="kanban-board">
      <section v-for="col in kanbanColumns" :key="col.status" class="kanban-column" :aria-label="col.label">
        <header class="kanban-header">
          <OperationStatusChip :status="col.status" />
          <span class="kanban-count">{{ col.items.length }}</span>
        </header>
        <v-progress-linear v-if="list.loading.value" indeterminate color="primary" height="2" />
        <button v-for="item in col.items" :key="item.id" type="button" class="kanban-card" @click="open(item)">
          <span class="doc-number">{{ item.documentNumber }}</span>
          <span class="kanban-partner">{{ item.partnerName || OPERATION_TYPE_META[item.type].singular }}</span>
          <span class="kanban-meta">
            <span>{{ item.sourceLocationCode }} → {{ item.destinationLocationCode }}</span>
            <span>{{ formatDate(item.scheduledDate) }}</span>
          </span>
        </button>
        <p v-if="!list.loading.value && col.items.length === 0" class="kanban-empty">Tidak ada dokumen</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.type-select {
  width: 190px;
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

.doc-number {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.type-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--erp-text-secondary);
}

.route-cell {
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.route-arrow {
  color: var(--erp-text-muted);
}

.kanban-board {
  display: grid;
  grid-template-columns: repeat(4, minmax(240px, 1fr));
  gap: 12px;
  overflow-x: auto;
}

.kanban-column {
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 10px;
  min-height: 320px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kanban-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 6px;
}

.kanban-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.kanban-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.kanban-card:focus-visible,
.link-clear:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.kanban-card:hover {
  border-color: var(--erp-primary);
}

.kanban-partner {
  font-size: 13px;
  color: var(--erp-text-primary);
}

.kanban-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--erp-text-secondary);
}

.kanban-empty {
  font-size: 12px;
  color: var(--erp-text-muted);
  text-align: center;
  margin: 24px 0;
}
</style>
