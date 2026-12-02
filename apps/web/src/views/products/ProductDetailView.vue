<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductDetailDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ProductArchiveModal from './ProductArchiveModal.vue';
import ProductPackagingSection from './ProductPackagingSection.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useProductStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { usePosOrdersButton } from '@/features/pos/composables/usePosSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { variantsApi } from '@/features/products/variants.service';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';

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
  d?.templateId
    ? [
        {
          id: `product-variants-${id}`,
          icon: 'mdi-shape-plus-outline',
          label: `${d.templateName ?? ''} variants`.trim(),
          count: d.siblingCount,
          tooltip: d.values.join(', '),
          onClick: () => open(`/products/templates/${d.templateId}`, d.templateName || 'Template', 'mdi-shape-plus-outline', 'template', d.templateId!),
        },
      ]
    : [],
);
// Vendor prices of a purchasable product, opened as the price list filtered to this product
const openPurchase = useTabNavigation('purchase');
const pricelistButtons = useRelatedButtons(
  'purchase',
  'purchase.pricelists.manage',
  computed(() => (product.value?.canBePurchased ? product.value.id : undefined)),
  (id) => purchaseApiService.getPricelists({ productId: id }),
  (d, id) => [
    {
      id: `product-pricelists-${id}`,
      icon: 'mdi-tag-multiple-outline',
      label: 'Vendor Prices',
      count: d ? d.length : null,
      onClick: () => openPurchase(`/purchase/pricelists?productId=${id}`, 'Vendor Pricelists', 'mdi-tag-multiple-outline', 'pricelists', `productId=${id}`),
    },
  ],
);


const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!product.value) return [];
  const list = [...stockButtons.value, ...pricelistButtons.value, ...variantButtons.value, ...posButtons.value];
  if (product.value.productType === 'GOODS' && product.value.trackingMethod && product.value.trackingMethod !== 'NONE') {
    list.push({
      id: `lots-${product.value.id}`,
      icon: 'mdi-barcode-scan',
      label: 'Lots / Serials',
      to: { path: '/inventory/lots', query: { productId: product.value.id } },
      module: 'inventory',
    });
  }
  return list;
});

const ACTIVE_TONE = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const ARCHIVED_TONE = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };

// avoid-ai-design-ignore-file: K7 (the page has no own controls; RecordHeader renders and styles the buttons)
const actions = computed<RecordAction[]>(() => {
  const p = product.value;
  if (!p) return [];
  const list: RecordAction[] = [];
  if (canUpdate.value) list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: openEditForm });
  if (canArchive.value) {
    list.push(
      p.isActive
        ? { id: 'archive', label: 'Archive', icon: 'mdi-archive-arrow-down-outline', danger: true, onClick: () => (isArchiveModalOpen.value = true) }
        : { id: 'restore', label: 'Restore', icon: 'mdi-restore', onClick: () => (isArchiveModalOpen.value = true) },
    );
  }
  return list;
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
  open('/products', 'Products', 'mdi-package-variant-closed', 'all');
}

function openEditForm() {
  open(`/products/${productId.value}/edit`, `Edit ${product.value?.name || 'product'}`, 'mdi-pencil-box-outline', 'product-edit', productId.value);
}

const formatDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const headerSubtitle = computed(() => {
  const p = product.value;
  if (!p) return '';
  return [p.internalReference, p.productType === 'GOODS' ? 'Goods' : 'Service', p.category?.name].filter(Boolean).join(' · ');
});

