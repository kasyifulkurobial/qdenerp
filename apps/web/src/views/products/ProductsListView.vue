<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ProductListItemDto } from '@nusa-erp/core-manifest';
import { useProductsStore, type ProductsQueryParams } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ProductFormModal from './ProductFormModal.vue';

const route = useRoute();
const router = useRouter();
const productsStore = useProductsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

// Filter presets
type FilterPreset = 'all' | 'goods' | 'service' | 'can_sell' | 'can_purchase' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Produk', icon: 'mdi-package-variant-closed' },
  { id: 'goods', label: 'Barang Fisik', icon: 'mdi-cube-outline' },
  { id: 'service', label: 'Jasa / Layanan', icon: 'mdi-briefcase-outline' },
  { id: 'can_sell', label: 'Dapat Dijual', icon: 'mdi-cart-outline' },
  { id: 'can_purchase', label: 'Dapat Dibeli', icon: 'mdi-shopping-outline' },
  { id: 'archived', label: 'Arsip', icon: 'mdi-archive-outline' },
];

const searchQuery = ref('');
const selectedCategoryId = ref<string>('');
const sortBy = ref<'name' | 'createdAt' | 'salePrice' | 'internalReference'>('name');
const sortOrder = ref<'asc' | 'desc'>('asc');
const currentPage = ref(1);
const pageSize = ref(20);

// Modals
const isFormModalOpen = ref(false);
const selectedProductForEdit = ref<any | null>(null);

const isArchiveModalOpen = ref(false);
const productToArchiveOrRestore = ref<ProductListItemDto | null>(null);
const archiveActionType = ref<'archive' | 'restore'>('archive');

// Permission checks
const canCreate = computed(() => authStore.hasPermission('products.create'));
const canUpdate = computed(() => authStore.hasPermission('products.update'));
const canArchive = computed(() => authStore.hasPermission('products.archive'));

