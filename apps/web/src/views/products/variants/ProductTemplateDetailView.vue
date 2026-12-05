<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductCategoryDto, ProductTemplateDetailDto, VariantDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { productsApiService } from '@/features/products/products.service';
import { variantsApi } from '@/features/products/variants.service';
import { inventoryApi } from '@/features/inventory/api/inventory.service';

const MAX_PER_RUN = 100;
const route = useRoute();
const auth = useAuthStore();
const registry = useModuleRegistryStore();
const productsStore = useProductsStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('products');
const formatIdr = (v: string | number) => productsStore.formatIDR(v);

const canUpdate = computed(() => auth.hasPermission('products.update'));
const canArchive = computed(() => auth.hasPermission('products.archive'));
const hasInventory = computed(() => registry.isModuleInstalled('inventory') && auth.hasPermission('inventory.reports.read'));

const t = ref<ProductTemplateDetailDto | null>(null);
const onHandByProduct = ref<Record<string, string>>({});
const categories = ref<ProductCategoryDto[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const selected = ref<Record<string, string[]>>({});
const confirmOpen = ref(false);
const busy = ref(false);

// Edit Template Modal
const editOpen = ref(false);
const editBusy = ref(false);
const editForm = ref({
  name: '',
  skuPrefix: '',
  categoryId: null as string | null,
  salePrice: 0,
  purchasePrice: 0,
  salesInvoicePolicy: 'ORDERED' as 'ORDERED' | 'DELIVERED',
  purchasePolicy: 'ORDERED' as 'ORDERED' | 'RECEIVED',
  trackingMethod: 'NONE' as 'NONE' | 'LOT' | 'SERIAL',
});

// Archive / Delete confirms
const archiveConfirmOpen = ref(false);
const deleteConfirmOpen = ref(false);

async function loadStockLevels(tpl: ProductTemplateDetailDto) {
  onHandByProduct.value = {};
  if (!hasInventory.value || tpl.productType !== 'GOODS' || tpl.variants.length === 0) return;
  try {
    const res = await inventoryApi.getStock({ search: tpl.skuPrefix, limit: 100 });
    const map: Record<string, string> = {};
    for (const row of res.items) {
      if (row.productId) map[row.productId] = `${parseFloat(row.onHand)} ${row.baseUomSymbol}`;
    }
    onHandByProduct.value = map;
  } catch {
    // Optional integration — ignore errors silently
  }
}

async function load() {
  loading.value = true;
  error.value = null;
  try {
    t.value = await variantsApi.getTemplate(route.params.id as string);
    workspace.updateTabTitle(`products:template:${t.value.id}`, t.value.name);
    for (const a of t.value.attributes) selected.value[a.id] ??= [];
    loadStockLevels(t.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the template';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'products-template-detail' && load(), { immediate: true });

async function openEdit() {
  if (!t.value) return;
  if (categories.value.length === 0) {
    categories.value = await productsApiService.getCategories().catch(() => []);
  }
  editForm.value = {
    name: t.value.name,
    skuPrefix: t.value.skuPrefix,
    categoryId: t.value.categoryId,
    salePrice: parseFloat(t.value.salePrice) || 0,
    purchasePrice: parseFloat(t.value.purchasePrice) || 0,
    salesInvoicePolicy: t.value.salesInvoicePolicy ?? 'ORDERED',
    purchasePolicy: t.value.purchasePolicy ?? 'ORDERED',
    trackingMethod: t.value.trackingMethod ?? 'NONE',
  };
  editOpen.value = true;
}

async function saveEdit() {
  if (!t.value) return;
  editBusy.value = true;
  error.value = null;
  try {
    t.value = await variantsApi.updateTemplate(t.value.id, {
      name: editForm.value.name.trim(),
      skuPrefix: editForm.value.skuPrefix.trim().toUpperCase(),
      categoryId: editForm.value.categoryId,
      salePrice: Number(editForm.value.salePrice) || 0,
      purchasePrice: Number(editForm.value.purchasePrice) || 0,
      salesInvoicePolicy: editForm.value.salesInvoicePolicy,
      purchasePolicy: editForm.value.purchasePolicy,
      trackingMethod: t.value.productType === 'GOODS' ? editForm.value.trackingMethod : 'NONE',
    });
    workspace.updateTabTitle(`products:template:${t.value.id}`, t.value.name);
    editOpen.value = false;
    notice.value = 'Template updated.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not update the template';
  } finally {
    editBusy.value = false;
  }
}

async function confirmToggleArchive() {
  if (!t.value) return;
  busy.value = true;
  error.value = null;
  try {
    const nextActive = !t.value.isActive;
    t.value = await variantsApi.updateTemplate(t.value.id, { isActive: nextActive });
    notice.value = nextActive ? 'Template restored.' : 'Template and its active variants archived.';
    archiveConfirmOpen.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not change template status';
    archiveConfirmOpen.value = false;
  } finally {
    busy.value = false;
  }
}

async function confirmDeleteTemplate() {
  if (!t.value) return;
  busy.value = true;
  error.value = null;
  try {
    await variantsApi.deleteTemplate(t.value.id);
    deleteConfirmOpen.value = false;
    open('/products/templates', 'Product Variants', 'mdi-shape-plus-outline', 'templates');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not delete template';
    deleteConfirmOpen.value = false;
  } finally {
    busy.value = false;
  }
}

const headerActions = computed<RecordAction[]>(() => {
  const tpl = t.value;
  if (!tpl) return [];
  const list: RecordAction[] = [];
  if (canUpdate.value) {
    list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: openEdit });
    list.push(
      tpl.isActive
        ? { id: 'archive', label: 'Archive', icon: 'mdi-archive-arrow-down-outline', danger: true, onClick: () => (archiveConfirmOpen.value = true) }
        : { id: 'restore', label: 'Restore', icon: 'mdi-restore', onClick: () => (archiveConfirmOpen.value = true) },
    );
  }
  if (canArchive.value && tpl.variantCount === 0) {
    list.push({ id: 'delete', label: 'Delete', icon: 'mdi-trash-can-outline', danger: true, onClick: () => (deleteConfirmOpen.value = true) });
  }
  return list;
});

/** Explicit selection only: the count is shown before anything is created. */
const combinations = computed(() => (t.value ? t.value.attributes.reduce((n, a) => n * (selected.value[a.id]?.length ?? 0), 1) : 0));
const existingKeys = computed(() => new Set((t.value?.variants ?? []).map((v) => v.values.map((x) => x.valueId).sort().join('.'))));
const newCount = computed(() => {
  if (!t.value || combinations.value === 0 || combinations.value > MAX_PER_RUN) return 0;
  let combos: string[][] = [[]];
  for (const a of t.value.attributes) combos = combos.flatMap((c) => (selected.value[a.id] ?? []).map((v) => [...c, v]));
  return combos.filter((c) => !existingKeys.value.has([...c].sort().join('.'))).length;
});

async function generate() {
  if (!t.value) return;
  busy.value = true;
  error.value = notice.value = null;
  try {
    const res = await variantsApi.generateVariants(t.value.id, { selections: t.value.attributes.map((a) => ({ attributeId: a.id, valueIds: selected.value[a.id] ?? [] })) });
    t.value = res.template;
    notice.value = `${res.created} variants created${res.skipped ? `, ${res.skipped} existing combinations skipped` : ''}.`;
    for (const a of t.value.attributes) selected.value[a.id] = [];
    loadStockLevels(t.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not create the variants';
  } finally {
    busy.value = false;
    confirmOpen.value = false;
  }
}

const columns = computed<DataTableColumn[]>(() => [
  { key: 'sku', label: 'SKU', width: '200px' },
  ...(t.value?.attributes ?? []).map((a) => ({ key: `attr:${a.id}`, label: a.name, width: '130px' })),
  { key: 'barcode', label: 'Barcode', width: '150px' },
  { key: 'salePrice', label: 'Sales price', width: '140px' },
  ...(hasInventory.value && t.value?.productType === 'GOODS' ? [{ key: 'onHand', label: 'On hand', width: '120px' }] : []),
]);
const rows = computed(() => (t.value?.variants ?? []).map((v) => ({ ...v, id: v.productId })));
const valueOf = (v: VariantDto, attributeId: string) => v.values.find((x) => x.attributeId === attributeId)?.valueName ?? '—';
const openVariant = (v: VariantDto) => open(`/products/${v.productId}`, v.name, 'mdi-package-variant-closed', 'rel-variant', v.productId);

// Stock and prices of the variants in Retail (inert when Retail is not installed)
const openRetail = useTabNavigation('retail');
const smartButtons = computed<SmartButtonItem[]>(() => {
  const tpl = t.value;
  if (!tpl) return [];
  return [
    {
      id: `tpl-retail-${tpl.id}`,
      icon: 'mdi-view-grid-outline',
      label: 'Stock and prices',
      count: tpl.variantCount,
      module: 'retail',
      permission: 'retail.read',
      onClick: () => openRetail(`/retail/catalog?templateId=${tpl.id}`, 'Catalog', 'mdi-view-grid-outline', 'catalog', `templateId=${tpl.id}`),
    },
  ];
});
const ACTIVE_TONE = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const ARCHIVED_TONE = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !t" :rows="4" :columns="4" />
    <EmptyState v-else-if="error && !t" icon="mdi-alert-circle-outline" title="The template could not be loaded" :description="error" />
    <template v-else-if="t">
      <RecordHeader
        :title="t.name"
        :subtitle="`${t.skuPrefix}, ${t.attributeNames.join(' × ')}, base price ${formatIdr(t.salePrice)}, ${t.baseUomName}`"
        :status="t.isActive ? ACTIVE_TONE : ARCHIVED_TONE"
        :actions="headerActions"
        :smart-buttons="smartButtons"
      />
      <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

      <section v-if="auth.hasPermission('products.create') && t.isActive" class="wp-card mb-4" aria-label="Create variants">
        <h2 class="wp-section-title">Create variants</h2>
        <p class="wp-hint mb-3">Select only the values you actually sell. Existing combinations are skipped; at most {{ MAX_PER_RUN }} combinations per run.</p>
        <div v-for="a in t.attributes" :key="a.id" class="axis">
          <span class="axis-name">{{ a.name }}</span>
          <div class="axis-values">
            <label v-for="v in a.values" :key="v.id" class="value">
              <input v-model="selected[a.id]" type="checkbox" :value="v.id" />
              <span>{{ v.name }}</span>
              <span v-if="v.priceExtra && Number(v.priceExtra) !== 0" class="price-extra">
                ({{ Number(v.priceExtra) > 0 ? '+' : '' }}{{ formatIdr(v.priceExtra) }})
              </span>
            </label>
            <button type="button" class="link-btn" @click="selected[a.id] = a.values.map((v) => v.id)">all</button>
            <button type="button" class="link-btn" @click="selected[a.id] = []">clear</button>
          </div>
        </div>
        <div class="wp-toolbar mt-3">
          <span :class="combinations > MAX_PER_RUN ? 'wp-negative' : 'wp-muted'">
            {{ combinations > MAX_PER_RUN ? `${combinations} combinations exceed the limit of ${MAX_PER_RUN}` : `${combinations} combinations, ${newCount} new variants` }}
          </span>
          <v-spacer />
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-shape-plus-outline" :disabled="newCount === 0 || combinations > MAX_PER_RUN" @click="confirmOpen = true">Create {{ newCount }} variants</v-btn>
        </div>
      </section>

      <h2 class="wp-section-title">Variants ({{ t.variantCount }})</h2>
      <DataTable :columns="columns" :rows="rows" hide-pagination empty-icon="mdi-shape-outline" empty-title="No variants yet" empty-description="Select attribute values above, then create the variants." @row-click="openVariant">
        <template #cell:sku="{ item }"><span class="wp-code">{{ item.sku ?? '—' }}</span><span v-if="!item.isActive" class="wp-muted">, archived</span></template>
        <template v-for="a in t.attributes" :key="a.id" #[`cell:attr:${a.id}`]="{ item }">{{ valueOf(item, a.id) }}</template>
        <template #cell:barcode="{ item }"><span class="wp-muted">{{ item.barcode ?? 'Set on the product' }}</span></template>
        <template #cell:salePrice="{ item }"><span class="wp-num">{{ formatIdr(item.salePrice) }}</span></template>
        <template #cell:onHand="{ item }"><span class="wp-num">{{ onHandByProduct[item.productId] ?? '0' }}</span></template>
      </DataTable>
      <p class="wp-hint mt-2">Open a variant to change its barcode, price or status on the product page.</p>

      <v-dialog v-model="editOpen" max-width="560" persistent>
        <v-card class="pa-2">
          <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
            <span class="text-h6">Edit template</span>
            <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="editOpen = false" />
          </v-card-title>
          <v-card-text class="px-4 py-2">
            <v-row dense>
              <v-col cols="12" sm="7">
                <v-text-field v-model="editForm.name" label="Template name *" variant="outlined" density="comfortable" maxlength="200" />
              </v-col>
              <v-col cols="12" sm="5">
                <v-text-field v-model="editForm.skuPrefix" label="SKU prefix *" variant="outlined" density="comfortable" maxlength="20" />
              </v-col>
              <v-col cols="12">
                <v-select
                  v-model="editForm.categoryId"
                  :items="categories.map((c) => ({ value: c.id, title: c.completeName || c.name }))"
                  label="Category"
                  clearable
                  variant="outlined"
                  density="comfortable"
                />
              </v-col>
              <v-col cols="12" sm="6">
                <v-text-field v-model.number="editForm.salePrice" type="number" min="0" label="Base sales price" prefix="Rp" variant="outlined" density="comfortable" />
              </v-col>
              <v-col cols="12" sm="6">
                <v-text-field v-model.number="editForm.purchasePrice" type="number" min="0" label="Base purchase price" prefix="Rp" variant="outlined" density="comfortable" />
              </v-col>
              <v-col v-if="t.productType === 'GOODS'" cols="12" sm="6">
                <v-select
                  v-model="editForm.salesInvoicePolicy"
                  :items="[{ value: 'ORDERED', title: 'Ordered quantities' }, { value: 'DELIVERED', title: 'Delivered quantities' }]"
                  label="Sales invoicing policy"
                  variant="outlined"
                  density="comfortable"
                />
              </v-col>
              <v-col v-if="t.productType === 'GOODS'" cols="12" sm="6">
                <v-select
                  v-model="editForm.purchasePolicy"
                  :items="[{ value: 'ORDERED', title: 'Ordered quantities' }, { value: 'RECEIVED', title: 'Received quantities' }]"
                  label="Purchase billing policy"
                  variant="outlined"
                  density="comfortable"
                />
              </v-col>
              <v-col v-if="t.productType === 'GOODS'" cols="12">
                <v-select
                  v-model="editForm.trackingMethod"
                  :items="[{ value: 'NONE', title: 'No tracking' }, { value: 'LOT', title: 'By unique lots' }, { value: 'SERIAL', title: 'By unique serial number' }]"
                  label="Inventory tracking (for new variants)"
                  variant="outlined"
                  density="comfortable"
                />
              </v-col>
            </v-row>
          </v-card-text>
          <v-card-actions class="px-4 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" :disabled="editBusy" @click="editOpen = false">Cancel</v-btn>
            <v-btn color="primary" variant="flat" class="text-none" :loading="editBusy" @click="saveEdit">Save</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <ConfirmDialog
        v-model="confirmOpen"
        :title="`Create ${newCount} variants?`"
        message="Each variant becomes its own product with a SKU built from the prefix and the value codes. Variants are never deleted automatically; archive unused ones on the product page."
        confirm-text="Create variants"
        icon="mdi-shape-plus-outline"
        :loading="busy"
        @confirm="generate"
      />

      <ConfirmDialog
        v-model="archiveConfirmOpen"
        :title="t.isActive ? 'Archive template?' : 'Restore template?'"
        :message="t.isActive
          ? `Archive '${t.name}' and all of its active variants? Existing transaction history is kept.`
          : `Restore '${t.name}' so new variants can be generated again?`"
        :confirm-text="t.isActive ? 'Archive' : 'Restore'"
        :color="t.isActive ? 'error' : 'primary'"
        :icon="t.isActive ? 'mdi-archive-arrow-down-outline' : 'mdi-restore'"
        :loading="busy"
        @confirm="confirmToggleArchive"
      />

      <ConfirmDialog
        v-model="deleteConfirmOpen"
        title="Delete template?"
        :message="`Permanently delete template '${t.name}'?`"
        confirm-text="Delete"
        color="error"
        icon="mdi-trash-can-outline"
        :loading="busy"
        @confirm="confirmDeleteTemplate"
      />
    </template>
  </div>
</template>

<style scoped>
.axis {
  display: flex;
  gap: 12px;
  padding: 8px 0;
  border-top: 1px solid var(--erp-divider);
}

.axis-name {
  width: 120px;
  flex-shrink: 0;
  font-weight: 600;
  font-size: 13px;
}

.axis-values {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: center;
}

.value {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  cursor: pointer;
}

.value input {
  accent-color: var(--erp-primary);
}

.price-extra {
  font-size: 12px;
  color: var(--erp-primary-hover);
  font-weight: 500;
}

.link-btn {
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  color: var(--erp-primary-hover);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.link-btn:focus-visible,
.value input:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
