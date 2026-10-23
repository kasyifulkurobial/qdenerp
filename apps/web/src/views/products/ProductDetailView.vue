<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductDetailDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ProductArchiveModal from './ProductArchiveModal.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useProductStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { usePosOrdersButton } from '@/features/pos/composables/usePosSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { variantsApi } from '@/features/products/variants.service';

const route = useRoute();
const productsStore = useProductsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();
const open = useTabNavigation('products');

const productId = computed(() => route.params.id as string);
const product = ref<ProductDetailDto | null>(null);

// Modal states
const isArchiveModalOpen = ref(false);

const canUpdate = computed(() => authStore.hasPermission('products.update'));
const canArchive = computed(() => authStore.hasPermission('products.archive'));

// On Hand / Stock Movements from the Inventory module (GOODS only; inert when Inventory is not installed)
const stockButtons = useProductStockButtons(
  computed(() => product.value?.id),
  computed(() => product.value?.productType === 'GOODS'),
);
// POS orders containing this product (inert when POS is not installed)
const posButtons = usePosOrdersButton('product', computed(() => product.value?.id));
const variantButtons = useRelatedButtons('products', 'products.read', computed(() => product.value?.id), (id) => variantsApi.getVariantInfo(id), (d, id) =>
  d?.templateId ? [{ id: `product-variants-${id}`, icon: 'mdi-shape-plus-outline', label: `Varian ${d.templateName ?? ''}`.trim(), count: d.siblingCount, tooltip: d.values.join(', '), to: `/products/templates/${d.templateId}` }] : [],
);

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
  items.push(...stockButtons.value);
  items.push(...variantButtons.value);
  items.push(...posButtons.value);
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
  open('/products', 'Semua Produk', 'mdi-package-variant-closed', 'all');
}

function openEditForm() {
  open(`/products/${productId.value}/edit`, `Ubah ${product.value?.name || 'Produk'}`, 'mdi-pencil-box-outline', 'product-edit', productId.value);
}

const formatDateTime = (iso: string) => new Date(iso).toLocaleString('id-ID');

const headerSubtitle = computed(() => {
  const p = product.value;
  if (!p) return '';
  return [p.internalReference, p.productType === 'GOODS' ? 'Barang' : 'Jasa', p.category?.name].filter(Boolean).join(' · ');
});

const categoryLabel = computed(() => {
  const c = product.value?.category;
  if (!c) return 'Tanpa kategori';
  return c.code ? `${c.name} (${c.code})` : c.name;
});

/** How many base units one purchase unit holds (both factors are relative to the category's base unit). */
const purchaseRatio = computed(() => {
  const p = product.value;
  if (!p?.purchaseUom || p.purchaseUom.id === p.baseUomId) return null;
  return parseFloat(p.purchaseUom.conversionFactor) / parseFloat(p.baseUom?.conversionFactor || '1');
});

onMounted(() => {
  loadProduct();
});
</script>

