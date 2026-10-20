<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ProductDetailDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ProductFormModal from './ProductFormModal.vue';
import ProductArchiveModal from './ProductArchiveModal.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';

const route = useRoute();
const router = useRouter();
const productsStore = useProductsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

const productId = computed(() => route.params.id as string);
const product = ref<ProductDetailDto | null>(null);

// Modal states
const isFormModalOpen = ref(false);
const isArchiveModalOpen = ref(false);

const canUpdate = computed(() => authStore.hasPermission('products.update'));
const canArchive = computed(() => authStore.hasPermission('products.archive'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!product.value) return [];
  const items: SmartButtonItem[] = [];
  if (product.value.canBeSold) {
    items.push({
      id: 'sales-orders',
      label: 'Pesanan Penjualan',
      icon: 'mdi-cart-outline',
      targetPath: `/sales/orders`,
    });
  }
  if (product.value.canBePurchased) {
    items.push({
      id: 'purchase-orders',
      label: 'Pesanan Pembelian',
      icon: 'mdi-truck-outline',
      targetPath: `/purchase/orders`,
    });
    items.push({
      id: 'vendor-pricelists',
      label: 'Harga Vendor',
      icon: 'mdi-tag-multiple-outline',
      targetPath: `/purchase/pricelists`,
    });
  }
  items.push({
    id: 'inventory-stock',
    label: 'Mutasi Stok',
    icon: 'mdi-warehouse',
    disabled: true,
    disabledReason: 'Modul Inventory belum terpasang',
  });
  return items;
});

async function loadProduct() {
  if (!productId.value) return;
  const res = await productsStore.fetchProductById(productId.value);
  if (res) {
    product.value = res;
    // Update active tab title in workspace
    workspaceStore.updateTabTitle(
      `products:product-detail:${res.id}`,
      res.internalReference || res.name,
    );
  }
}

watch(productId, () => {
  loadProduct();
});

function goBack() {
  workspaceStore.openTab({
    moduleId: 'products',
    viewId: 'all',
    title: 'Semua Produk',
    icon: 'mdi-package-variant-closed',
    path: '/products',
  });
  router.push('/products');
}

function openEditForm() {
  workspaceStore.openTab({
    moduleId: 'products',
    viewId: 'product-edit',
    recordId: productId.value,
    title: `Edit: ${product.value?.name || 'Produk'}`,
    icon: 'mdi-pencil-box-outline',
    path: `/products/${productId.value}/edit`,
    closable: true,
  });
  router.push(`/products/${productId.value}/edit`);
}

onMounted(() => {
  loadProduct();
});
</script>

