<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { UomDto, UomConversionResultDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('products');

const canManage = computed(() => authStore.hasPermission('products.uom.manage'));

const loading = ref(false);
const categoryFilter = ref('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const filterOptions = computed<FilterOption[]>(() => [
  { id: 'all', label: 'All', badge: productsStore.uoms.length },
  ...productsStore.uomCategories.map((c) => ({
    id: c.id,
    label: c.name,
    badge: productsStore.uoms.filter((u) => u.categoryId === c.id).length,
  })),
]);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Unit name' },
  { key: 'symbol', label: 'Symbol', width: '100px' },
  { key: 'categoryName', label: 'Category', width: '150px' },
  { key: 'isBaseUnit', label: 'Role', width: '140px' },
  { key: 'conversionFactor', label: 'Factor to the base unit' },
  { key: 'roundingPrecision', label: 'Precision', width: '110px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

/** Base unit symbol per UoM category, for the "1 x = n base" reading. */
const baseSymbolByCategory = computed(() => {
  const map: Record<string, string> = {};
  for (const u of productsStore.uoms) if (u.isBaseUnit) map[u.categoryId] = u.symbol;
  return map;
});

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  return productsStore.uoms.filter((u) => {
    if (categoryFilter.value !== 'all' && u.categoryId !== categoryFilter.value) return false;
    return !term || u.name.toLowerCase().includes(term) || u.symbol.toLowerCase().includes(term);
  });
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * limit.value, page.value * limit.value));
watch([categoryFilter, search], () => (page.value = 1));

function openNew() {
  open('/products/uom/new', 'New Unit', 'mdi-ruler-square', 'uom-new');
}

function openEdit(u: UomDto) {
  open(`/products/uom/${u.id}/edit`, `Edit ${u.name}`, 'mdi-pencil-outline', 'uom-edit', u.id);
}

// Conversion check (uses the same decimal engine as the API)
const calcCategoryId = ref('');
const calcFromUomId = ref('');
const calcToUomId = ref('');
const calcQuantity = ref<number>(10);
const calcResult = ref<UomConversionResultDto | null>(null);
const calcError = ref<string | null>(null);
const isConverting = ref(false);

const calcCategories = computed(() => productsStore.uomCategories.map((c) => ({ id: c.id, title: c.name })));
const calculatorUoms = computed(() =>
  productsStore.uoms.filter((u) => u.categoryId === calcCategoryId.value).map((u) => ({ id: u.id, title: `${u.name} (${u.symbol})` })),
);

function onCalcCategoryChange() {
  const units = calculatorUoms.value;
  calcFromUomId.value = units[0]?.id || '';
  calcToUomId.value = units[1]?.id || units[0]?.id || '';
  calcResult.value = null;
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
}

async function runConversion() {
  if (!calcFromUomId.value || !calcToUomId.value || calcQuantity.value === undefined) return;
  isConverting.value = true;
  calcResult.value = null;
  calcError.value = null;
  const res = await productsStore.convertUom(calcFromUomId.value, calcToUomId.value, calcQuantity.value);
  if (res) calcResult.value = res;
  else calcError.value = productsStore.error || 'The unit conversion failed';
  isConverting.value = false;
}

onMounted(async () => {
  loading.value = true;
  await productsStore.fetchUomCategories();
  await productsStore.fetchUoms();
  loading.value = false;

  if (productsStore.uomCategories.length > 0) {
    calcCategoryId.value = productsStore.uomCategories[0]!.id;
    onCalcCategoryChange();
  }
});
</script>

<template>
  <div class="wp-page uom-page">
    <PageHeader title="Units of Measure" subtitle="Base and derived units per category, with the conversion factors used in documents.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" class="text-none" prepend-icon="mdi-plus" @click="openNew">New unit</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="categoryFilter" :options="filterOptions" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search name or symbol…" />
      </template>
    </FilterToolbar>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="loading"
      :total="filtered.length"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      empty-icon="mdi-scale-balance"
      :empty-title="search || categoryFilter !== 'all' ? 'No matching units' : 'No units of measure yet'"
      :empty-description="search || categoryFilter !== 'all' ? 'Change the filter or search.' : 'Add a base unit for each unit category.'"
      :empty-action-label="canManage && !search && categoryFilter === 'all' ? 'New unit' : undefined"
      @empty-action="openNew"
      @update:page="page = $event"
      @update:limit="limit = $event; page = 1"
      @row-click="openEdit"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:symbol="{ item }"><span class="wp-code">{{ item.symbol }}</span></template>
      <template #cell:isBaseUnit="{ item }">
        <span :class="item.isBaseUnit ? 'wp-strong' : 'wp-muted'">{{ item.isBaseUnit ? 'Base unit' : 'Derived unit' }}</span>
      </template>
      <template #cell:conversionFactor="{ item }">
        <span class="wp-num">{{ item.conversionFactor }}</span>
        <span class="wp-muted ml-2">1 {{ item.symbol }} = {{ item.conversionFactor }} {{ baseSymbolByCategory[item.categoryId] || 'base unit' }}</span>
      </template>
      <template #cell:roundingPrecision="{ item }"><span class="wp-num">{{ item.roundingPrecision }}</span></template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'inactive'" /></template>

      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Edit unit" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit unit" @click="openEdit(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <section class="wp-card calc-card mt-6" aria-labelledby="uom-calc-title">
      <h2 id="uom-calc-title" class="wp-section-title">Test a conversion</h2>
      <p class="wp-hint mb-4">Calculated with the same decimal engine the server uses for documents.</p>
      <div class="wp-form-grid">
        <v-select
          v-model="calcCategoryId"
          :items="calcCategories"
          item-title="title"
          item-value="id"
          label="Unit category"
          @update:model-value="onCalcCategoryChange"
        />
        <v-text-field
          v-model.number="calcQuantity"
          type="number"
          min="0.0001"
          step="any"
          label="Quantity"
          @keydown="onPositiveNumberKeydown"
        />
        <v-select v-model="calcFromUomId" :items="calculatorUoms" item-title="title" item-value="id" label="From unit" />
        <v-select v-model="calcToUomId" :items="calculatorUoms" item-title="title" item-value="id" label="To unit" />
      </div>
      <div class="calc-actions">
        <v-btn
          variant="outlined"
          color="primary"
          class="text-none"
          prepend-icon="mdi-calculator-variant-outline"
          :loading="isConverting"
          :disabled="!calcFromUomId || !calcToUomId"
          @click="runConversion"
        >
          Convert
        </v-btn>
        <p v-if="calcResult" class="calc-result" role="status">
          <span class="wp-num wp-strong">{{ calcResult.originalQuantity }} {{ calcResult.fromSymbol }} = {{ calcResult.convertedQuantity }} {{ calcResult.toSymbol }}</span>
          <span class="wp-muted">
            1 {{ calcResult.fromSymbol }} = {{ calcResult.conversionFactor }} {{ calcResult.toSymbol }}, category {{ calcResult.categoryName }}
          </span>
        </p>
        <p v-else-if="calcError" class="calc-result wp-negative" role="alert">{{ calcError }}</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.uom-page {
  padding: 20px var(--erp-page-pad);
}

.calc-card {
  max-width: 880px;
}

.calc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-top: 8px;
}

.calc-result {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  font-size: var(--erp-fs-body);
  color: var(--erp-text-primary);
}
</style>
