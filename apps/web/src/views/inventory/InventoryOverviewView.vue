<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { OperationScheduleBucket, StockOperationType } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import OperationTypeCard from './components/OperationTypeCard.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { OPERATION_TYPE_META, formatDate, formatQty } from '@/features/inventory/inventory.meta';

const auth = useAuthStore();
const nav = useInventoryNavigation();
const overview = useRequest(() => inventoryApi.getOverview());
const schedulerRunning = ref(false);
const schedulerNotice = ref<string | null>(null);
const schedulerError = ref<string | null>(null);
const canCreateTransfer = computed(() => auth.hasPermission('inventory.transfers.create'));
const canRunScheduler = computed(() => auth.hasPermission('inventory.deliveries.create'));

async function handleRunScheduler() {
  schedulerRunning.value = true;
  schedulerNotice.value = null;
  schedulerError.value = null;
  try {
    const res = await inventoryApi.reserveDueOperations();
    schedulerNotice.value =
      res.reserved > 0
        ? `Scheduler completed: ${res.reserved} due operation(s) reserved.`
        : 'Scheduler completed: no additional due operations needed reservation.';
    await overview.run();
  } catch (err) {
    schedulerError.value = err instanceof Error ? err.message : 'Failed to run reservation scheduler';
  } finally {
    schedulerRunning.value = false;
  }
}

onMounted(() => overview.run());

const tiles = computed(() => {
  const d = overview.data.value;
  if (!d) return [];
  return [
    { label: 'Active warehouses', value: d.warehouseCount, path: '/inventory/warehouses', title: 'Warehouses', icon: 'mdi-warehouse', view: 'warehouses' },
    { label: 'Products in stock', value: d.stockedProductCount, path: '/inventory/products', title: 'Stock on Hand', icon: 'mdi-package-variant-closed', view: 'products' },
    { label: 'Pending receipts', value: d.pendingReceipts, path: OPERATION_TYPE_META.RECEIPT.listPath, title: 'Receipts', icon: OPERATION_TYPE_META.RECEIPT.icon, view: 'receipts' },
    { label: 'Pending deliveries', value: d.pendingDeliveries, path: OPERATION_TYPE_META.DELIVERY.listPath, title: 'Deliveries', icon: OPERATION_TYPE_META.DELIVERY.icon, view: 'deliveries' },
    { label: 'Pending transfers', value: d.pendingTransfers, path: OPERATION_TYPE_META.INTERNAL_TRANSFER.listPath, title: 'Internal Transfers', icon: OPERATION_TYPE_META.INTERNAL_TRANSFER.icon, view: 'transfers' },
    { label: 'Pending adjustments', value: d.pendingAdjustments, path: OPERATION_TYPE_META.ADJUSTMENT.listPath, title: 'Adjustments', icon: OPERATION_TYPE_META.ADJUSTMENT.icon, view: 'adjustments' },
  ];
});

function handleCardOpen(filter: {
  type: StockOperationType;
  warehouseId?: string | null;
  status?: string;
  late?: boolean;
  backorders?: boolean;
  scheduleBucket?: OperationScheduleBucket;
}) {
  const queryParams = new URLSearchParams();
  if (filter.warehouseId) queryParams.set('warehouseId', filter.warehouseId);
  if (filter.status) queryParams.set('status', filter.status);
  if (filter.late) queryParams.set('late', 'true');
  if (filter.backorders) queryParams.set('backorders', 'true');
  if (filter.scheduleBucket) queryParams.set('scheduleBucket', filter.scheduleBucket);

  const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
  const basePath = OPERATION_TYPE_META[filter.type].listPath;
  const fullPath = `${basePath}${qs}`;
  const title = OPERATION_TYPE_META[filter.type].title;
  const icon = OPERATION_TYPE_META[filter.type].icon;
  const view = filter.type.toLowerCase();

  nav.open(fullPath, title, icon, view);
}

function handleCardCreate(type: StockOperationType, warehouseId?: string | null) {
  const queryParams = new URLSearchParams({ type });
  if (warehouseId) queryParams.set('warehouseId', warehouseId);
  const qs = `?${queryParams.toString()}`;
  nav.open(
    `/inventory/operations/new${qs}`,
    `New ${OPERATION_TYPE_META[type].singular.toLowerCase()}`,
    'mdi-plus-box-outline',
    `operation-new-${type}`,
  );
}

