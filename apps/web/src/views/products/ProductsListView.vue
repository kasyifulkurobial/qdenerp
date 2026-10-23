<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { ProductListItemDto } from '@nusa-erp/core-manifest';
import { useProductsStore, type ProductsQueryParams } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('products');

// Filter presets
type FilterPreset = 'all' | 'goods' | 'service' | 'can_sell' | 'can_purchase' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'goods', label: 'Barang' },
  { id: 'service', label: 'Jasa' },
  { id: 'can_sell', label: 'Dapat dijual' },
  { id: 'can_purchase', label: 'Dapat dibeli' },
  { id: 'archived', label: 'Arsip' },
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
  { key: 'name', label: 'Produk', sortable: true },
  { key: 'internalReference', label: 'SKU', width: '150px', sortable: true },
  { key: 'productType', label: 'Tipe', width: '100px' },
  { key: 'categoryName', label: 'Kategori', width: '180px' },
  { key: 'salePrice', label: 'Harga jual', width: '150px', sortable: true },
  { key: 'baseUomSymbol', label: 'Satuan', width: '90px' },
  { key: 'isActive', label: 'Status', width: '110px' },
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
  open('/products/new', 'Produk Baru', 'mdi-plus-box-outline', 'product-new');
}

function openEdit(product: ProductListItemDto) {
  open(`/products/${product.id}/edit`, `Ubah ${product.name}`, 'mdi-pencil-box-outline', 'product-edit', product.id);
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
  if (!ok) actionError.value = productsStore.error || 'Perubahan status produk gagal';
  loadData();
}

function openProductDetail(product: ProductListItemDto) {
  const title = product.internalReference ? `${product.internalReference} - ${product.name}` : product.name;
  open(`/products/${product.id}`, title, product.productType === 'SERVICE' ? 'mdi-briefcase-outline' : 'mdi-cube-outline', 'product-detail', product.id);
}

const categoryItems = computed(() => [
  { id: '', title: 'Semua kategori' },
  ...productsStore.categories.map((c) => ({ id: c.id, title: c.name })),
]);

const archiveName = computed(() => productToArchiveOrRestore.value?.name ?? '');

onMounted(() => {
  productsStore.fetchCategories();
  loadData();
});
</script>


<template>
  <div class="wp-page products-list">
    <PageHeader title="Produk" subtitle="Barang dan jasa beserta SKU, kategori, satuan, dan harga standar.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" variant="flat" class="text-none" prepend-icon="mdi-plus" @click="openCreate">Produk Baru</v-btn>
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
          aria-label="Filter kategori"
          class="category-filter"
        />
        <SearchField v-model="searchQuery" placeholder="Cari nama, SKU, atau barcode…" :loading="productsStore.isLoading" @search="onSearch" />
      </template>
    </FilterToolbar>

    <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ actionError }}
    </v-alert>
    <v-alert v-if="productsStore.error && !actionError" type="error" variant="tonal" density="compact" class="mb-4">
      {{ productsStore.error }}
      <template #append>
        <v-btn variant="text" size="small" class="text-none" @click="loadData">Coba lagi</v-btn>
      </template>
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="productsStore.products"
      :loading="productsStore.isLoading"
      :total="productsStore.total"
      :page="productsStore.page"
      :limit="productsStore.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-package-variant-closed"
      empty-title="Tidak ada produk"
      empty-description="Tidak ada produk atau jasa yang sesuai dengan filter atau kata kunci."
      :empty-action-label="canCreate ? 'Buat Produk' : undefined"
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
      <template #cell:productType="{ item }">{{ item.productType === 'SERVICE' ? 'Jasa' : 'Barang' }}</template>
      <template #cell:categoryName="{ item }">
        <span v-if="item.categoryName">{{ item.categoryName }}</span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:salePrice="{ item }"><span class="wp-num">{{ productsStore.formatIDR(item.salePrice) }}</span></template>
      <template #cell:baseUomSymbol="{ item }">{{ item.baseUomSymbol }}</template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'archived'" /></template>

      <template v-if="canUpdate || canArchive" #actions="{ item }">
        <v-tooltip v-if="canUpdate" text="Ubah produk" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Ubah produk" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip v-if="canArchive" :text="item.isActive ? 'Arsipkan produk' : 'Pulihkan produk'" location="top">
          <template #activator="{ props: tip }">
            <v-btn
              v-bind="tip"
              :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
              size="small"
              variant="text"
              :aria-label="item.isActive ? 'Arsipkan produk' : 'Pulihkan produk'"
              @click="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
            />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Arsipkan produk?' : 'Pulihkan produk?'"
      :message="archiveActionType === 'archive'
        ? `Produk '${archiveName}' tidak dapat dipilih lagi pada transaksi baru. Riwayat datanya tetap tersimpan.`
        : `Produk '${archiveName}' akan aktif kembali dan dapat dipilih pada transaksi.`"
      :confirm-text="archiveActionType === 'archive' ? 'Arsipkan' : 'Pulihkan'"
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
</style>
