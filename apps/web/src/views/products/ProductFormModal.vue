<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { ProductDetailDto, ProductType } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';

const props = defineProps<{
  modelValue: boolean;
  product?: ProductDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', product: ProductDetailDto): void;
}>();

const productsStore = useProductsStore();

const isEdit = computed(() => Boolean(props.product?.id));

// Form state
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

// Validation state
const errors = ref<Record<string, string>>({});

// Compute selected base UoM object
const selectedBaseUom = computed(() => {
  return productsStore.uoms.find((u) => u.id === baseUomId.value);
});

// Filter purchase UoMs to the same category as base UoM
const compatiblePurchaseUoms = computed(() => {
  if (!selectedBaseUom.value) return productsStore.uoms;
  return productsStore.uoms.filter((u) => u.categoryId === selectedBaseUom.value!.categoryId);
});

function resetForm() {
  if (props.product) {
    name.value = props.product.name;
    internalReference.value = props.product.internalReference || '';
    barcode.value = props.product.barcode || '';
    description.value = props.product.description || '';
    productType.value = props.product.productType;
    categoryId.value = props.product.categoryId || null;
    baseUomId.value = props.product.baseUomId;
    purchaseUomId.value = props.product.purchaseUomId || null;
    salePrice.value = parseFloat(props.product.salePrice) || 0;
    purchasePrice.value = parseFloat(props.product.purchasePrice) || 0;
    canBeSold.value = props.product.canBeSold;
    canBePurchased.value = props.product.canBePurchased;
  } else {
    name.value = '';
    internalReference.value = '';
    barcode.value = '';
    description.value = '';
    productType.value = 'GOODS';
    categoryId.value = null;
    // Default base UoM to 'pcs' if available
    const defaultPcs = productsStore.uoms.find((u) => u.symbol === 'pcs');
    baseUomId.value = defaultPcs ? defaultPcs.id : (productsStore.uoms[0]?.id || '');
    purchaseUomId.value = null;
    salePrice.value = 0;
    purchasePrice.value = 0;
    canBeSold.value = true;
    canBePurchased.value = true;
  }
  errors.value = {};
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      if (productsStore.categories.length === 0) productsStore.fetchCategories();
      if (productsStore.uoms.length === 0) productsStore.fetchUoms();
      resetForm();
    }
  },
  { immediate: true },
);

// If base UoM changes, check if purchase UoM is still compatible
watch(baseUomId, (newBaseId) => {
  if (!newBaseId) return;
  const baseUom = productsStore.uoms.find((u) => u.id === newBaseId);
  if (!baseUom) return;

  if (purchaseUomId.value) {
    const purchaseUom = productsStore.uoms.find((u) => u.id === purchaseUomId.value);
    if (purchaseUom && purchaseUom.categoryId !== baseUom.categoryId) {
      purchaseUomId.value = null;
    }
  }
});

function validate(): boolean {
  const errs: Record<string, string> = {};

  if (!name.value.trim()) {
    errs.name = 'Nama produk wajib diisi';
  }

  if (!baseUomId.value) {
    errs.baseUomId = 'Satuan dasar (Base UoM) wajib dipilih';
  }

  if (salePrice.value < 0) {
    errs.salePrice = 'Harga jual tidak boleh kurang dari 0';
  }

  if (purchasePrice.value < 0) {
    errs.purchasePrice = 'Harga beli tidak boleh kurang dari 0';
  }

  errors.value = errs;
  return Object.keys(errs).length === 0;
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
}

