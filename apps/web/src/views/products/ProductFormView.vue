<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ProductType } from '@nusa-erp/core-manifest';
import { useProductsStore, type CreateProductPayload, type UpdateProductPayload } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const productsStore = useProductsStore();
const workspaceStore = useWorkspaceStore();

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
const isSubmitting = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);

onMounted(async () => {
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

        workspaceStore.openTab({
          moduleId: 'products',
          viewId: 'product-edit',
          recordId: prod.id,
          title: `Edit ${prod.name}`,
          icon: 'mdi-pencil',
          path: `/products/${prod.id}/edit`,
          closable: true,
        });
      }
    } catch (err: any) {
      submitError.value = err.message || 'Gagal memuat produk untuk diedit.';
    }
  }
});

const selectedBaseUom = computed(() => {
  return productsStore.uoms.find((u) => u.id === baseUomId.value);
});

const compatiblePurchaseUoms = computed(() => {
  if (!selectedBaseUom.value) return productsStore.uoms;
  return productsStore.uoms.filter((u) => u.categoryId === selectedBaseUom.value!.categoryId);
});

function onFormChanged() {
  isDirty.value = true;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

function navigateBack() {
  if (isEditMode.value) {
    router.push(`/products/${productId.value}`);
  } else {
    router.push('/products');
  }
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!name.value.trim()) {
    formErrors.value.name = 'Nama produk wajib diisi';
  }
  if (!baseUomId.value) {
    formErrors.value.baseUomId = 'Satuan dasar (Base UoM) wajib dipilih';
  }
  if (salePrice.value < 0) {
    formErrors.value.salePrice = 'Harga jual tidak boleh bernilai negatif';
  }
  if (purchasePrice.value < 0) {
    formErrors.value.purchasePrice = 'Harga pokok / beli tidak boleh bernilai negatif';
  }
  if (!canBeSold.value && !canBePurchased.value) {
    submitError.value = 'Minimal pilih salah satu status: Dapat Dijual atau Dapat Dibeli';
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

      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-detail',
        recordId: updated.id,
        title: updated.name,
        icon: 'mdi-package-variant-closed',
        path: `/products/${updated.id}`,
        closable: true,
      });
      router.push(`/products/${updated.id}`);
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

      workspaceStore.openTab({
        moduleId: 'products',
        viewId: 'product-detail',
        recordId: created.id,
        title: created.name,
        icon: 'mdi-package-variant-closed',
        path: `/products/${created.id}`,
        closable: true,
      });
      router.push(`/products/${created.id}`);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Gagal menyimpan produk';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="product-form-view pa-6">
    <!-- Header -->
    <div class="form-header d-flex align-center justify-space-between mb-6 pb-4 border-b">
      <div>
        <div class="d-flex align-center gap-2">
          <v-btn
            icon="mdi-arrow-left"
            variant="text"
            size="small"
            color="primary"
            @click="handleDiscard"
          />
          <h1 class="text-h5 font-weight-bold deep-sage--text">
            {{ isEditMode ? `Edit Produk: ${name || '...'}` : 'Buat Produk / Layanan Baru' }}
          </h1>
        </div>
        <p class="text-caption text-medium-emphasis ml-8">
          Formulir lengkap manajemen katalog produk, harga jual, referensi harga pokok, dan satuan
        </p>
      </div>

      <!-- Actions -->
      <div class="d-flex align-center gap-2">
        <v-btn
          variant="outlined"
          color="secondary"
          class="text-none font-weight-medium"
          :disabled="isSubmitting"
          @click="handleDiscard"
        >
          Batalkan / Buang
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-content-save-outline"
          class="text-none font-weight-medium shadow-sm"
          :loading="isSubmitting"
          @click="handleSave"
        >
          Simpan Produk
        </v-btn>
      </div>
    </div>

    <!-- Error Alert -->
    <v-alert
      v-if="submitError"
      type="error"
      variant="tonal"
      closable
      class="mb-6 rounded-lg"
      @click:close="submitError = null"
    >
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="productsStore.isLoading && isEditMode && !name" message="Memuat data produk..." />

    <!-- Form Card -->
    <v-card elevation="0" border rounded="lg" class="pa-6 product-paper">
      <!-- Product Type & Usage Checkboxes -->
      <div class="d-flex flex-wrap align-center justify-space-between gap-4 mb-6 pb-4 border-b">
        <v-radio-group
          v-model="productType"
          inline
          hide-details
          @update:model-value="onFormChanged"
        >
          <v-radio label="Barang Fisik (Stok)" value="GOODS" color="primary" />
          <v-radio label="Jasa / Layanan" value="SERVICE" color="primary" />
        </v-radio-group>

        <div class="d-flex align-center gap-4">
          <v-checkbox
            v-model="canBeSold"
            label="Dapat Dijual (Penjualan)"
            color="primary"
            hide-details
            density="compact"
            @update:model-value="onFormChanged"
          />
          <v-checkbox
            v-model="canBePurchased"
            label="Dapat Dibeli (Pengadaan)"
            color="primary"
            hide-details
            density="compact"
            @update:model-value="onFormChanged"
          />
        </div>
      </div>

      <v-row class="mb-4">
        <!-- Left: Basic Attributes -->
        <v-col cols="12" md="6">
          <v-text-field
            v-model="name"
            label="Nama Produk / Barang *"
            placeholder="Contoh: Kursi Kantor Ergonomis"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.name"
            @update:model-value="onFormChanged"
          />

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="internalReference"
                label="Kode SKU / Referensi Internal"
                placeholder="PRD-FURN-001"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="barcode"
                label="Barcode / EAN"
                placeholder="8991234567890"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-select
            v-model="categoryId"
            :items="productsStore.categories"
            item-title="name"
            item-value="id"
            label="Kategori Produk"
            placeholder="Pilih kategori..."
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />

          <v-textarea
            v-model="description"
            label="Deskripsi & Spesifikasi Produk"
            placeholder="Spesifikasi teknis, dimensi, atau instruksi penggunaan..."
            rows="3"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />
        </v-col>

        <!-- Right: Pricing & Units -->
        <v-col cols="12" md="6">
          <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-2">
            Satuan Ukuran (Units of Measure)
          </div>

          <v-select
            v-model="baseUomId"
            :items="productsStore.uoms"
            item-title="name"
            item-value="id"
            label="Satuan Dasar (Base UoM) *"
            placeholder="Pilih satuan..."
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.baseUomId"
            @update:model-value="onFormChanged"
          />

          <v-select
            v-model="purchaseUomId"
            :items="compatiblePurchaseUoms"
            item-title="name"
            item-value="id"
            label="Satuan Pembelian (Purchase UoM)"
            placeholder="Gunakan satuan dasar jika kosong..."
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />

          <v-divider class="my-4" />

          <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-2">
            Penetapan Harga (IDR)
          </div>

          <v-text-field
            v-model="salePrice"
            type="number"
            min="0"
            label="Harga Jual Standar"
            prefix="Rp"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.salePrice"
            @update:model-value="onFormChanged"
          />

          <v-text-field
            v-model="purchasePrice"
            type="number"
            min="0"
            label="Harga Pokok / Estimasi Beli"
            prefix="Rp"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.purchasePrice"
            @update:model-value="onFormChanged"
          />
        </v-col>
      </v-row>
    </v-card>

    <!-- Discard Unsaved Changes Confirmation Modal -->
    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang Perubahan Produk?"
      message="Ada perubahan yang belum disimpan. Jika Anda membatalkan sekarang, seluruh perubahan yang Anda buat akan hilang."
      confirm-text="Ya, Buang Perubahan"
      cancel-text="Lanjut Mengedit"
      color="error"
      icon="mdi-alert-circle-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.product-form-view {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.product-paper {
  background-color: #ffffff;
}

.deep-sage--text {
  color: #344c40;
}

.gap-2 {
  gap: 8px;
}

.gap-4 {
  gap: 16px;
}
</style>
