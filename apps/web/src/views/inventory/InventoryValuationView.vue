<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockRevaluationDto, StockValuationLayerDto, StockValuationRowDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useAuthStore } from '@/stores/auth';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useRequest } from '@/composables/useRequest';
import { formatDate, formatQty } from '@/features/inventory/inventory.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const nav = useInventoryNavigation();
const openAccounting = useTabNavigation('accounting');
const { openProduct } = useMasterDataNavigation();

const canRevalue = computed(() => useAuthStore().hasPermission('inventory.manage'));

type ViewMode = 'products' | 'layers' | 'revaluations';
const mode = ref<ViewMode>(route.query.tab === 'revaluations' ? 'revaluations' : route.query.tab === 'layers' || route.query.operationId || route.query.productId ? 'layers' : 'products');
const costingMethod = ref<'AVCO' | 'FIFO' | 'STANDARD' | null>(null);
const filterProductId = ref<string | null>((route.query.productId as string) || null);
const filterOperationId = ref<string | null>((route.query.operationId as string) || null);
const search = ref('');
const page = ref(1);
const limit = ref(50);

const valuationReport = useRequest(() =>
  inventoryApi.getValuation({
    costingMethod: costingMethod.value ?? undefined,
    search: mode.value === 'products' ? search.value.trim() || undefined : undefined,
    page: mode.value === 'products' ? page.value : 1,
    limit: mode.value === 'products' ? limit.value : 50,
  }),
);

const layersReport = useRequest(() =>
  inventoryApi.getValuationLayers({
    productId: filterProductId.value ?? undefined,
    operationId: filterOperationId.value ?? undefined,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  }),
);

const revaluationsReport = useRequest(() =>
  inventoryApi.getRevaluations({ productId: filterProductId.value ?? undefined, search: search.value.trim() || undefined, page: page.value, limit: limit.value }),
);

watch([mode, costingMethod, filterProductId, filterOperationId, search], () => {
  page.value = 1;
});

watch(
  [mode, costingMethod, filterProductId, filterOperationId, search, page, limit],
  () => {
    valuationReport.run();
    if (mode.value === 'layers') {
      layersReport.run();
    }
    if (mode.value === 'revaluations') {
      revaluationsReport.run();
    }
  },
  { immediate: true },
);

const modeOptions: FilterOption[] = [
  { id: 'products', label: 'Product Valuation', icon: 'mdi-package-variant-closed' },
  { id: 'layers', label: 'Valuation Layers (Ledger)', icon: 'mdi-layers-triple-outline' },
  { id: 'revaluations', label: 'Revaluations', icon: 'mdi-scale-unbalanced' },
];

const revaluationColumns: DataTableColumn[] = [
  { key: 'createdAt', label: 'Date', width: '160px' },
  { key: 'productName', label: 'Product' },
  { key: 'trigger', label: 'Reason', width: '170px' },
  { key: 'quantity', label: 'On Hand', width: '120px' },
  { key: 'bookValue', label: 'Books Carried', width: '160px' },
  { key: 'newValue', label: 'Worth Now', width: '160px' },
  { key: 'difference', label: 'Difference', width: '160px' },
  { key: 'journalEntryNumber', label: 'Journal Entry', width: '160px' },
];

const TRIGGER_LABELS: Record<StockRevaluationDto['trigger'], string> = {
  STANDARD_PRICE: 'Standard price changed',
  COSTING_METHOD: 'Costing method changed',
  MANUAL: 'Revalued by hand',
};

function openRevaluationEntry(row: StockRevaluationDto) {
  if (!row.journalEntryId) return;
  openAccounting(`/accounting/entries/${row.journalEntryId}`, row.journalEntryNumber || 'Journal Entry', 'mdi-book-open-variant', 'entry', row.journalEntryId);
}

const methodItems = [
  { value: null, title: 'All costing methods' },
  { value: 'AVCO', title: 'Average Cost (AVCO)' },
  { value: 'FIFO', title: 'First-In, First-Out (FIFO)' },
  { value: 'STANDARD', title: 'Standard Price' },
];

const productColumns: DataTableColumn[] = [
  { key: 'productName', label: 'Product' },
  { key: 'productSku', label: 'SKU', width: '140px' },
  { key: 'categoryName', label: 'Category', width: '160px' },
  { key: 'costingMethod', label: 'Costing Method', width: '140px' },
  { key: 'valuationMode', label: 'Accounting Mode', width: '150px' },
  { key: 'onHand', label: 'On Hand', width: '140px' },
  { key: 'unitCost', label: 'Unit Cost', width: '160px' },
  { key: 'totalValue', label: 'Total Value', width: '180px' },
];