async function handleSave() {
  if (!validate()) return;

  if (isEdit.value && props.product) {
    const res = await productsStore.updateProduct(props.product.id, {
      name: name.value.trim(),
      internalReference: internalReference.value.trim() || null,
      barcode: barcode.value.trim() || null,
      description: description.value.trim() || null,
      productType: productType.value,
      categoryId: categoryId.value || null,
      baseUomId: baseUomId.value,
      purchaseUomId: purchaseUomId.value || null,
      salePrice: Number(salePrice.value),
      purchasePrice: Number(purchasePrice.value),
      canBeSold: canBeSold.value,
      canBePurchased: canBePurchased.value,
    });
    if (res) {
      emit('saved', res);
      emit('update:modelValue', false);
    }
  } else {
    const res = await productsStore.createProduct({
      name: name.value.trim(),
      internalReference: internalReference.value.trim() || undefined,
      barcode: barcode.value.trim() || undefined,
      description: description.value.trim() || undefined,
      productType: productType.value,
      categoryId: categoryId.value || undefined,
      baseUomId: baseUomId.value,
      purchaseUomId: purchaseUomId.value || undefined,
      salePrice: Number(salePrice.value),
      purchasePrice: Number(purchasePrice.value),
      canBeSold: canBeSold.value,
      canBePurchased: canBePurchased.value,
    });
    if (res) {
      emit('saved', res);
      emit('update:modelValue', false);
    }
  }
}