<template>
  <div class="product-detail-page w-100">
    <!-- Top Action Bar -->
    <div class="detail-topbar d-flex flex-wrap align-center justify-space-between ga-4 px-6 py-4">
      <div class="d-flex align-center ga-3">
        <button
          type="button"
          class="btn-back"
          title="Kembali ke Daftar Produk"
          @click="goBack"
        >
          <v-icon icon="mdi-arrow-left" size="18" />
        </button>

        <div class="d-flex align-center ga-2">
          <div class="icon-avatar">
            <v-icon icon="mdi-package-variant-closed" size="22" color="#79A88B" />
          </div>
          <div>
            <div class="d-flex align-center ga-2">
              <h1 class="product-title mb-0">{{ product?.name || 'Memuat...' }}</h1>
              <span v-if="product?.internalReference" class="sku-badge font-mono">
                {{ product.internalReference }}
              </span>
              <span
                v-if="product"
                class="status-pill"
                :class="{ 'is-active': product.isActive, 'is-archived': !product.isActive }"
              >
                {{ product.isActive ? 'Aktif' : 'Diarsipkan' }}
              </span>
            </div>
            <p class="text-caption text-secondary mb-0">
              ID Master Produk: <span class="font-mono">{{ product?.id }}</span>
            </p>
          </div>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="d-flex align-center ga-2">
        <button
          v-if="canUpdate && product"
          type="button"
          class="btn-action-edit"
          @click="openEditForm"
        >
          <v-icon icon="mdi-pencil-outline" size="16" class="mr-1" />
          <span>Ubah Produk</span>
        </button>
        <button
          v-if="canArchive && product"
          type="button"
          class="btn-action-archive"
          :class="{ 'is-archive-btn': product.isActive, 'is-restore-btn': !product.isActive }"
          @click="isArchiveModalOpen = true"
        >
          <v-icon
            :icon="product.isActive ? 'mdi-archive-arrow-down-outline' : 'mdi-restore'"
            size="16"
            class="mr-1"
          />
          <span>{{ product.isActive ? 'Arsipkan' : 'Pulihkan' }}</span>
        </button>
      </div>
    </div>

    <!-- Content Body -->
    <div class="detail-body px-6 py-6">
      <!-- Loading State -->
      <div v-if="productsStore.isLoading" class="text-center py-12">
        <v-progress-circular indeterminate size="36" color="#79A88B" width="3" />
        <p class="text-caption text-secondary mt-3 mb-0">Memuat detail produk...</p>
      </div>

      <!-- Error State -->
      <div v-else-if="!product" class="text-center py-12">
        <v-icon icon="mdi-alert-circle-outline" size="40" color="#DC2626" />
        <p class="text-body-2 text-danger mt-2 mb-2">Produk tidak ditemukan atau telah dihapus.</p>
        <button type="button" class="btn-back-to-list" @click="goBack">Kembali ke Katalog</button>
      </div>

      <!-- Content Area -->
      <div v-else>
        <!-- Smart Buttons Row -->
        <RecordSmartButtons :items="smartButtons" class="mb-4" />

        <!-- 2-Column Detail Layout -->
        <div class="detail-grid">
        <!-- Left Column: Identitas, Komersial & Deskripsi -->
        <div class="grid-col d-flex flex-column ga-5">
          <!-- Card 1: Identitas & Klasifikasi -->
          <div class="erp-card">
            <div class="card-header px-5 py-3 d-flex align-center ga-2">
              <v-icon icon="mdi-information-outline" size="18" color="#79A88B" />
              <h2 class="card-title mb-0">Identitas & Klasifikasi Produk</h2>
            </div>
            <div class="card-body px-5 py-4">
              <div class="info-row">
                <span class="info-label">Nama Produk</span>
                <span class="info-value font-weight-bold">{{ product.name }}</span>
              </div>
              <div class="info-row">
                <span class="info-label">Tipe Produk</span>
                <span class="info-value">
                  <span
                    class="type-pill"
                    :class="{
                      'is-goods': product.productType === 'GOODS',
                      'is-service': product.productType === 'SERVICE',
                    }"
                  >
                    <v-icon
                      :icon="product.productType === 'GOODS' ? 'mdi-package-variant' : 'mdi-room-service-outline'"
                      size="14"
                      class="mr-1"
                    />
                    <span>{{ product.productType === 'GOODS' ? 'Barang Fisik (Goods)' : 'Layanan / Jasa (Service)' }}</span>
                  </span>
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">SKU / Kode Referensi</span>
                <span class="info-value font-mono font-weight-medium">
                  {{ product.internalReference || '-' }}
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Barcode / EAN</span>
                <span class="info-value font-mono">
                  {{ product.barcode || '-' }}
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Kategori Produk</span>
                <span class="info-value">
                  {{ product.category ? `${product.category.name} ${product.category.code ? `(${product.category.code})` : ''}` : 'Tanpa Kategori' }}
                </span>
              </div>
            </div>
          </div>

          <!-- Card 2: Harga Acuan & Komersial -->
          <div class="erp-card">
            <div class="card-header px-5 py-3 d-flex align-center ga-2">
              <v-icon icon="mdi-cash-multiple" size="18" color="#79A88B" />
              <h2 class="card-title mb-0">Harga Acuan & Kelayakan Komersial</h2>
            </div>
            <div class="card-body px-5 py-4">
              <div class="pricing-highlight-grid mb-4">
                <div class="price-box">
                  <span class="price-box-label">Harga Jual Acuan</span>
                  <span class="price-box-value font-mono">
                    {{ productsStore.formatIDR(product.salePrice) }}
                  </span>
                  <span class="price-box-sub">per {{ product.baseUomSymbol }}</span>
                </div>
                <div class="price-box">
                  <span class="price-box-label">Harga Beli Acuan</span>
                  <span class="price-box-value font-mono">
                    {{ productsStore.formatIDR(product.purchasePrice) }}
                  </span>
                  <span class="price-box-sub">
                    per {{ product.purchaseUomSymbol || product.baseUomSymbol }}
                  </span>
                </div>
              </div>

              <div class="info-row">
                <span class="info-label">Status Penjualan</span>
                <span class="info-value">
                  <span
                    class="flag-pill"
                    :class="{ 'is-yes': product.canBeSold, 'is-no': !product.canBeSold }"
                  >
                    <v-icon :icon="product.canBeSold ? 'mdi-check' : 'mdi-close'" size="14" class="mr-1" />
                    <span>{{ product.canBeSold ? 'Dapat Dijual' : 'Tidak Dapat Dijual' }}</span>
                  </span>
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Status Pembelian</span>
                <span class="info-value">
                  <span
                    class="flag-pill"
                    :class="{ 'is-yes': product.canBePurchased, 'is-no': !product.canBePurchased }"
                  >
                    <v-icon :icon="product.canBePurchased ? 'mdi-check' : 'mdi-close'" size="14" class="mr-1" />
                    <span>{{ product.canBePurchased ? 'Dapat Dibeli' : 'Tidak Dapat Dibeli' }}</span>
                  </span>
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Mata Uang Acuan</span>
                <span class="info-value font-mono">{{ product.currencyCode }}</span>
              </div>
            </div>
          </div>

          <!-- Card 3: Deskripsi Produk -->
          <div class="erp-card">
            <div class="card-header px-5 py-3 d-flex align-center ga-2">
              <v-icon icon="mdi-text-box-outline" size="18" color="#79A88B" />
              <h2 class="card-title mb-0">Deskripsi & Spesifikasi Produk</h2>
            </div>
            <div class="card-body px-5 py-4">
              <p v-if="product.description" class="desc-content mb-0">
                {{ product.description }}
              </p>
              <p v-else class="text-caption text-secondary font-italic mb-0">
                Tidak ada catatan atau spesifikasi tambahan untuk produk ini.
              </p>
            </div>
          </div>
        </div>

        <!-- Right Column: Satuan Ukuran & Audit Meta -->
        <div class="grid-col d-flex flex-column ga-5">
          <!-- Card 4: Satuan Ukuran (UoM) & Konversi -->
          <div class="erp-card">
            <div class="card-header px-5 py-3 d-flex align-center ga-2">
              <v-icon icon="mdi-scale-balance" size="18" color="#79A88B" />
              <h2 class="card-title mb-0">Satuan Ukuran & Konversi</h2>
            </div>
            <div class="card-body px-5 py-4">
              <div class="info-row">
                <span class="info-label">Satuan Dasar (Base UoM)</span>
                <span class="info-value font-weight-bold">
                  {{ product.baseUomName }} ({{ product.baseUomSymbol }})
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Kategori Satuan</span>
                <span class="info-value">
                  {{ product.baseUom?.categoryName || '-' }}
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Satuan Pembelian (Purchase UoM)</span>
                <span class="info-value">
                  <span v-if="product.purchaseUom">
                    {{ product.purchaseUom.name }} ({{ product.purchaseUom.symbol }})
                  </span>
                  <span v-else class="text-secondary font-italic">
                    Sama dengan Satuan Dasar ({{ product.baseUomSymbol }})
                  </span>
                </span>
              </div>

              <!-- Relationship Ratio Banner -->
              <div
                v-if="product.purchaseUom && product.purchaseUom.id !== product.baseUomId"
                class="uom-ratio-banner mt-3 p-3 rounded"
              >
                <div class="d-flex align-center ga-2 mb-1">
                  <v-icon icon="mdi-calculator" size="16" color="#79A88B" />
                  <span class="font-weight-medium text-caption">Rasio Konversi Satuan:</span>
                </div>
                <p class="ratio-text font-mono mb-0">
                  1 {{ product.purchaseUom.symbol }} =
                  {{ parseFloat(product.purchaseUom.conversionFactor) / parseFloat(product.baseUom?.conversionFactor || '1') }}
                  {{ product.baseUomSymbol }}
                </p>
              </div>
            </div>
          </div>

          <!-- Card 5: Metadata Sistem -->
          <div class="erp-card">
            <div class="card-header px-5 py-3 d-flex align-center ga-2">
              <v-icon icon="mdi-clock-outline" size="18" color="#79A88B" />
              <h2 class="card-title mb-0">Informasi Sistem</h2>
            </div>
            <div class="card-body px-5 py-4">
              <div class="info-row">
                <span class="info-label">Tanggal Dibuat</span>
                <span class="info-value font-mono">
                  {{ new Date(product.createdAt).toLocaleString('id-ID') }}
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Pembaruan Terakhir</span>
                <span class="info-value font-mono">
                  {{ new Date(product.updatedAt).toLocaleString('id-ID') }}
                </span>
              </div>
              <div class="info-row">
                <span class="info-label">Perusahaan Pemilik</span>
                <span class="info-value font-mono">
                  {{ product.companyId }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

    <!-- Modals -->
    <ProductFormModal
      v-model="isFormModalOpen"
      :product="product"
      @saved="loadProduct"
    />

    <ProductArchiveModal
      v-model="isArchiveModalOpen"
      :product="product"
      :action-type="product?.isActive ? 'archive' : 'restore'"
      @confirmed="loadProduct"
    />
  </div>
</template>

<style scoped>
.product-detail-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.detail-topbar {
  border-bottom: 1px solid var(--erp-border);
  background-color: var(--erp-surface);
}

.btn-back {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid var(--erp-border);
  background-color: #FFFFFF;
  color: var(--erp-text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-back:hover {
  background-color: #F1F5F9;
  color: var(--erp-text-primary);
}

.icon-avatar {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background-color: var(--erp-primary-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}

.product-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.sku-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: #F1F5F9;
  color: #334155;
  border: 1px solid var(--erp-border);
}

.status-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
}

.status-pill.is-active {
  background-color: #DCFCE7;
  color: #15803D;
}

.status-pill.is-archived {
  background-color: #FEF3C7;
  color: #B45309;
}

.btn-action-edit {
  display: flex;
  align-items: center;
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 600;
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  color: var(--erp-text-primary);
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-action-edit:hover {
  background-color: #F8FAF8;
  border-color: var(--erp-primary);
}

.btn-action-archive {
  display: flex;
  align-center: center;
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 6px;
  border: none;
  cursor: pointer;
}

.btn-action-archive.is-archive-btn {
  background-color: #FEF3C7;
  color: #B45309;
}

.btn-action-archive.is-archive-btn:hover {
  background-color: #FDE68A;
}

.btn-action-archive.is-restore-btn {
  background-color: var(--erp-primary-soft);
  color: var(--erp-primary);
}

.detail-grid {
  display: grid;
  grid-template-columns: 1.6fr 1.1fr;
  gap: 20px;
}

.erp-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.card-header {
  border-bottom: 1px solid #F0F0EB;
  background-color: #FAFAF6;
}

.card-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0;
  border-bottom: 1px solid #F8FAF8;
  font-size: 13px;
}

.info-row:last-child {
  border-bottom: none;
}

.info-label {
  color: var(--erp-text-secondary);
  font-size: 12px;
}

.info-value {
  color: var(--erp-text-primary);
  text-align: right;
}

.type-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
}

.type-pill.is-goods {
  background-color: #E0F2FE;
  color: #0369A1;
}

.type-pill.is-service {
  background-color: #EDE9FE;
  color: #6D28D9;
}

.flag-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
}

.flag-pill.is-yes {
  background-color: #DCFCE7;
  color: #15803D;
}

.flag-pill.is-no {
  background-color: #FEE2E2;
  color: #991B1B;
}

.pricing-highlight-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.price-box {
  padding: 12px 14px;
  border-radius: 6px;
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
  display: flex;
  flex-direction: column;
}

.price-box-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.price-box-value {
  font-size: 18px;
  font-weight: 700;
  color: var(--erp-text-primary);
  margin: 4px 0 2px;
}

.price-box-sub {
  font-size: 11px;
  color: var(--erp-text-secondary);
}

.desc-content {
  font-size: 13px;
  line-height: 1.6;
  color: var(--erp-text-primary);
  white-space: pre-line;
}

.uom-ratio-banner {
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
}

.ratio-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.font-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (max-width: 960px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
</style>
