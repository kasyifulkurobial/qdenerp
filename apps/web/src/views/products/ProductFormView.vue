<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductType, PurchaseBillingPolicy, SalesInvoicePolicy, TrackingMethod } from '@nusa-erp/core-manifest';
import { useProductsStore, type CreateProductPayload, type UpdateProductPayload } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { useCompanyTaxes } from '@/features/taxes/useCompanyTaxes';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const productsStore = useProductsStore();
const workspaceStore = useWorkspaceStore();
const open = useTabNavigation('products');

const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const productId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));

// Form States
const name = ref('');
const internalReference = ref('');
const barcode = ref('');
const description = ref('');
const productType = ref<ProductType>('GOODS');
const purchasePolicy = ref<PurchaseBillingPolicy>('ORDERED');
const salesInvoicePolicy = ref<SalesInvoicePolicy>('ORDERED');
type SplitMethod = 'EQUAL' | 'BY_QUANTITY' | 'BY_CURRENT_COST' | 'BY_WEIGHT' | 'BY_VOLUME';
const landedCostOk = ref(false);
const landedCostSplitMethod = ref<SplitMethod>('EQUAL');
const weight = ref<number | null>(null);
const volume = ref<number | null>(null);
const splitMethodItems = [
  { value: 'EQUAL', title: 'Equal' },
  { value: 'BY_QUANTITY', title: 'By Quantity' },
  { value: 'BY_CURRENT_COST', title: 'By Current Cost' },
  { value: 'BY_WEIGHT', title: 'By Weight' },
  { value: 'BY_VOLUME', title: 'By Volume' },
];
const trackingMethod = ref<TrackingMethod>('NONE');
const useExpirationDate = ref(false);
const expirationTimeDays = ref<number | null>(null);
const useTimeDays = ref<number | null>(null);
const removalTimeDays = ref<number | null>(null);
const alertTimeDays = ref<number | null>(null);
const categoryId = ref<string | null>(null);
const baseUomId = ref('');
const purchaseUomId = ref<string | null>(null);
const salePrice = ref<number>(0);
const purchasePrice = ref<number>(0);
const canBeSold = ref(true);
const canBePurchased = ref(true);
// Default taxes for new quotation/order lines; only PKP companies have tax codes
const saleTaxCodeId = ref<string | null>(null);
const purchaseTaxCodeId = ref<string | null>(null);
const saleTaxes = useCompanyTaxes();
const purchaseTaxes = useCompanyTaxes();
const taxItems = (codes: typeof saleTaxes.codes.value, keep: string | null) =>
  codes.filter((c) => c.isActive || c.id === keep).map((c) => ({ value: c.id, title: c.name }));

// UI States
const loadedName = ref('');
const isLoading = ref(false);
const isSubmitting = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