function handleNewOperation() {
  nav.newOperation('INTERNAL_TRANSFER');
}

function handleCardConfigure(operationTypeId?: string | null, type?: StockOperationType, warehouseId?: string | null) {
  if (operationTypeId) {
    nav.open(`/inventory/operation-types/${operationTypeId}/edit`, 'Operation Type', 'mdi-cog-outline', 'operation-type-edit', operationTypeId);
  } else {
    const qs = warehouseId ? `?warehouseId=${warehouseId}` : '';
    nav.open(`/inventory/operation-types${qs}`, 'Operation Types', 'mdi-cog-outline', 'operation-types');
  }
}

const columns: DataTableColumn[] = [
  { key: 'effectiveAt', label: 'Date', width: '160px' },
  { key: 'operationNumber', label: 'Document', width: '160px' },
  { key: 'productName', label: 'Product' },
  { key: 'route', label: 'From → To' },
  { key: 'quantity', label: 'Quantity', width: '140px' },
];
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Inventory Overview" subtitle="All figures are calculated from the posted stock moves of the active company.">
      <template #actions>
        <v-btn
          v-if="canRunScheduler"
          variant="outlined"
          size="small"
          class="text-none"
          prepend-icon="mdi-calendar-sync"
          :loading="schedulerRunning"
          @click="handleRunScheduler"
        >
          Run Scheduler
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>
    <v-alert v-if="schedulerError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="schedulerError = null">{{ schedulerError }}</v-alert>
    <v-alert v-if="schedulerNotice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="schedulerNotice = null">{{ schedulerNotice }}</v-alert>

    <EmptyState
      v-if="overview.data.value && overview.data.value.warehouseCount === 0"
      icon="mdi-warehouse"
      title="Start by creating a warehouse"
      description="Each warehouse gets a main stock location automatically. After that, receipts from purchase orders and deliveries from sales orders can be processed."
      :action-label="auth.hasPermission('inventory.warehouses.manage') ? 'New warehouse' : undefined"
      action-icon="mdi-plus"
      class="mb-4 empty-panel"
      @action="nav.open('/inventory/warehouses/new', 'New warehouse', 'mdi-plus-box-outline', 'warehouse-new')"
    />

    <!-- Summary KPI Stat Strip -->
    <div class="stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 6" :key="n" class="stat skeleton" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="stat" @click="nav.open(tile.path, tile.title, tile.icon, tile.view)">
        <span class="stat-value">{{ tile.value }}</span>
        <span class="stat-label">{{ tile.label }}</span>
      </button>
    </div>

    <!-- Operation Types Kanban Overview (Odoo 19 stock.picking.type parity) -->
    <div class="mb-8">
      <div class="d-flex align-center justify-space-between mb-3">
        <h2 class="section-title mb-0">Operations Overview</h2>
        <v-btn
          v-if="canCreateTransfer"
          size="small"
          variant="tonal"
          prepend-icon="mdi-plus"
          @click="handleNewOperation"
        >
          New Transfer
        </v-btn>
      </div>

      <div v-if="overview.loading.value && !overview.data.value" class="kanban-grid">
        <div v-for="n in 3" :key="n" class="card-skeleton" />
      </div>

      <div v-else-if="overview.data.value?.operationCards?.length" class="kanban-grid">
        <OperationTypeCard
          v-for="card in overview.data.value.operationCards"
          :key="card.id"
          :card="card"
          @open="handleCardOpen"
          @create="handleCardCreate"
          @configure="handleCardConfigure"
        />
      </div>
    </div>

    <!-- Latest Stock Moves -->
    <h2 class="section-title">Latest stock moves</h2>
    <DataTable
      :columns="columns"
      :rows="overview.data.value?.recentMovements ?? []"
      :loading="overview.loading.value"
      hide-pagination
      empty-icon="mdi-history"
      empty-title="No stock moves yet"
      empty-description="Moves appear once a receipt, delivery, transfer or adjustment is validated."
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

.kanban-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

.card-skeleton {
  height: 148px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  animation: pulse 1.5s infinite;
}

@keyframes pulse {
  0% {
    opacity: 0.6;
  }
  50% {
    opacity: 0.3;
  }
  100% {
    opacity: 0.6;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card-skeleton {
    animation: none;
  }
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
