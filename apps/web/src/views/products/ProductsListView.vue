<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { ProductListItemDto } from '@nusa-erp/core-manifest';
import { useProductsStore, type ProductsQueryParams } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('products');

const currentViewMode = ref<ViewMode>('list');

// Filter presets
type FilterPreset = 'all' | 'goods' | 'service' | 'can_sell' | 'can_purchase' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'goods', label: 'Goods' },
  { id: 'service', label: 'Services' },
  { id: 'can_sell', label: 'Can be sold' },
  { id: 'can_purchase', label: 'Can be purchased' },
  { id: 'archived', label: 'Archived' },
];

const searchQuery = ref('');
const selectedCategoryId = ref<string>('');
const sortBy = ref<'name' | 'createdAt' | 'salePrice' | 'internalReference'>('name');
const sortOrder = ref<'asc' | 'desc'>('asc');
const currentPage = ref(1);
const pageSize = ref(20);

const isArchiveModalOpen = ref(false);
const productToArchiveOrRestore = ref<ProductListItemDto | null>(null);
const archiveActionType = ref<'archive' | 'restore'>('archive');
const actionError = ref<string | null>(null);

// Permission checks
const canCreate = computed(() => authStore.hasPermission('products.create'));
const canUpdate = computed(() => authStore.hasPermission('products.update'));
const canArchive = computed(() => authStore.hasPermission('products.archive'));