onMounted(async () => {
  await Promise.all([saleTaxes.load('SALE'), purchaseTaxes.load('PURCHASE')]);
  isLoading.value = true;
  if (productsStore.categories.length === 0) {
    await productsStore.fetchCategories();
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }

  // Set default base unit if creating (active units only)
  if (!isEditMode.value) {
    const activeUoms = productsStore.uoms.filter((u) => u.isActive);
    const defaultUom = activeUoms.find((u) => u.isBaseUnit) || activeUoms[0];
    if (defaultUom) {
      baseUomId.value = defaultUom.id;
    }
  } else {
    try {
      const prod = await productsStore.fetchProductById(productId.value);
      if (prod) {
        name.value = prod.name;
        internalReference.value = prod.internalReference || '';
        barcode.value = prod.barcode || '';
        description.value = prod.description || '';
        productType.value = prod.productType;
        purchasePolicy.value = prod.purchasePolicy || 'ORDERED';
        salesInvoicePolicy.value = prod.salesInvoicePolicy || 'ORDERED';
        landedCostOk.value = prod.landedCostOk ?? false;
        landedCostSplitMethod.value = (prod.landedCostSplitMethod as SplitMethod | null) ?? 'EQUAL';
        weight.value = prod.weight ? Number(prod.weight) : null;
        volume.value = prod.volume ? Number(prod.volume) : null;
        trackingMethod.value = prod.trackingMethod || 'NONE';
        useExpirationDate.value = prod.useExpirationDate ?? false;
        expirationTimeDays.value = prod.expirationTimeDays ?? null;
        useTimeDays.value = prod.useTimeDays ?? null;
        removalTimeDays.value = prod.removalTimeDays ?? null;
        alertTimeDays.value = prod.alertTimeDays ?? null;
        categoryId.value = prod.categoryId || null;
        baseUomId.value = prod.baseUomId;
        purchaseUomId.value = prod.purchaseUomId || null;
        salePrice.value = parseFloat(prod.salePrice) || 0;
        purchasePrice.value = parseFloat(prod.purchasePrice) || 0;
        saleTaxCodeId.value = prod.saleTaxCodeId;
        purchaseTaxCodeId.value = prod.purchaseTaxCodeId;
        canBeSold.value = prod.canBeSold;
        canBePurchased.value = prod.canBePurchased;
        loadedName.value = prod.name;
        workspaceStore.updateTabTitle(`products:product-edit:${prod.id}`, `Edit ${prod.name}`);
      } else {
        submitError.value = productsStore.error || 'Could not load the product for editing.';
      }
    } catch (err: any) {
      submitError.value = err.message || 'Could not load the product for editing.';
    }
  }
  isLoading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch(
  [
    name, internalReference, barcode, description, productType, purchasePolicy, salesInvoicePolicy, landedCostOk, landedCostSplitMethod, weight, volume,
    trackingMethod, useExpirationDate, expirationTimeDays, useTimeDays, removalTimeDays, alertTimeDays,
    categoryId, baseUomId, purchaseUomId, salePrice, purchasePrice, canBeSold, canBePurchased, saleTaxCodeId, purchaseTaxCodeId
  ],
  () => (isDirty.value = true),
);

const selectedBaseUom = computed(() => {
  return productsStore.uoms.find((u) => u.id === baseUomId.value);
});

const selectableBaseUoms = computed(() =>
  productsStore.uoms.filter((u) => u.isActive || u.id === baseUomId.value),
);

const compatiblePurchaseUoms = computed(() => {
  const active = productsStore.uoms.filter((u) => u.isActive || u.id === purchaseUomId.value);
  if (!selectedBaseUom.value) return active;
  return active.filter((u) => u.categoryId === selectedBaseUom.value!.categoryId);
});

// Auto-clear incompatible purchase UoM when switching base UoM across UoM categories
watch(baseUomId, () => {
  if (!purchaseUomId.value || !selectedBaseUom.value) return;
  const currentPurchase = productsStore.uoms.find((u) => u.id === purchaseUomId.value);
  if (currentPurchase && currentPurchase.categoryId !== selectedBaseUom.value.categoryId) {
    purchaseUomId.value = null;
  }
});

const categorySelectItems = computed(() =>
  productsStore.categories.map((c) => ({ id: c.id, title: c.completeName || c.name })),
);

function parseNullableDays(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

function openDetail(id: string, title: string) {
  open(`/products/${id}`, title, 'mdi-package-variant-closed', 'product-detail', id);
}

// Discard returns where the form was opened from; otherwise to the product or the list
const tabBack = useTabBack();
function navigateBack() {
  tabBack(() => {
    if (isEditMode.value) {
      openDetail(productId.value, loadedName.value || 'Product');
    } else {
      open('/products', 'Products', 'mdi-package-variant-closed', 'all');
    }
  });
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!name.value.trim()) {
    formErrors.value.name = 'Enter the product name';
  }
  if (!baseUomId.value) {
    formErrors.value.baseUomId = 'Select the base unit';
  }
  if (Number(salePrice.value) < 0) {
    formErrors.value.salePrice = 'The sales price cannot be negative';
  }
  if (Number(purchasePrice.value) < 0) {
    formErrors.value.purchasePrice = 'The purchase price cannot be negative';
  }
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;

  try {
    const expDays = useExpirationDate.value ? parseNullableDays(expirationTimeDays.value) : null;
    const useDays = useExpirationDate.value ? parseNullableDays(useTimeDays.value) : null;
    const remDays = useExpirationDate.value ? parseNullableDays(removalTimeDays.value) : null;
    const alrtDays = useExpirationDate.value ? parseNullableDays(alertTimeDays.value) : null;

    if (isEditMode.value) {
      const payload: UpdateProductPayload = {
        name: name.value.trim(),
        productType: productType.value,
        purchasePolicy: purchasePolicy.value,
        salesInvoicePolicy: salesInvoicePolicy.value,
        landedCostOk: productType.value === 'SERVICE' ? landedCostOk.value : false,
        landedCostSplitMethod: productType.value === 'SERVICE' && landedCostOk.value ? landedCostSplitMethod.value : undefined,
        weight: productType.value === 'GOODS' ? weight.value ?? 0 : undefined,
        volume: productType.value === 'GOODS' ? volume.value ?? 0 : undefined,
        trackingMethod: trackingMethod.value,
        useExpirationDate: useExpirationDate.value,
        expirationTimeDays: expDays,
        useTimeDays: useDays,
        removalTimeDays: remDays,
        alertTimeDays: alrtDays,
        internalReference: internalReference.value.trim() || null,
        barcode: barcode.value.trim() || null,
        description: description.value.trim() || null,
        categoryId: categoryId.value || null,
        baseUomId: baseUomId.value,
        purchaseUomId: purchaseUomId.value || null,
        salePrice: Number(salePrice.value) || 0,
        purchasePrice: Number(purchasePrice.value) || 0,
        saleTaxCodeId: saleTaxCodeId.value,
        purchaseTaxCodeId: purchaseTaxCodeId.value,
        canBeSold: canBeSold.value,
        canBePurchased: canBePurchased.value,
      };

      const updated = await productsStore.updateProduct(productId.value, payload);
      if (!updated) {
        throw new Error(productsStore.error || 'Could not update the product');
      }
      isDirty.value = false;
      openDetail(updated.id, updated.name);
    } else {
      const payload: CreateProductPayload = {
        name: name.value.trim(),
        productType: productType.value,
        purchasePolicy: purchasePolicy.value,
        salesInvoicePolicy: salesInvoicePolicy.value,
        landedCostOk: productType.value === 'SERVICE' ? landedCostOk.value : false,
        landedCostSplitMethod: productType.value === 'SERVICE' && landedCostOk.value ? landedCostSplitMethod.value : undefined,
        weight: productType.value === 'GOODS' ? weight.value ?? 0 : undefined,
        volume: productType.value === 'GOODS' ? volume.value ?? 0 : undefined,
        trackingMethod: trackingMethod.value,
        useExpirationDate: useExpirationDate.value,
        expirationTimeDays: expDays,
        useTimeDays: useDays,
        removalTimeDays: remDays,
        alertTimeDays: alrtDays,
        internalReference: internalReference.value.trim() || undefined,
        barcode: barcode.value.trim() || undefined,
        description: description.value.trim() || undefined,
        categoryId: categoryId.value || undefined,
        baseUomId: baseUomId.value,
        purchaseUomId: purchaseUomId.value || undefined,
        salePrice: Number(salePrice.value) || 0,
        purchasePrice: Number(purchasePrice.value) || 0,
        saleTaxCodeId: saleTaxCodeId.value,
        purchaseTaxCodeId: purchaseTaxCodeId.value,
        canBeSold: canBeSold.value,
        canBePurchased: canBePurchased.value,
      };

      const created = await productsStore.createProduct(payload);
      if (!created) {
        throw new Error(productsStore.error || 'Could not create the product');
      }
      isDirty.value = false;
      openDetail(created.id, created.name);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Could not save the product';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page product-form">
    <PageHeader
      :title="isEditMode ? `Edit product ${loadedName}`.trim() : 'New product'"
      subtitle="Identity, units and standard prices of goods or services."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Discard</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="isSubmitting"
          :disabled="isLoading"
          @click="handleSave"
        >
          Save
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="submitError = null">
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="isLoading" :rows="5" :columns="2" />

    <form v-else class="wp-card" @submit.prevent="handleSave">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">General information</h2>
        <v-radio-group v-model="productType" inline hide-details class="mb-3" aria-label="Product type">
          <v-radio label="Goods (stocked)" value="GOODS" color="primary" />
          <v-radio label="Service" value="SERVICE" color="primary" />
        </v-radio-group>
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Product name *" :error-messages="formErrors.name" />
          <v-select
            v-model="categoryId"
            :items="categorySelectItems"
            item-title="title"
            item-value="id"
            label="Category"
            clearable
          />
          <v-text-field v-model="internalReference" label="SKU / internal reference" />
          <v-text-field v-model="barcode" label="Barcode / EAN" />
        </div>
        <v-textarea v-model="description" label="Description and specification" rows="3" auto-grow class="mt-1" />
        <div class="usage-row">
          <v-checkbox v-model="canBeSold" label="Can be sold" color="primary" hide-details density="compact" />
          <v-checkbox v-model="canBePurchased" label="Can be purchased" color="primary" hide-details density="compact" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Units</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="baseUomId"
            :items="selectableBaseUoms"
            item-title="name"
            item-value="id"
            label="Base unit *"
            :error-messages="formErrors.baseUomId"
          />
          <v-select
            v-model="purchaseUomId"
            :items="compatiblePurchaseUoms"
            item-title="name"
            item-value="id"
            label="Purchase unit"
            hint="Leave empty to use the base unit"
            persistent-hint
            clearable
          />
        </div>
      </section>


      <section v-if="productType === 'GOODS'" class="wp-doc-section">
        <h2 class="wp-doc-section-title">Inventory Tracking & Expiry</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="trackingMethod"
            :items="[
              { value: 'NONE', title: 'No tracking' },
              { value: 'LOT', title: 'By unique lots' },
              { value: 'SERIAL', title: 'By unique serial number' },
            ]"
            label="Tracking method"
            hint="Enables traceability for each batch or single unit"
            persistent-hint
          />
        </div>
        <div v-if="trackingMethod !== 'NONE'" class="mt-4">
          <v-checkbox
            v-model="useExpirationDate"
            label="Track expiration & shelf-life dates"
            color="primary"
            density="compact"
            hide-details
            class="mb-3"
          />
          <div v-if="useExpirationDate" class="wp-form-grid">
            <v-text-field
              v-model.number="expirationTimeDays"
              type="number"
              min="0"
              label="Expiration time (days)"
              hint="Number of days before the product expires"
              persistent-hint
            />
            <v-text-field
              v-model.number="useTimeDays"
              type="number"
              min="0"
              label="Best before time (days)"
              hint="Number of days before product quality degrades"
              persistent-hint
            />
            <v-text-field
              v-model.number="removalTimeDays"
              type="number"
              min="0"
              label="Removal time (days)"
              hint="Number of days before product should be removed from stock"
              persistent-hint
            />
            <v-text-field
              v-model.number="alertTimeDays"
              type="number"
              min="0"
              label="Alert time (days)"
              hint="Number of days before an alert should be raised"
              persistent-hint
            />
          </div>
        </div>
      </section>
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Prices (IDR)</h2>
        <div class="wp-form-grid">
          <v-text-field
            v-model="salePrice"
            type="number"
            min="0"
            label="Standard sales price"
            prefix="Rp"
            :error-messages="formErrors.salePrice"
          />
          <v-text-field
            v-model="purchasePrice"
            type="number"
            min="0"
            label="Reference purchase price"
            prefix="Rp"
            :error-messages="formErrors.purchasePrice"
          />
          <v-select
            v-if="canBeSold && productType === 'GOODS'"
            v-model="salesInvoicePolicy"
            :items="[
              { value: 'ORDERED', title: 'Ordered quantities' },
              { value: 'DELIVERED', title: 'Delivered quantities' },
            ]"
            label="Sales invoicing policy"
            hint="Controls whether customer invoices are based on ordered or delivered quantities"
            persistent-hint
          />
          <v-select
            v-if="canBePurchased && productType === 'GOODS'"
            v-model="purchasePolicy"
            :items="[
              { value: 'ORDERED', title: 'Ordered quantities' },
              { value: 'RECEIVED', title: 'Received quantities' },
            ]"
            label="Purchase billing control policy"
            hint="Controls whether vendor bills can be created on ordered or received quantities"
            persistent-hint
          />
          <v-checkbox
            v-if="productType === 'SERVICE' && canBePurchased"
            v-model="landedCostOk"
            label="Is a landed cost"
            hint="Freight, insurance or duty: bill lines of this product can be spread over received goods"
            persistent-hint
            density="compact"
            color="primary"
          />
          <v-select
            v-if="productType === 'SERVICE' && canBePurchased && landedCostOk"
            v-model="landedCostSplitMethod"
            :items="splitMethodItems"
            label="Default split method"
            hint="Used when this product is a line of a landed cost"
            persistent-hint
          />
          <v-text-field
            v-if="productType === 'GOODS'"
            v-model.number="weight"
            type="number"
            min="0"
            step="any"
            label="Weight"
            hint="Per base unit, for the By Weight landed cost split"
            persistent-hint
          />
          <v-text-field
            v-if="productType === 'GOODS'"
            v-model.number="volume"
            type="number"
            min="0"
            step="any"
            label="Volume"
            hint="Per base unit, for the By Volume landed cost split"
            persistent-hint
          />
        </div>
      </section>

      <section v-if="saleTaxes.isPkp.value" class="wp-doc-section" aria-labelledby="product-tax">
        <h2 id="product-tax" class="wp-doc-section-title">Default taxes</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="saleTaxCodeId"
            :items="taxItems(saleTaxes.codes.value, saleTaxCodeId)"
            label="Sales tax"
            placeholder="No tax"
            clearable
            hint="Filled in automatically on quotation and invoice lines"
            persistent-hint
          />
          <v-select
            v-model="purchaseTaxCodeId"
            :items="taxItems(purchaseTaxes.codes.value, purchaseTaxCodeId)"
            label="Purchase tax"
            placeholder="No tax"
            clearable
            hint="Filled in automatically on RFQ and vendor bill lines"
            persistent-hint
          />
        </div>
      </section>
    </form>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Discard changes?"
      message="Changes to this product are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.product-form {
  padding: 20px var(--erp-page-pad);
}

.product-form > * {
  width: 100%;
}

.usage-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 24px;
}
</style>