onMounted(() => {
  productsStore.fetchCategories();
  productsStore.fetchUoms();
});
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="720"
    persistent
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="product-form-card">
      <!-- Modal Header -->
      <div class="modal-header d-flex align-center justify-space-between px-6 py-4">
        <div class="d-flex align-center ga-3">
          <div class="header-icon-box">
            <v-icon icon="mdi-package-variant-closed" size="20" color="#79A88B" />
          </div>
          <div>
            <h3 class="modal-title mb-0">
              {{ isEdit ? 'Ubah Data Produk' : 'Tambah Produk Baru' }}
            </h3>
            <p class="modal-subtitle mb-0">
              {{ isEdit ? 'Perbarui informasi katalog master produk' : 'Daftarkan barang fisik atau jasa baru ke dalam sistem' }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="btn-close"
          aria-label="Tutup modal"
          @click="$emit('update:modelValue', false)"
        >
          <v-icon icon="mdi-close" size="20" />
        </button>
      </div>

      <!-- Modal Body -->
      <div class="modal-body px-6 py-4">
        <!-- Product Type Selector -->
        <div class="form-group mb-4">
          <label class="form-label d-block mb-1">Tipe Produk *</label>
          <div class="type-pill-group d-flex ga-2">
            <button
              type="button"
              class="type-pill-btn"
              :class="{ 'is-active': productType === 'GOODS' }"
              @click="productType = 'GOODS'"
            >
              <v-icon icon="mdi-package-variant" size="18" class="mr-1" />
              <span>Barang Fisik (Goods)</span>
            </button>
            <button
              type="button"
              class="type-pill-btn"
              :class="{ 'is-active': productType === 'SERVICE' }"
              @click="productType = 'SERVICE'"
            >
              <v-icon icon="mdi-room-service-outline" size="18" class="mr-1" />
              <span>Jasa & Layanan (Service)</span>
            </button>
          </div>
        </div>

        <!-- Product Name -->
        <div class="form-group mb-4">
          <label class="form-label" for="inp-product-name">Nama Produk *</label>
          <input
            id="inp-product-name"
            v-model="name"
            type="text"
            class="erp-input"
            :class="{ 'has-error': errors.name }"
            placeholder="misal: Meja Kantor Minimalis atau Jasa Instalasi"
          />
          <span v-if="errors.name" class="field-error-msg">{{ errors.name }}</span>
        </div>

        <!-- SKU & Barcode in two columns -->
        <div class="row-2-col mb-4">
          <div class="form-group">
            <label class="form-label" for="inp-product-sku">SKU / Kode Referensi Internal</label>
            <input
              id="inp-product-sku"
              v-model="internalReference"
              type="text"
              class="erp-input"
              placeholder="misal: PRD-FURN-001"
            />
            <span class="field-help-msg">Unik per perusahaan</span>
          </div>
          <div class="form-group">
            <label class="form-label" for="inp-product-barcode">Barcode / EAN</label>
            <input
              id="inp-product-barcode"
              v-model="barcode"
              type="text"
              class="erp-input"
              placeholder="misal: 899100100001"
            />
            <span class="field-help-msg">Opsional kode batang</span>
          </div>
        </div>

        <!-- Category & Base UoM in two columns -->
        <div class="row-2-col mb-4">
          <div class="form-group">
            <label class="form-label" for="sel-product-category">Kategori Produk</label>
            <select
              id="sel-product-category"
              v-model="categoryId"
              class="erp-select"
            >
              <option :value="null">-- Tanpa Kategori --</option>
              <option
                v-for="cat in productsStore.categories"
                :key="cat.id"
                :value="cat.id"
              >
                {{ cat.name }} {{ cat.code ? `(${cat.code})` : '' }}
              </option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="sel-product-base-uom">Satuan Dasar (Base UoM) *</label>
            <select
              id="sel-product-base-uom"
              v-model="baseUomId"
              class="erp-select"
              :class="{ 'has-error': errors.baseUomId }"
            >
              <option value="" disabled>-- Pilih Satuan Dasar --</option>
              <option
                v-for="uom in productsStore.uoms"
                :key="uom.id"
                :value="uom.id"
              >
                {{ uom.name }} ({{ uom.symbol }}) &mdash; {{ uom.categoryName }}
              </option>
            </select>
            <span v-if="errors.baseUomId" class="field-error-msg">{{ errors.baseUomId }}</span>
          </div>
        </div>

        <!-- Purchase UoM (Optional) -->
        <div class="form-group mb-4">
          <label class="form-label" for="sel-product-purchase-uom">
            Satuan Pembelian (Purchase UoM)
            <span v-if="selectedBaseUom" class="text-caption text-muted">
              (Hanya kategori {{ selectedBaseUom.categoryName }})
            </span>
          </label>
          <select
            id="sel-product-purchase-uom"
            v-model="purchaseUomId"
            class="erp-select"
          >
            <option :value="null">Sama dengan Satuan Dasar</option>
            <option
              v-for="uom in compatiblePurchaseUoms"
              :key="uom.id"
              :value="uom.id"
            >
              {{ uom.name }} ({{ uom.symbol }}) [Faktor: {{ uom.conversionFactor }}]
            </option>
          </select>
          <span class="field-help-msg">
            Digunakan bila satuan saat membeli dari vendor berbeda (misal beli per lusin/dozen, jual per pcs)
          </span>
        </div>

        <!-- Selling Price & Purchase Price -->
        <div class="row-2-col mb-4">
          <div class="form-group">
            <label class="form-label" for="inp-sale-price">Harga Jual Acuan (IDR) *</label>
            <input
              id="inp-sale-price"
              v-model.number="salePrice"
              type="number"
              min="0"
              step="1000"
              class="erp-input font-mono"
              :class="{ 'has-error': errors.salePrice }"
              placeholder="0"
              @keydown="onPositiveNumberKeydown"
              @input="salePrice = Math.max(0, Number(salePrice) || 0)"
            />
            <span class="field-help-msg">{{ productsStore.formatIDR(salePrice) }}</span>
            <span v-if="errors.salePrice" class="field-error-msg">{{ errors.salePrice }}</span>
          </div>
          <div class="form-group">
            <label class="form-label" for="inp-purchase-price">Harga Beli Acuan (IDR)</label>
            <input
              id="inp-purchase-price"
              v-model.number="purchasePrice"
              type="number"
              min="0"
              step="1000"
              class="erp-input font-mono"
              :class="{ 'has-error': errors.purchasePrice }"
              placeholder="0"
              @keydown="onPositiveNumberKeydown"
              @input="purchasePrice = Math.max(0, Number(purchasePrice) || 0)"
            />
            <span class="field-help-msg">{{ productsStore.formatIDR(purchasePrice) }}</span>
            <span v-if="errors.purchasePrice" class="field-error-msg">{{ errors.purchasePrice }}</span>
          </div>
        </div>

        <!-- Commercial Flags (Can Be Sold / Can Be Purchased) -->
        <div class="commercial-flags d-flex ga-6 mb-4 p-3 rounded">
          <label class="checkbox-label d-flex align-center ga-2 cursor-pointer">
            <input
              v-model="canBeSold"
              type="checkbox"
              class="erp-checkbox"
            />
            <span class="font-weight-medium">Dapat Dijual (Sales)</span>
          </label>
          <label class="checkbox-label d-flex align-center ga-2 cursor-pointer">
            <input
              v-model="canBePurchased"
              type="checkbox"
              class="erp-checkbox"
            />
            <span class="font-weight-medium">Dapat Dibeli (Purchase)</span>
          </label>
        </div>

        <!-- Description -->
        <div class="form-group mb-2">
          <label class="form-label" for="inp-product-desc">Keterangan / Deskripsi Produk</label>
          <textarea
            id="inp-product-desc"
            v-model="description"
            rows="3"
            class="erp-textarea"
            placeholder="Catatan spesifikasi, dimensi, atau instruksi produk..."
          ></textarea>
        </div>
      </div>

      <!-- Modal Footer -->
      <div class="modal-footer d-flex align-center justify-end ga-3 px-6 py-4">
        <button
          type="button"
          class="btn-cancel"
          :disabled="productsStore.isSaving"
          @click="$emit('update:modelValue', false)"
        >
          Batal
        </button>
        <button
          type="button"
          class="btn-save"
          :disabled="productsStore.isSaving"
          @click="handleSave"
        >
          <v-progress-circular
            v-if="productsStore.isSaving"
            indeterminate
            size="16"
            width="2"
            class="mr-1"
          />
          <span>{{ isEdit ? 'Simpan Perubahan' : 'Buat Produk' }}</span>
        </button>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.product-form-card {
  background-color: var(--erp-surface);
  border-radius: 8px;
  border: 1px solid var(--erp-border);
  box-shadow: 0 10px 25px rgba(52, 76, 64, 0.08);
  color: var(--erp-text-primary);
  display: flex;
  flex-direction: column;
}

.modal-header {
  border-bottom: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.header-icon-box {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background-color: var(--erp-primary-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.modal-subtitle {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.btn-close {
  background: transparent;
  border: none;
  cursor: pointer;
  color: var(--erp-text-secondary);
  border-radius: 4px;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-close:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.modal-body {
  max-height: 70vh;
  overflow-y: auto;
}

.type-pill-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--erp-border);
  background-color: #FFFFFF;
  color: var(--erp-text-secondary);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.type-pill-btn.is-active {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
  color: var(--erp-text-primary);
}

.type-pill-btn:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.form-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin-bottom: 4px;
}

.erp-input,
.erp-select,
.erp-textarea {
  width: 100%;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--erp-text-primary);
  background-color: #FFFFFF;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  transition: border-color 0.15s ease-in-out;
}

.erp-input:focus,
.erp-select:focus,
.erp-textarea:focus {
  outline: none;
  border-color: var(--erp-primary);
}

.erp-input.has-error,
.erp-select.has-error {
  border-color: #DC2626;
}

.field-error-msg {
  display: block;
  font-size: 11px;
  color: #DC2626;
  margin-top: 3px;
}

.field-help-msg {
  display: block;
  font-size: 11px;
  color: var(--erp-text-secondary);
  margin-top: 3px;
}

.row-2-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.commercial-flags {
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
}

.erp-checkbox {
  accent-color: var(--erp-primary);
  width: 16px;
  height: 16px;
}

.font-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.modal-footer {
  border-top: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.btn-cancel {
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  background-color: transparent;
  color: var(--erp-text-secondary);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  cursor: pointer;
}

.btn-cancel:hover {
  background-color: #F0F0EB;
}

.btn-cancel:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.btn-save {
  display: flex;
  align-items: center;
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.btn-save:hover:not(:disabled) {
  opacity: 0.92;
}

.btn-save:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.btn-save:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 600px) {
  .row-2-col {
    grid-template-columns: 1fr;
    gap: 12px;
  }
}
</style>