// Columns definition
const columns: DataTableColumn[] = [
  { key: 'name', label: 'Product', sortable: true },
  { key: 'internalReference', label: 'SKU', width: '150px', sortable: true },
  { key: 'productType', label: 'Type', width: '90px' },
  { key: 'categoryName', label: 'Category', width: '160px' },
  { key: 'salePrice', label: 'Sales price', width: '140px', sortable: true },
  { key: 'purchasePrice', label: 'Cost', width: '140px' },
  { key: 'baseUomSymbol', label: 'Unit', width: '80px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];

function buildQueryParams(): ProductsQueryParams {
  const params: ProductsQueryParams = {
    search: searchQuery.value.trim() || undefined,
    categoryId: selectedCategoryId.value || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  switch (activePreset.value) {
    case 'goods':
      params.productType = 'GOODS';
      params.isActive = true;
      break;
    case 'service':
      params.productType = 'SERVICE';
      params.isActive = true;
      break;
    case 'can_sell':
      params.canBeSold = true;
      params.isActive = true;
      break;
    case 'can_purchase':
      params.canBePurchased = true;
      params.isActive = true;
      break;
    case 'archived':
      params.isActive = false;
      break;
    case 'all':
    default:
      params.isActive = true;
      break;
  }

  return params;
}

async function loadData() {
  await productsStore.fetchProducts(buildQueryParams());
}

// Watch filters
watch([activePreset, selectedCategoryId], () => {
  currentPage.value = 1;
  loadData();
});

function onSearch(query: string) {
  searchQuery.value = query;
  currentPage.value = 1;
  loadData();
}

function onSort(columnKey: string) {
  if (sortBy.value === columnKey) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = columnKey as 'name' | 'createdAt' | 'salePrice' | 'internalReference';
    sortOrder.value = 'asc';
  }
  loadData();
}

function openCreate() {
  open('/products/new', 'New Product', 'mdi-plus-box-outline', 'product-new');
}

function openEdit(product: ProductListItemDto) {
  open(`/products/${product.id}/edit`, `Edit ${product.name}`, 'mdi-pencil-box-outline', 'product-edit', product.id);
}

function openArchiveModal(product: ProductListItemDto, action: 'archive' | 'restore') {
  productToArchiveOrRestore.value = product;
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

async function handleConfirmArchive() {
  if (!productToArchiveOrRestore.value) return;
  const id = productToArchiveOrRestore.value.id;
  actionError.value = null;

  const ok = archiveActionType.value === 'archive' ? await productsStore.archiveProduct(id) : await productsStore.restoreProduct(id);

  isArchiveModalOpen.value = false;
  productToArchiveOrRestore.value = null;
  if (!ok) actionError.value = productsStore.error || 'Could not change the product status';
  loadData();
}

function openProductDetail(product: ProductListItemDto) {
  const title = product.internalReference ? `${product.internalReference} - ${product.name}` : product.name;
  open(`/products/${product.id}`, title, product.productType === 'SERVICE' ? 'mdi-briefcase-outline' : 'mdi-cube-outline', 'product-detail', product.id);
}

const categoryItems = computed(() => [
  { id: '', title: 'All categories' },
  ...productsStore.categories.map((c) => ({ id: c.id, title: c.completeName || c.name })),
]);

const archiveName = computed(() => productToArchiveOrRestore.value?.name ?? '');

onMounted(() => {
  productsStore.fetchCategories();
  loadData();
});
</script>


<template>
  <div class="wp-page products-list">
    <PageHeader title="Products" subtitle="Goods and services with their SKU, category, unit and standard prices.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" variant="flat" class="text-none" prepend-icon="mdi-plus" @click="openCreate">New product</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4">
      <template #append>
        <v-select
          v-model="selectedCategoryId"
          :items="categoryItems"
          item-title="title"
          item-value="id"
          density="compact"
          hide-details
          aria-label="Category filter"
          class="category-filter"
        />
        <SearchField v-model="searchQuery" placeholder="Search name, SKU or barcode…" :loading="productsStore.isLoading" @search="onSearch" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'grid']" />
      </template>
    </FilterToolbar>

    <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ actionError }}
    </v-alert>
    <v-alert v-if="productsStore.error && !actionError" type="error" variant="tonal" density="compact" class="mb-4">
      {{ productsStore.error }}
      <template #append>
        <v-btn variant="text" size="small" class="text-none" @click="loadData">Try again</v-btn>
      </template>
    </v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="productsStore.products"
      :loading="productsStore.isLoading"
      :total="productsStore.total"
      :page="productsStore.page"
      :limit="productsStore.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-package-variant-closed"
      empty-title="No products"
      empty-description="No goods or services match the filter or search."
      :empty-action-label="canCreate ? 'New product' : undefined"
      @sort="onSort"
      @update:page="currentPage = $event; loadData()"
      @update:limit="pageSize = $event; currentPage = 1; loadData()"
      @row-click="openProductDetail"
      @empty-action="openCreate"
    >
      <template #cell:name="{ item }">
        <div class="wp-strong">{{ item.name }}</div>
        <div v-if="item.barcode" class="wp-muted wp-num">{{ item.barcode }}</div>
      </template>
      <template #cell:internalReference="{ item }">
        <span :class="item.internalReference ? 'wp-code' : 'wp-muted'">{{ item.internalReference || '—' }}</span>
      </template>
      <template #cell:productType="{ item }">{{ item.productType === 'SERVICE' ? 'Service' : 'Goods' }}</template>
      <template #cell:categoryName="{ item }">
        <span v-if="item.categoryName">{{ item.categoryName }}</span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:salePrice="{ item }"><span class="wp-num">{{ productsStore.formatIDR(item.salePrice) }}</span></template>
      <template #cell:purchasePrice="{ item }"><span class="wp-num wp-muted">{{ productsStore.formatIDR(item.purchasePrice) }}</span></template>
      <template #cell:baseUomSymbol="{ item }">{{ item.baseUomSymbol }}</template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'archived'" /></template>

      <template v-if="canUpdate || canArchive" #actions="{ item }">
        <v-tooltip v-if="canUpdate" text="Edit product" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit product" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip v-if="canArchive" :text="item.isActive ? 'Archive product' : 'Restore product'" location="top">
          <template #activator="{ props: tip }">
            <v-btn
              v-bind="tip"
              :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
              size="small"
              variant="text"
              :aria-label="item.isActive ? 'Archive product' : 'Restore product'"
              @click="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
            />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <template v-else>
      <EmptyState
        v-if="!productsStore.isLoading && productsStore.products.length === 0"
        icon="mdi-package-variant-closed"
        title="No products"
        description="No goods or services match the filter or search."
        :action-label="canCreate ? 'New product' : undefined"
        @action="openCreate"
      />
      <div v-else class="product-grid">
        <div
          v-for="item in productsStore.products"
          :key="item.id"
          class="product-card"
          @click="openProductDetail(item)"
        >
          <div class="product-card-top">
            <v-icon
              :icon="item.productType === 'SERVICE' ? 'mdi-briefcase-outline' : 'mdi-cube-outline'"
              size="24"
              class="product-type-icon"
            />
            <span :class="item.internalReference ? 'wp-code' : 'wp-muted text-caption'">
              {{ item.internalReference || 'No SKU' }}
            </span>
            <v-spacer />
            <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
          </div>
          <div class="product-name" :title="item.name">{{ item.name }}</div>
          <div class="product-cat wp-muted text-caption">
            {{ item.categoryName || 'Uncategorized' }}
          </div>
          <div class="product-card-bottom mt-auto">
            <span class="product-price wp-num wp-strong">{{ productsStore.formatIDR(item.salePrice) }}</span>
            <span class="product-uom wp-muted text-caption">/ {{ item.baseUomSymbol }}</span>
          </div>
        </div>
      </div>
      <PaginationControl
        v-if="productsStore.total > 0"
        class="mt-4"
        :total="productsStore.total"
        :page="productsStore.page"
        :limit="productsStore.limit"
        :disabled="productsStore.isLoading"
        @update:page="currentPage = $event; loadData()"
        @update:limit="pageSize = $event; currentPage = 1; loadData()"
      />
    </template>

    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Archive product?' : 'Restore product?'"
      :message="archiveActionType === 'archive'
        ? `'${archiveName}' can no longer be selected in new documents. Its history is kept.`
        : `'${archiveName}' becomes active again and can be selected in documents.`"
      :confirm-text="archiveActionType === 'archive' ? 'Archive' : 'Restore'"
      :color="archiveActionType === 'archive' ? 'error' : 'primary'"
      :icon="archiveActionType === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
      :loading="productsStore.isSaving"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.products-list {
  padding: 20px var(--erp-page-pad);
}

.category-filter {
  flex: 0 1 200px;
  min-width: 160px;
}

.product-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 14px;
}

.product-card {
  display: flex;
  flex-direction: column;
  padding: 14px;
  min-height: 140px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
}

.product-card:hover {
  transform: translateY(-2px);
  border-color: var(--erp-primary);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
}

.product-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.product-type-icon {
  color: var(--erp-primary);
  opacity: 0.85;
}

.product-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
  line-height: 1.3;
  margin-bottom: 4px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.product-cat {
  margin-bottom: 12px;
}

.product-card-bottom {
  display: flex;
  align-items: baseline;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--erp-border);
}

.product-price {
  font-size: 15px;
  color: var(--erp-primary-active);
}

@media (prefers-reduced-motion: reduce) {
  .product-card,
  .product-card:hover {
    transition: none;
    transform: none;
  }
}
</style>