const layerColumns: DataTableColumn[] = [
  { key: 'createdAt', label: 'Date', width: '160px' },
  { key: 'operationNumber', label: 'Reference', width: '160px' },
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Moved Qty', width: '140px' },
  { key: 'remainingQty', label: 'Remaining (FIFO)', width: '150px' },
  { key: 'unitCost', label: 'Unit Cost', width: '150px' },
  { key: 'totalValue', label: 'Total Value', width: '170px' },
  { key: 'journalEntryNumber', label: 'Journal Entry', width: '160px' },
];

function selectProductLayers(row: StockValuationRowDto) {
  filterProductId.value = row.productId;
  mode.value = 'layers';
}

function clearFilters() {
  filterProductId.value = null;
  filterOperationId.value = null;
  router.replace({ path: '/inventory/valuation' });
}

function openLayerOperation(row: StockValuationLayerDto) {
  nav.open(`/inventory/operations/${row.operationId}`, row.operationNumber, 'mdi-swap-horizontal', 'operation', row.operationId);
}

function openJournalEntry(row: StockValuationLayerDto) {
  if (!row.journalEntryId) return;
  openAccounting(
    `/accounting/entries/${row.journalEntryId}`,
    row.journalEntryNumber || 'Journal Entry',
    'mdi-book-open-variant',
    'entry',
    row.journalEntryId,
  );
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Inventory Valuation"
      subtitle="Perpetual & periodic stock valuation across Average Cost (AVCO), FIFO, and Standard Costing."
    >
      <template #actions>
        <div class="valuation-summary-pill">
          <span class="pill-label">Total Inventory Value</span>
          <span class="pill-value">{{ formatIdr(valuationReport.data.value?.totalInventoryValue ?? '0') }}</span>
        </div>
      </template>
    </PageHeader>

    <FilterToolbar v-model="mode" :options="modeOptions" class="mb-4">
      <template #append>
        <v-btn v-if="mode === 'revaluations' && canRevalue" variant="outlined" class="text-none" prepend-icon="mdi-scale-unbalanced" @click="nav.open('/inventory/valuation/revalue', 'Revalue Stock', 'mdi-scale-unbalanced', 'stock-revaluation-new')">
          Revalue stock
        </v-btn>
        <v-select
          v-if="mode === 'products'"
          v-model="costingMethod"
          :items="methodItems"
          density="compact"
          variant="outlined"
          hide-details
          class="method-select"
          aria-label="Filter by costing method"
        />
        <SearchField v-model="search" :placeholder="mode === 'products' ? 'Search product name or SKU…' : 'Search product, SKU or reference…'" />
      </template>
    </FilterToolbar>

    <div v-if="filterProductId || filterOperationId" class="link-filter mb-3">
      <v-icon icon="mdi-filter-variant" size="16" />
      <span>Filtered by {{ filterOperationId ? 'stock operation' : 'product' }}</span>
      <button type="button" class="link-clear" @click="clearFilters">Clear filter</button>
    </div>

    <v-alert v-if="valuationReport.error.value || layersReport.error.value || revaluationsReport.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ valuationReport.error.value || layersReport.error.value || revaluationsReport.error.value }}
    </v-alert>

    <DataTable
      v-if="mode === 'products'"
      :columns="productColumns"
      :rows="valuationReport.data.value?.items ?? []"
      :loading="valuationReport.loading.value"
      :total="valuationReport.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-calculator-variant-outline"
      empty-title="No stockable products found"
      empty-description="Goods products and their inventory valuation will appear here."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="selectProductLayers"
    >
      <template #cell:productName="{ item }">
        <div class="d-flex align-center gap-1">
          <button type="button" class="link-btn strong" @click.stop="openProduct(item.productId, item.productName)">
            {{ item.productName }}
          </button>
        </div>
      </template>
      <template #cell:productSku="{ item }">
        <span class="muted">{{ item.productSku || '—' }}</span>
      </template>
      <template #cell:categoryName="{ item }">
        <span>{{ item.categoryName || 'Uncategorized' }}</span>
      </template>
      <template #cell:costingMethod="{ item }">
        <v-chip size="x-small" variant="tonal" color="primary" class="font-weight-medium">
          {{ item.costingMethod }}
        </v-chip>
      </template>
      <template #cell:valuationMode="{ item }">
        <v-chip size="x-small" variant="tonal" :color="item.valuationMode === 'AUTOMATED' ? 'success' : 'secondary'">
          {{ item.valuationMode === 'AUTOMATED' ? 'Automated' : 'Manual' }}
        </v-chip>
      </template>
      <template #cell:onHand="{ item }">
        <span class="num">{{ formatQty(item.onHand) }}</span>
        <span class="muted ml-1">{{ item.baseUomSymbol }}</span>
      </template>
      <template #cell:unitCost="{ item }">
        <span class="num">{{ formatIdr(item.unitCost) }}</span>
      </template>
      <template #cell:totalValue="{ item }">
        <span class="num strong">{{ formatIdr(item.totalValue) }}</span>
      </template>
    </DataTable>

    <DataTable
      v-else-if="mode === 'revaluations'"
      :columns="revaluationColumns"
      :rows="revaluationsReport.data.value?.items ?? []"
      :loading="revaluationsReport.loading.value"
      :total="revaluationsReport.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-scale-unbalanced"
      empty-title="No revaluations yet"
      empty-description="A new standard price, or a new costing method on a category with stock, revalues the stock on hand and appears here."
      @update:page="page = $event"
      @update:limit="limit = $event"
    >
      <template #cell:createdAt="{ item }">
        <span class="num">{{ formatDate(item.createdAt, true) }}</span>
      </template>
      <template #cell:productName="{ item }">
        <button type="button" class="link-btn strong" @click.stop="openProduct(item.productId, item.productName)">{{ item.productName }}</button>
        <span v-if="item.productSku" class="muted ml-1">({{ item.productSku }})</span>
      </template>
      <template #cell:trigger="{ item }">
        <span>{{ TRIGGER_LABELS[item.trigger as StockRevaluationDto['trigger']] ?? item.trigger }}</span>
      </template>
      <template #cell:quantity="{ item }">
        <span class="num">{{ formatQty(item.quantity) }}</span>
      </template>
      <template #cell:bookValue="{ item }">
        <span class="num">{{ formatIdr(item.bookValue) }}</span>
      </template>
      <template #cell:newValue="{ item }">
        <span class="num">{{ formatIdr(item.newValue) }}</span>
      </template>
      <template #cell:difference="{ item }">
        <span class="num strong" :class="Number(item.difference) >= 0 ? 'text-success' : 'text-error'">{{ Number(item.difference) > 0 ? '+' : '' }}{{ formatIdr(item.difference) }}</span>
      </template>
      <template #cell:journalEntryNumber="{ item }">
        <button v-if="item.journalEntryId" type="button" class="link-btn strong" @click.stop="openRevaluationEntry(item)">{{ item.journalEntryNumber }}</button>
        <span v-else class="muted">—</span>
      </template>
    </DataTable>

    <DataTable
      v-else
      :columns="layerColumns"
      :rows="layersReport.data.value?.items ?? []"
      :loading="layersReport.loading.value"
      :total="layersReport.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-layers-triple-outline"
      empty-title="No valuation layers yet"
      empty-description="Valuation layers are created when goods receipts, deliveries, or inventory adjustments are validated."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openLayerOperation"
    >
      <template #cell:createdAt="{ item }">
        <span class="num">{{ formatDate(item.createdAt, true) }}</span>
      </template>
      <template #cell:operationNumber="{ item }">
        <button type="button" class="link-btn strong" @click.stop="openLayerOperation(item)">
          {{ item.operationNumber }}
        </button>
      </template>
      <template #cell:productName="{ item }">
        <button type="button" class="link-btn strong" @click.stop="openProduct(item.productId, item.productName)">
          {{ item.productName }}
        </button>
        <span v-if="item.productSku" class="muted ml-1">({{ item.productSku }})</span>
      </template>
      <template #cell:quantity="{ item }">
        <span class="num" :class="Number(item.quantity) >= 0 ? 'text-success' : 'text-error'">
          {{ Number(item.quantity) > 0 ? '+' : '' }}{{ formatQty(item.quantity) }}
        </span>
        <span class="muted ml-1">{{ item.baseUomSymbol }}</span>
      </template>
      <template #cell:remainingQty="{ item }">
        <span class="num">{{ formatQty(item.remainingQty) }}</span>
        <span class="muted ml-1">{{ item.baseUomSymbol }}</span>
      </template>
      <template #cell:unitCost="{ item }">
        <span class="num">{{ formatIdr(item.unitCost) }}</span>
      </template>
      <template #cell:totalValue="{ item }">
        <span class="num strong" :class="Number(item.totalValue) >= 0 ? 'text-success' : 'text-error'">
          {{ formatIdr(item.totalValue) }}
        </span>
      </template>
      <template #cell:journalEntryNumber="{ item }">
        <button
          v-if="item.journalEntryId"
          type="button"
          class="link-btn strong"
          @click.stop="openJournalEntry(item)"
        >
          {{ item.journalEntryNumber }}
        </button>
        <span v-else class="muted">—</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.valuation-summary-pill {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding: 6px 14px;
  border-radius: var(--erp-radius-md);
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
}

.pill-label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--erp-text-secondary);
}

.pill-value {
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.method-select {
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

.link-btn {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: var(--erp-text-primary);
  cursor: pointer;
  text-align: left;
}

.link-btn:hover {
  color: var(--erp-primary-hover);
  text-decoration: underline;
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