// Columns definition
const columns: DataTableColumn[] = [
  { key: 'name', label: 'Nama Produk / SKU', sortable: true },
  { key: 'productType', label: 'Tipe', width: '110px' },
  { key: 'categoryName', label: 'Kategori' },
  { key: 'salePrice', label: 'Harga Jual', align: 'right', sortable: true },
  { key: 'baseUomSymbol', label: 'Satuan', width: '90px', align: 'center' },
  { key: 'isActive', label: 'Status', width: '110px', align: 'center' },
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

function onFilterChange(val: string) {
  activePreset.value = val as FilterPreset;
  currentPage.value = 1;
  loadData();
}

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

function openCreateModal() {
  workspaceStore.openTab({
    moduleId: 'products',
    viewId: 'product-new',
    title: 'Produk Baru',
    icon: 'mdi-plus-box-outline',
    path: '/products/new',
    closable: true,
  });
  router.push('/products/new');
}

function openEditModal(product: ProductListItemDto) {
  workspaceStore.openTab({
    moduleId: 'products',
    viewId: 'product-edit',
    recordId: product.id,
    title: `Edit: ${product.name}`,
    icon: 'mdi-pencil-box-outline',
    path: `/products/${product.id}/edit`,
    closable: true,
  });
  router.push(`/products/${product.id}/edit`);
}

function openArchiveModal(product: ProductListItemDto, action: 'archive' | 'restore') {
  productToArchiveOrRestore.value = product;
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

async function handleConfirmArchive() {
  if (!productToArchiveOrRestore.value) return;
  const id = productToArchiveOrRestore.value.id;

  if (archiveActionType.value === 'archive') {
    await productsStore.archiveProduct(id);
  } else {
    await productsStore.restoreProduct(id);
  }

  isArchiveModalOpen.value = false;
  productToArchiveOrRestore.value = null;
  loadData();
}

function openProductDetail(product: ProductListItemDto) {
  const tabTitle = product.internalReference
    ? `${product.internalReference} - ${product.name}`
    : product.name;

  workspaceStore.openTab({
    moduleId: 'products',
    viewId: 'product-detail',
    recordId: product.id,
    title: tabTitle,
    icon: product.productType === 'SERVICE' ? 'mdi-briefcase-outline' : 'mdi-cube-outline',
    path: `/products/${product.id}`,
    closable: true,
  });

  router.push(`/products/${product.id}`);
}

onMounted(() => {
  productsStore.fetchCategories();
  loadData();
});
</script>

<template>
  <div class="products-list-container">
    <!-- Header Section -->
    <header class="products-header">
      <div class="header-main-row">
        <div>
          <h1 class="page-title">Katalog Produk & Layanan</h1>
          <p class="page-subtitle">
            Master data barang fisik, inventaris, jasa, penomoran SKU, dan harga standar.
          </p>
        </div>

        <div class="header-actions">
          <v-btn
            v-if="canCreate"
            color="#79A88B"
            theme="dark"
            rounded="lg"
            elevation="0"
            prepend-icon="mdi-plus"
            class="text-none font-weight-medium"
            @click="openCreateModal"
          >
            Buat Produk
          </v-btn>
        </div>
      </div>

      <!-- Toolbar Row: Preset Filters & Search with Category Dropdown -->
      <div class="toolbar-row">
        <FilterToolbar
          v-model="activePreset"
          :options="filterOptions"
          @change="onFilterChange"
        />

        <div class="right-filters">
          <!-- Category Select -->
          <div class="category-filter-box">
            <select
              v-model="selectedCategoryId"
              class="category-select"
              aria-label="Filter Kategori"
            >
              <option value="">Semua Kategori</option>
              <option
                v-for="cat in productsStore.categories"
                :key="cat.id"
                :value="cat.id"
              >
                {{ cat.name }}
              </option>
            </select>
          </div>

          <SearchField
            v-model="searchQuery"
            placeholder="Cari produk, SKU, barcode..."
            :loading="productsStore.isLoading"
            @search="onSearch"
          />
        </div>
      </div>
    </header>

    <!-- Error Banner -->
    <div v-if="productsStore.error" class="alert-banner">
      <v-icon icon="mdi-alert-circle-outline" size="18" color="#C65E5E" class="mr-2" />
      <span>{{ productsStore.error }}</span>
      <v-btn
        variant="text"
        size="small"
        color="#79A88B"
        class="text-none ml-auto"
        @click="loadData"
      >
        Coba Lagi
      </v-btn>
    </div>

    <!-- Reusable Data Table -->
    <main class="table-content-area">
      <DataTable
        :columns="columns"
        :rows="productsStore.products"
        :loading="productsStore.isLoading"
        :total="productsStore.total"
        :page="productsStore.page"
        :limit="productsStore.limit"
        :sort-by="sortBy"
        :sort-order="sortOrder"
        empty-title="Belum Ada Produk Ditemukan"
        empty-description="Tidak ditemukan produk atau layanan yang sesuai dengan filter atau kata kunci pencarian Anda."
        :empty-action-label="canCreate ? 'Buat Produk Baru' : undefined"
        @sort="onSort"
        @update:page="currentPage = $event; loadData()"
        @update:limit="pageSize = $event; currentPage = 1; loadData()"
        @row-click="openProductDetail"
        @empty-action="openCreateModal"
      >
        <!-- Custom Cell: Name -->
        <template #cell:name="{ item }">
          <div class="product-name-cell">
            <div class="product-avatar" :class="item.productType === 'SERVICE' ? 'avatar-service' : 'avatar-goods'">
              <v-icon
                :icon="item.productType === 'SERVICE' ? 'mdi-briefcase-outline' : 'mdi-cube-outline'"
                size="16"
              />
            </div>
            <div>
              <div class="product-title">{{ item.name }}</div>
              <div class="product-subtext">
                <span v-if="item.internalReference" class="sku-tag">
                  {{ item.internalReference }}
                </span>
                <span v-if="item.barcode" class="barcode-tag">
                  <v-icon icon="mdi-barcode" size="12" class="mr-0.5" />
                  {{ item.barcode }}
                </span>
              </div>
            </div>
          </div>
        </template>

        <!-- Custom Cell: Product Type -->
        <template #cell:productType="{ item }">
          <span class="type-pill" :class="item.productType === 'SERVICE' ? 'type-service' : 'type-goods'">
            {{ item.productType === 'SERVICE' ? 'Jasa' : 'Barang Fisik' }}
          </span>
        </template>

        <!-- Custom Cell: Category -->
        <template #cell:categoryName="{ item }">
          <span v-if="item.categoryName" class="category-text">
            {{ item.categoryName }}
          </span>
          <span v-else class="text-muted">-</span>
        </template>

        <!-- Custom Cell: Sale Price -->
        <template #cell:salePrice="{ item }">
          <span class="price-text">
            {{ productsStore.formatIDR(item.salePrice) }}
          </span>
        </template>

        <!-- Custom Cell: Base UoM -->
        <template #cell:baseUomSymbol="{ item }">
          <span class="uom-tag">
            {{ item.baseUomSymbol }}
          </span>
        </template>

        <!-- Custom Cell: Status -->
        <template #cell:isActive="{ item }">
          <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
        </template>

        <!-- Actions Slot -->
        <template #actions="{ item }">
          <div class="actions-group">
            <v-btn
              v-if="canUpdate"
              icon="mdi-pencil-outline"
              size="x-small"
              variant="text"
              color="#63776B"
              title="Ubah Produk"
              @click.stop="openEditModal(item)"
            />
            <v-btn
              v-if="canArchive"
              :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
              size="x-small"
              variant="text"
              :color="item.isActive ? '#819187' : '#438A65'"
              :title="item.isActive ? 'Arsipkan Produk' : 'Aktifkan Kembali'"
              @click.stop="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
            />
          </div>
        </template>
      </DataTable>
    </main>

    <!-- Create / Edit Modal -->
    <ProductFormModal
      v-model="isFormModalOpen"
      :product="selectedProductForEdit"
      @saved="loadData"
    />

    <!-- Archive / Restore Confirmation Dialog -->
    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Konfirmasi Arsip Produk' : 'Pulihkan Produk'"
      :message="archiveActionType === 'archive'
        ? `Apakah Anda yakin ingin mengarsipkan produk '${productToArchiveOrRestore?.name}'? Produk tidak akan dapat dipilih dalam transaksi penjualan baru.`
        : `Apakah Anda yakin ingin mengaktifkan kembali produk '${productToArchiveOrRestore?.name}' ke katalog aktif?`"
      :confirm-text="archiveActionType === 'archive' ? 'Ya, Arsipkan' : 'Ya, Pulihkan'"
      :color="archiveActionType === 'archive' ? '#C65E5E' : '#79A88B'"
      :icon="archiveActionType === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
      :loading="productsStore.isSaving"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.products-list-container {
  min-height: 100%;
  background-color: var(--erp-background, #FAFAF6);
}

.products-header {
  padding: 20px 24px 16px;
  background-color: var(--erp-surface, #FFFFFF);
  border-bottom: 1px solid var(--erp-border, #E4EAE3);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.header-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.page-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary, #344C40);
  margin: 0;
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary, #63776B);
  margin: 4px 0 0 0;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.right-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.category-filter-box {
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border, #E4EAE3);
  border-radius: var(--erp-radius-md, 8px);
  padding: 0 8px;
  height: 38px;
  display: flex;
  align-items: center;
}

.category-select {
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  color: var(--erp-text-primary, #344C40);
  cursor: pointer;
}

.table-content-area {
  padding: 20px 24px;
}

.alert-banner {
  margin: 16px 24px 0;
  display: flex;
  align-items: center;
  padding: 10px 16px;
  background-color: var(--erp-status-error-bg, #FAEEEE);
  border: 1px solid rgba(198, 94, 94, 0.2);
  border-radius: var(--erp-radius-md, 8px);
  color: #C65E5E;
  font-size: 13px;
}

.product-name-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.product-avatar {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.avatar-goods {
  background-color: var(--erp-primary-soft, #EAF3EB);
  color: var(--erp-primary, #79A88B);
}

.avatar-service {
  background-color: #FDF6E9;
  color: #B88636;
}

.product-title {
  font-weight: 600;
  color: var(--erp-text-primary, #344C40);
}

.product-subtext {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}

.sku-tag {
  font-family: monospace;
  font-size: 11px;
  background: var(--erp-hover, #F2F6F0);
  color: var(--erp-text-primary, #344C40);
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--erp-border, #E4EAE3);
}

.barcode-tag {
  font-size: 11px;
  color: var(--erp-text-muted, #819187);
  display: inline-flex;
  align-items: center;
}

.type-pill {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 12px;
}

.type-goods {
  background-color: var(--erp-primary-soft, #EAF3EB);
  color: var(--erp-text-primary, #344C40);
}

.type-service {
  background-color: #FDF6E9;
  color: #8C6220;
}

.price-text {
  font-weight: 600;
  color: var(--erp-text-primary, #344C40);
}

.uom-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-text-secondary, #63776B);
  background: #F3F5F2;
  padding: 2px 6px;
  border-radius: 4px;
}

.text-muted {
  color: var(--erp-text-muted, #819187);
}

.actions-group {
  display: flex;
  align-items: center;
  gap: 4px;
  justify-content: flex-end;
}
</style>
