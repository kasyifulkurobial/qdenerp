<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosRegisterDto, ProductTemplateListItemDto, RetailCatalogItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { retailApi } from '@/features/retail/retail.service';
import { variantsApi } from '@/features/products/variants.service';
import { posApi } from '@/features/pos/api/pos.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const open = useTabNavigation('products');
const view = ref<ViewMode>('list');
const search = ref('');
const templateId = ref<string | null>((route.query.templateId as string) || null);
const registerId = ref<string | null>(null);
const templates = ref<ProductTemplateListItemDto[]>([]);
const registers = ref<PosRegisterDto[]>([]);
const scanError = ref<string | null>(null);
onMounted(async () => {
  [templates.value, registers.value] = await Promise.all([variantsApi.getTemplates().catch(() => []), posApi.getRegisters().catch(() => [])]);
});

const list = useRequest(() => retailApi.getCatalog({ search: search.value.trim() || undefined, templateId: templateId.value ?? undefined, registerId: registerId.value ?? undefined }));
watch([search, templateId, registerId], () => list.run(), { immediate: true });

/** Barcode scanner: exact code + Enter jumps straight to the product. */
async function onScan(code: string) {
  scanError.value = null;
  if (!code.trim() || /\s/.test(code.trim())) return;
  try {
    const item = await retailApi.lookup(code.trim(), registerId.value ?? undefined);
    openItem(item);
  } catch (err) {
    scanError.value = err instanceof Error ? err.message : 'Code not found';
  }
}

const rows = computed(() => (list.data.value ?? []).map((x) => ({ ...x, id: x.productId })));
const columns: DataTableColumn[] = [
  { key: 'name', label: 'Product' },
  { key: 'sku', label: 'SKU / Barcode', width: '220px' },
  { key: 'categoryName', label: 'Category', width: '150px' },
  { key: 'price', label: 'Applicable price', width: '200px' },
  { key: 'onHand', label: 'Stock', width: '110px' },
];
const openItem = (x: RetailCatalogItemDto) => open(`/products/${x.productId}`, x.name, 'mdi-package-variant-closed', 'rel-retail-product', x.productId);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Retail Catalog" subtitle="Products and variants for sale, with the price Point of Sale will charge (applicable price list) and the stock across all internal locations.">
      <template #actions><ViewSwitcher v-model="view" :available-views="['list', 'grid']" /></template>
    </PageHeader>
    <section class="wp-card mb-4" aria-label="Catalog filters">
      <div class="wp-toolbar">
        <div class="wp-grow"><SearchField v-model="search" placeholder="Search name/SKU, or scan a barcode and press Enter" @submit="onScan" /></div>
        <v-select v-model="templateId" :items="templates.map((t) => ({ value: t.id, title: t.name }))" label="Template" clearable density="compact" variant="outlined" hide-details />
        <v-select v-model="registerId" :items="registers.map((r) => ({ value: r.id, title: r.name }))" label="Prices for register" clearable density="compact" variant="outlined" hide-details />
      </div>
      <p v-if="scanError" class="wp-negative mt-2 mb-0">{{ scanError }}</p>
    </section>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      v-if="view === 'list'"
      :columns="columns"
      :rows="rows"
      :loading="list.loading.value"
      hide-pagination
      empty-icon="mdi-shopping-outline"
      empty-title="No products"
      empty-description="Only active, sellable products are shown (max. 100 per search)."
      @row-click="openItem"
    >
      <template #cell:name="{ item }">
        <span class="wp-strong">{{ item.templateName ?? item.name }}</span>
        <span v-if="item.variantLabel" class="wp-muted">, {{ item.variantLabel }}</span>
      </template>
      <template #cell:sku="{ item }"><span class="wp-code">{{ item.sku ?? '—' }}</span><div v-if="item.barcode" class="wp-muted">{{ item.barcode }}</div></template>
      <template #cell:categoryName="{ item }"><span class="wp-muted">{{ item.categoryName ?? '—' }}</span></template>
      <template #cell:price="{ item }">
        <span class="wp-num wp-strong">{{ formatIdr(item.price) }}</span>
        <div v-if="item.priceListName" class="wp-muted wp-num">{{ item.priceListName }}, base {{ formatIdr(item.basePrice) }}</div>
      </template>
      <template #cell:onHand="{ item }"><span class="wp-num" :class="{ 'wp-negative': item.onHand !== null && Number(item.onHand) <= 0 }">{{ item.onHand === null ? 'Service' : formatQty(item.onHand) }}</span></template>
    </DataTable>

    <template v-else>
      <EmptyState v-if="!list.loading.value && rows.length === 0" icon="mdi-shopping-outline" title="No products" description="Change the search or filters." />
      <div class="grid">
        <button v-for="x in rows" :key="x.id" type="button" class="tile" @click="openItem(x)">
          <span class="tile-name">{{ x.templateName ?? x.name }}</span>
          <span v-if="x.variantLabel" class="tile-variant">{{ x.variantLabel }}</span>
          <span class="tile-sku">{{ x.sku ?? '' }}</span>
          <span class="tile-price">{{ formatIdr(x.price) }}</span>
          <span class="tile-stock" :class="{ low: x.onHand !== null && Number(x.onHand) <= 0 }">{{ x.onHand === null ? 'Service' : `Stock ${formatQty(x.onHand)}` }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 12px;
  min-height: 116px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
}

.tile:hover {
  border-color: var(--erp-primary);
  background-color: var(--erp-hover);
}

.tile:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.tile-name {
  font-weight: 600;
  font-size: 14px;
}

.tile-variant {
  font-size: 12px;
  color: var(--erp-primary-active);
  font-weight: 600;
}

.tile-sku {
  font-size: 11px;
  color: var(--erp-text-muted);
}

.tile-price {
  margin-top: auto;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tile-stock {
  font-size: 11px;
  color: var(--erp-text-secondary);
}

.tile-stock.low {
  color: var(--erp-status-error);
}
</style>
