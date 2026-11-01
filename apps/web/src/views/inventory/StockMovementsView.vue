<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockMovementDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { OPERATION_TYPE_META, formatDate, formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const nav = useInventoryNavigation();
const { openProduct } = useMasterDataNavigation();
const lookups = useInventoryLookups();

const q = (key: string) => (route.query[key] as string) || null;
const productId = ref<string | null>(q('productId'));
const locationId = ref<string | null>(q('locationId'));
const warehouseId = ref<string | null>(q('warehouseId'));
const operationId = ref<string | null>(q('operationId'));
const dateFrom = ref(q('dateFrom') ?? '');
const dateTo = ref(q('dateTo') ?? '');
const page = ref(1);
const limit = ref(50);

const list = useRequest(() =>
  inventoryApi.getMovements({
    productId: productId.value ?? undefined,
    locationId: locationId.value ?? undefined,
    warehouseId: warehouseId.value ?? undefined,
    operationId: operationId.value ?? undefined,
    dateFrom: dateFrom.value || undefined,
    dateTo: dateTo.value || undefined,
    page: page.value,
    limit: limit.value,
  }),
);

onMounted(() => lookups.load());
watch([productId, locationId, warehouseId, operationId, dateFrom, dateTo], () => (page.value = 1));
watch([productId, locationId, warehouseId, operationId, dateFrom, dateTo, page, limit], () => list.run(), { immediate: true });

const productItems = computed(() => [{ value: null, title: 'All products' }, ...lookups.productOptions.value]);
const locationItems = computed(() => [
  { value: null, title: 'All locations' },
  ...lookups.locations.value.map((l) => ({ value: l.id, title: `${l.code} — ${l.name}` })),
]);
const warehouseItems = computed(() => [
  { value: null, title: 'All warehouses' },
  ...lookups.warehouses.value.map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
]);

function clearOperation() {
  operationId.value = null;
  router.replace({ path: route.path });
}

const columns: DataTableColumn[] = [
  { key: 'effectiveAt', label: 'Date', width: '160px' },
  { key: 'operationNumber', label: 'Document', width: '170px' },
  { key: 'productName', label: 'Product' },
  { key: 'sourceLocationCode', label: 'From', width: '170px' },
  { key: 'destinationLocationCode', label: 'To', width: '170px' },
  { key: 'quantity', label: 'Quantity', width: '130px' },
  { key: 'baseQuantity', label: 'Base unit', width: '140px' },
];

const openOperation = (m: StockMovementDto) => nav.openOperation({ id: m.operationId, documentNumber: m.operationNumber, type: m.operationType });
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Stock Moves" subtitle="The stock ledger cannot be changed. Corrections are made with a new adjustment or transfer." />

    <section class="filters mb-4" aria-label="Stock move filters">
      <v-autocomplete v-model="productId" :items="productItems" label="Product" density="compact" variant="outlined" hide-details @update:search="lookups.searchProducts" />
      <v-select v-model="warehouseId" :items="warehouseItems" label="Warehouse" density="compact" variant="outlined" hide-details />
      <v-autocomplete v-model="locationId" :items="locationItems" label="Location" density="compact" variant="outlined" hide-details />
      <v-text-field v-model="dateFrom" type="date" label="From date" density="compact" variant="outlined" hide-details />
      <v-text-field v-model="dateTo" type="date" label="To date" density="compact" variant="outlined" hide-details />
    </section>
    <div v-if="operationId" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Showing the moves of one stock operation only</span>
      <button type="button" class="link-clear" @click="clearOperation">Clear filter</button>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-history"
      empty-title="No stock moves"
      empty-description="Change the filters, or validate a stock operation to record moves."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openOperation"
    >
      <template #cell:effectiveAt="{ item }">{{ formatDate(item.effectiveAt, true) }}</template>
      <template #cell:operationNumber="{ item }">
        <span class="doc">
          <v-icon :icon="OPERATION_TYPE_META[item.operationType as keyof typeof OPERATION_TYPE_META].icon" size="15" />
          {{ item.operationNumber }}
        </span>
      </template>
      <template #cell:productName="{ item }">
        <button
          v-if="item.productId"
          type="button"
          class="link-btn"
          @click.stop="openProduct(item.productId, item.productName)"
        >
          {{ item.productName }}
        </button>
        <span v-else>{{ item.productName }}</span>
        <span v-if="item.productSku" class="muted ml-1">{{ item.productSku }}</span>
      </template>
      <template #cell:sourceLocationCode="{ item }"><span class="loc">{{ item.sourceLocationCode }}</span></template>
      <template #cell:destinationLocationCode="{ item }"><span class="loc">{{ item.destinationLocationCode }}</span></template>
      <template #cell:quantity="{ item }"><span class="num">{{ formatQty(item.quantity) }}</span> <span class="muted">{{ item.uomSymbol }}</span></template>
      <template #cell:baseQuantity="{ item }"><span class="num">{{ formatQty(item.baseQuantity) }}</span> <span class="muted">{{ item.baseUomSymbol }}</span></template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 12px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 12px;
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

.doc {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}

.loc {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.num {
  font-variant-numeric: tabular-nums;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-muted);
}
</style>