<template>
  <div class="wp-page product-detail">
    <LoadingState v-if="productsStore.isLoading && !product" :rows="4" :columns="3" />
    <div v-else-if="!product" class="wp-card">
      <EmptyState
        icon="mdi-alert-circle-outline"
        title="Produk tidak ditemukan"
        description="Produk ini tidak ada atau sudah dihapus."
        action-label="Kembali ke daftar produk"
        action-icon="mdi-arrow-left"
        @action="goBack"
      />
    </div>

    <template v-else>
      <PageHeader :title="product.name" :subtitle="headerSubtitle">
        <template #actions>
          <v-btn v-if="canUpdate" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" @click="openEditForm">Ubah</v-btn>
          <v-btn
            v-if="canArchive"
            variant="text"
            :color="product.isActive ? 'error' : 'primary'"
            class="text-none"
            :prepend-icon="product.isActive ? 'mdi-archive-arrow-down-outline' : 'mdi-restore'"
            @click="isArchiveModalOpen = true"
          >
            {{ product.isActive ? 'Arsipkan' : 'Pulihkan' }}
          </v-btn>
        </template>
      </PageHeader>

      <div class="record-status mb-4">
        <ErpStatusChip :status="product.isActive ? 'active' : 'archived'" />
      </div>

      <RecordSmartButtons :items="smartButtons" class="mb-4" />

      <article class="wp-card">
        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Identitas</h2>
          <dl class="wp-facts">
            <div><dt>Nama produk</dt><dd>{{ product.name }}</dd></div>
            <div><dt>Tipe</dt><dd>{{ product.productType === 'GOODS' ? 'Barang (dengan stok)' : 'Jasa' }}</dd></div>
            <div><dt>SKU / referensi internal</dt><dd>{{ product.internalReference || '—' }}</dd></div>
            <div><dt>Barcode / EAN</dt><dd>{{ product.barcode || '—' }}</dd></div>
            <div><dt>Kategori</dt><dd>{{ categoryLabel }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Harga dan penggunaan</h2>
          <dl class="wp-facts">
            <div>
              <dt>Harga jual acuan</dt>
              <dd>{{ productsStore.formatIDR(product.salePrice) }} <span class="wp-muted">per {{ product.baseUomSymbol }}</span></dd>
            </div>
            <div>
              <dt>Harga beli acuan</dt>
              <dd>{{ productsStore.formatIDR(product.purchasePrice) }} <span class="wp-muted">per {{ product.purchaseUomSymbol || product.baseUomSymbol }}</span></dd>
            </div>
            <div><dt>Mata uang</dt><dd>{{ product.currencyCode }}</dd></div>
            <div><dt>Penjualan</dt><dd>{{ product.canBeSold ? 'Dapat dijual' : 'Tidak dijual' }}</dd></div>
            <div><dt>Pembelian</dt><dd>{{ product.canBePurchased ? 'Dapat dibeli' : 'Tidak dibeli' }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Satuan</h2>
          <dl class="wp-facts">
            <div><dt>Satuan dasar</dt><dd>{{ product.baseUomName }} ({{ product.baseUomSymbol }})</dd></div>
            <div><dt>Kategori satuan</dt><dd>{{ product.baseUom?.categoryName || '—' }}</dd></div>
            <div>
              <dt>Satuan pembelian</dt>
              <dd v-if="product.purchaseUom">{{ product.purchaseUom.name }} ({{ product.purchaseUom.symbol }})</dd>
              <dd v-else>Sama dengan satuan dasar ({{ product.baseUomSymbol }})</dd>
            </div>
            <div v-if="purchaseRatio !== null && product.purchaseUom">
              <dt>Rasio konversi</dt>
              <dd>1 {{ product.purchaseUom.symbol }} = {{ purchaseRatio }} {{ product.baseUomSymbol }}</dd>
            </div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Deskripsi</h2>
          <p v-if="product.description" class="description">{{ product.description }}</p>
          <p v-else class="wp-hint">Belum ada deskripsi atau spesifikasi.</p>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Informasi sistem</h2>
          <dl class="wp-facts">
            <div><dt>Dibuat</dt><dd>{{ formatDateTime(product.createdAt) }}</dd></div>
            <div><dt>Terakhir diperbarui</dt><dd>{{ formatDateTime(product.updatedAt) }}</dd></div>
            <div><dt>ID produk</dt><dd class="system-id">{{ product.id }}</dd></div>
          </dl>
        </section>
      </article>
    </template>

    <ProductArchiveModal
      v-model="isArchiveModalOpen"
      :product="product"
      :action-type="product?.isActive ? 'archive' : 'restore'"
      @confirmed="loadProduct"
    />
  </div>
</template>

<style scoped>
.product-detail {
  padding: 20px var(--erp-page-pad);
}

.product-detail > * {
  max-width: 1120px;
}

.description {
  margin: 0;
  font-size: var(--erp-fs-body);
  line-height: 1.6;
  color: var(--erp-text-primary);
  white-space: pre-line;
}

/* IDs users may copy: allowed to break instead of overflowing narrow screens */
.system-id {
  font-size: var(--erp-fs-meta) !important;
  font-weight: 400 !important;
  word-break: break-all;
}
</style>