const categoryLabel = computed(() => {
  const c = product.value?.category;
  if (!c) return 'No category';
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
        title="Product not found"
        description="This product does not exist or was deleted."
        action-label="Back to products"
        action-icon="mdi-arrow-left"
        @action="goBack"
      />
    </div>

    <template v-else>
      <RecordHeader
        :title="product.name"
        :subtitle="headerSubtitle"
        :status="product.isActive ? ACTIVE_TONE : ARCHIVED_TONE"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <article class="wp-card">
        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Identity</h2>
          <dl class="wp-facts">
            <div><dt>Product name</dt><dd>{{ product.name }}</dd></div>
            <div><dt>Type</dt><dd>{{ product.productType === 'GOODS' ? 'Goods (stocked)' : 'Service' }}</dd></div>
            <div><dt>SKU / internal reference</dt><dd>{{ product.internalReference || '—' }}</dd></div>
            <div><dt>Barcode / EAN</dt><dd>{{ product.barcode || '—' }}</dd></div>
            <div><dt>Category</dt><dd>{{ categoryLabel }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Prices and use</h2>
          <dl class="wp-facts">
            <div>
              <dt>Reference sales price</dt>
              <dd>{{ productsStore.formatIDR(product.salePrice) }} <span class="wp-muted">per {{ product.baseUomSymbol }}</span></dd>
            </div>
            <div>
              <dt>Reference purchase price</dt>
              <dd>{{ productsStore.formatIDR(product.purchasePrice) }} <span class="wp-muted">per {{ product.purchaseUomSymbol || product.baseUomSymbol }}</span></dd>
            </div>
            <div><dt>Currency</dt><dd>{{ product.currencyCode }}</dd></div>
            <div><dt>Sales</dt><dd>{{ product.canBeSold ? 'Can be sold' : 'Not sold' }}</dd></div>
            <div><dt>Purchase</dt><dd>{{ product.canBePurchased ? 'Can be purchased' : 'Not purchased' }}</dd></div>
            <div v-if="product.canBeSold && product.productType === 'GOODS'">
              <dt>Sales invoicing policy</dt>
              <dd>{{ product.salesInvoicePolicy === 'DELIVERED' ? 'On delivered quantities' : 'On ordered quantities' }}</dd>
            </div>
            <div v-if="product.canBePurchased && product.productType === 'GOODS'">
              <dt>Purchase billing policy</dt>
              <dd>{{ product.purchasePolicy === 'RECEIVED' ? 'On received quantities' : 'On ordered quantities' }}</dd>
            </div>
            <div v-if="product.landedCostOk">
              <dt>Landed cost</dt>
              <dd>Yes, split {{ ({ EQUAL: 'equally', BY_QUANTITY: 'by quantity', BY_CURRENT_COST: 'by current cost', BY_WEIGHT: 'by weight', BY_VOLUME: 'by volume' } as Record<string, string>)[product.landedCostSplitMethod ?? 'EQUAL'] }}</dd>
            </div>
            <div v-if="product.productType === 'GOODS' && (Number(product.weight) > 0 || Number(product.volume) > 0)">
              <dt>Weight / volume</dt>
              <dd>{{ Number(product.weight) }} / {{ Number(product.volume) }} <span class="wp-muted">per {{ product.baseUomSymbol }}</span></dd>
            </div>
          </dl>
        </section>


        <section v-if="product.productType === 'GOODS'" class="wp-doc-section">
          <h2 class="wp-doc-section-title">Inventory Tracking & Shelf-Life</h2>
          <dl class="wp-facts">
            <div>
              <dt>Tracking method</dt>
              <dd>
                {{
                  product.trackingMethod === 'SERIAL'
                    ? 'By Unique Serial Number'
                    : product.trackingMethod === 'LOT'
                    ? 'By Unique Lots'
                    : 'No Tracking'
                }}
              </dd>
            </div>
            <template v-if="product.trackingMethod && product.trackingMethod !== 'NONE'">
              <div>
                <dt>Expiration tracking</dt>
                <dd>{{ product.useExpirationDate ? 'Enabled' : 'Disabled' }}</dd>
              </div>
              <div v-if="product.useExpirationDate">
                <dt>Expiration time</dt>
                <dd>{{ product.expirationTimeDays ? `${product.expirationTimeDays} days` : '—' }}</dd>
              </div>
              <div v-if="product.useExpirationDate">
                <dt>Best before time</dt>
                <dd>{{ product.useTimeDays ? `${product.useTimeDays} days` : '—' }}</dd>
              </div>
              <div v-if="product.useExpirationDate">
                <dt>Removal time</dt>
                <dd>{{ product.removalTimeDays ? `${product.removalTimeDays} days` : '—' }}</dd>
              </div>
              <div v-if="product.useExpirationDate">
                <dt>Alert time</dt>
                <dd>{{ product.alertTimeDays ? `${product.alertTimeDays} days` : '—' }}</dd>
              </div>
            </template>
          </dl>
        </section>
        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Units</h2>
          <dl class="wp-facts">
            <div><dt>Base unit</dt><dd>{{ product.baseUomName }} ({{ product.baseUomSymbol }})</dd></div>
            <div><dt>Unit category</dt><dd>{{ product.baseUom?.categoryName || '—' }}</dd></div>
            <div>
              <dt>Purchase unit</dt>
              <dd v-if="product.purchaseUom">{{ product.purchaseUom.name }} ({{ product.purchaseUom.symbol }})</dd>
              <dd v-else>Same as the base unit ({{ product.baseUomSymbol }})</dd>
            </div>
            <div v-if="purchaseRatio !== null && product.purchaseUom">
              <dt>Conversion ratio</dt>
              <dd>1 {{ product.purchaseUom.symbol }} = {{ purchaseRatio }} {{ product.baseUomSymbol }}</dd>
            </div>
          </dl>
        </section>

        <ProductPackagingSection
          v-if="product.productType === 'GOODS'"
          :product-id="product.id"
          :base-uom-symbol="product.baseUomSymbol"
          :readonly="!canUpdate"
        />

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Description</h2>
          <p v-if="product.description" class="description">{{ product.description }}</p>
          <p v-else class="wp-hint">No description or specification yet.</p>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">System information</h2>
          <dl class="wp-facts">
            <div><dt>Created</dt><dd>{{ formatDateTime(product.createdAt) }}</dd></div>
            <div><dt>Last updated</dt><dd>{{ formatDateTime(product.updatedAt) }}</dd></div>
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
  width: 100%;
  padding: 20px var(--erp-page-pad);
}

.product-detail > * {
  width: 100%;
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
