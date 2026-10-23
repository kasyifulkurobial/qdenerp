<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductType } from '@nusa-erp/core-manifest';
import { useProductsStore, type CreateProductPayload, type UpdateProductPayload } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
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
const categoryId = ref<string | null>(null);
const baseUomId = ref('');
const purchaseUomId = ref<string | null>(null);
const salePrice = ref<number>(0);
const purchasePrice = ref<number>(0);
const canBeSold = ref(true);
const canBePurchased = ref(true);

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
  isLoading.value = true;
  if (productsStore.categories.length === 0) {
    await productsStore.fetchCategories();
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }

  // Set default base unit if creating
  if (!isEditMode.value) {
    const defaultUom = productsStore.uoms.find((u) => u.isBaseUnit) || productsStore.uoms[0];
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
        categoryId.value = prod.categoryId || null;
        baseUomId.value = prod.baseUomId;
        purchaseUomId.value = prod.purchaseUomId || null;
        salePrice.value = parseFloat(prod.salePrice) || 0;
        purchasePrice.value = parseFloat(prod.purchasePrice) || 0;
        canBeSold.value = prod.canBeSold;
        canBePurchased.value = prod.canBePurchased;
        loadedName.value = prod.name;
        workspaceStore.updateTabTitle(`products:product-edit:${prod.id}`, `Ubah ${prod.name}`);
      } else {
        submitError.value = productsStore.error || 'Gagal memuat produk untuk diubah.';
      }
    } catch (err: any) {
      submitError.value = err.message || 'Gagal memuat produk untuk diubah.';
    }
  }
  isLoading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch(
  [name, internalReference, barcode, description, productType, categoryId, baseUomId, purchaseUomId, salePrice, purchasePrice, canBeSold, canBePurchased],
  () => (isDirty.value = true),
);

const selectedBaseUom = computed(() => {
  return productsStore.uoms.find((u) => u.id === baseUomId.value);
});

const compatiblePurchaseUoms = computed(() => {
  if (!selectedBaseUom.value) return productsStore.uoms;
  return productsStore.uoms.filter((u) => u.categoryId === selectedBaseUom.value!.categoryId);
});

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

function navigateBack() {
  if (isEditMode.value) {
    openDetail(productId.value, loadedName.value || 'Detail Produk');
  } else {
    open('/products', 'Semua Produk', 'mdi-package-variant-closed', 'all');
  }
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!name.value.trim()) {
    formErrors.value.name = 'Nama produk wajib diisi';
  }
  if (!baseUomId.value) {
    formErrors.value.baseUomId = 'Satuan dasar wajib dipilih';
  }
  if (salePrice.value < 0) {
    formErrors.value.salePrice = 'Harga jual tidak boleh bernilai negatif';
  }
  if (purchasePrice.value < 0) {
    formErrors.value.purchasePrice = 'Harga beli tidak boleh bernilai negatif';
  }
  if (!canBeSold.value && !canBePurchased.value) {
    submitError.value = 'Pilih minimal satu penggunaan: dapat dijual atau dapat dibeli';
    return;
  }
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;

  try {
    if (isEditMode.value) {
      const payload: UpdateProductPayload = {
        name: name.value.trim(),
        productType: productType.value,
        internalReference: internalReference.value.trim() || null,
        barcode: barcode.value.trim() || null,
        description: description.value.trim() || null,
        categoryId: categoryId.value || null,
        baseUomId: baseUomId.value,
        purchaseUomId: purchaseUomId.value || null,
        salePrice: salePrice.value,
        purchasePrice: purchasePrice.value,
        canBeSold: canBeSold.value,
        canBePurchased: canBePurchased.value,
      };

      const updated = await productsStore.updateProduct(productId.value, payload);
      if (!updated) {
        throw new Error(productsStore.error || 'Gagal memperbarui produk');
      }
      isDirty.value = false;
      openDetail(updated.id, updated.name);
    } else {
      const payload: CreateProductPayload = {
        name: name.value.trim(),
        productType: productType.value,
        internalReference: internalReference.value.trim() || undefined,
        barcode: barcode.value.trim() || undefined,
        description: description.value.trim() || undefined,
        categoryId: categoryId.value || undefined,
        baseUomId: baseUomId.value,
        purchaseUomId: purchaseUomId.value || undefined,
        salePrice: salePrice.value,
        purchasePrice: purchasePrice.value,
        canBeSold: canBeSold.value,
        canBePurchased: canBePurchased.value,
      };

      const created = await productsStore.createProduct(payload);
      if (!created) {
        throw new Error(productsStore.error || 'Gagal membuat produk');
      }
      isDirty.value = false;
      openDetail(created.id, created.name);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Gagal menyimpan produk';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page product-form">
    <PageHeader
      :title="isEditMode ? `Ubah produk ${loadedName}`.trim() : 'Produk baru'"
      subtitle="Identitas, satuan, dan harga standar barang atau jasa."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Batal</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="isSubmitting"
          :disabled="isLoading"
          @click="handleSave"
        >
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="submitError = null">
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="isLoading" :rows="5" :columns="2" />

    <form v-else class="wp-card" @submit.prevent="handleSave">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Informasi umum</h2>
        <v-radio-group v-model="productType" inline hide-details class="mb-3" aria-label="Tipe produk">
          <v-radio label="Barang (dengan stok)" value="GOODS" color="primary" />
          <v-radio label="Jasa" value="SERVICE" color="primary" />
        </v-radio-group>
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Nama produk *" :error-messages="formErrors.name" />
          <v-select
            v-model="categoryId"
            :items="productsStore.categories"
            item-title="name"
            item-value="id"
            label="Kategori"
            clearable
          />
          <v-text-field v-model="internalReference" label="SKU / referensi internal" />
          <v-text-field v-model="barcode" label="Barcode / EAN" />
        </div>
        <v-textarea v-model="description" label="Deskripsi dan spesifikasi" rows="3" auto-grow class="mt-1" />
        <div class="usage-row">
          <v-checkbox v-model="canBeSold" label="Dapat dijual" color="primary" hide-details density="compact" />
          <v-checkbox v-model="canBePurchased" label="Dapat dibeli" color="primary" hide-details density="compact" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Satuan</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="baseUomId"
            :items="productsStore.uoms"
            item-title="name"
            item-value="id"
            label="Satuan dasar *"
            :error-messages="formErrors.baseUomId"
          />
          <v-select
            v-model="purchaseUomId"
            :items="compatiblePurchaseUoms"
            item-title="name"
            item-value="id"
            label="Satuan pembelian"
            hint="Kosongkan untuk memakai satuan dasar"
            persistent-hint
            clearable
          />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Harga (IDR)</h2>
        <div class="wp-form-grid">
          <v-text-field
            v-model="salePrice"
            type="number"
            min="0"
            label="Harga jual standar"
            prefix="Rp"
            :error-messages="formErrors.salePrice"
          />
          <v-text-field
            v-model="purchasePrice"
            type="number"
            min="0"
            label="Harga beli acuan"
            prefix="Rp"
            :error-messages="formErrors.purchasePrice"
          />
        </div>
      </section>
    </form>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang perubahan?"
      message="Perubahan pada produk ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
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
  max-width: 960px;
}

.usage-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 24px;
}
</style>
