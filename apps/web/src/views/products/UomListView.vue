<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import type { UomDto, UomConversionResultDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';

const productsStore = useProductsStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('products.uom.manage'));

// Tab view
type ActiveTab = 'catalog' | 'calculator';
const activeTab = ref<ActiveTab>('catalog');

// Modal states
const isModalOpen = ref(false);
const editingUom = ref<UomDto | null>(null);
const formCategoryId = ref('');
const formName = ref('');
const formSymbol = ref('');
const formFactor = ref<string>('1.0');
const formPrecision = ref<string>('0.001');
const formIsBaseUnit = ref(false);
const formErrors = ref<Record<string, string>>({});

// Calculator states
const calcCategoryId = ref<string>('');
const calcFromUomId = ref<string>('');
const calcToUomId = ref<string>('');
const calcQuantity = ref<number>(10);
const calcResult = ref<UomConversionResultDto | null>(null);
const isConverting = ref(false);

// Filter calculator UoMs by chosen category
const calculatorUoms = computed(() => {
  if (!calcCategoryId.value) return [];
  return productsStore.uoms.filter((u) => u.categoryId === calcCategoryId.value);
});

function openCreateModal() {
  editingUom.value = null;
  formCategoryId.value = productsStore.uomCategories[0]?.id || '';
  formName.value = '';
  formSymbol.value = '';
  formFactor.value = '1.0';
  formPrecision.value = '0.001';
  formIsBaseUnit.value = false;
  formErrors.value = {};
  isModalOpen.value = true;
}

function openEditModal(u: UomDto) {
  editingUom.value = u;
  formCategoryId.value = u.categoryId;
  formName.value = u.name;
  formSymbol.value = u.symbol;
  formFactor.value = u.conversionFactor;
  formPrecision.value = u.roundingPrecision;
  formIsBaseUnit.value = u.isBaseUnit;
  formErrors.value = {};
  isModalOpen.value = true;
}

function validate(): boolean {
  const errs: Record<string, string> = {};
  if (!formCategoryId.value) errs.categoryId = 'Kategori satuan wajib dipilih';
  if (!formName.value.trim()) errs.name = 'Nama satuan wajib diisi';
  if (!formSymbol.value.trim()) errs.symbol = 'Simbol satuan wajib diisi';

  const factorNum = parseFloat(formFactor.value);
  if (isNaN(factorNum) || factorNum <= 0) {
    errs.factor = 'Faktor konversi harus berupa angka positif lebih dari nol';
  }

  formErrors.value = errs;
  return Object.keys(errs).length === 0;
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
}

function onPositiveDecimalKeydown(e: KeyboardEvent) {
  if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'].includes(e.key)) return;
  if (e.ctrlKey || e.metaKey) return;
  if (!/^[0-9.]$/.test(e.key)) {
    e.preventDefault();
  }
}

async function handleSaveUom() {
  if (!validate()) return;

  if (editingUom.value) {
    const res = await productsStore.updateUom(editingUom.value.id, {
      name: formName.value.trim(),
      symbol: formSymbol.value.trim(),
      conversionFactor: formFactor.value,
      roundingPrecision: formPrecision.value,
    });
    if (res) isModalOpen.value = false;
  } else {
    const res = await productsStore.createUom({
      categoryId: formCategoryId.value,
      name: formName.value.trim(),
      symbol: formSymbol.value.trim(),
      conversionFactor: formFactor.value,
      roundingPrecision: formPrecision.value,
      isBaseUnit: formIsBaseUnit.value,
    });
    if (res) isModalOpen.value = false;
  }
}

async function handleRunConversion() {
  if (!calcFromUomId.value || !calcToUomId.value || calcQuantity.value === undefined) return;
  isConverting.value = true;
  calcResult.value = null;

  const res = await productsStore.convertUom(
    calcFromUomId.value,
    calcToUomId.value,
    calcQuantity.value,
  );
  if (res) {
    calcResult.value = res;
  }
  isConverting.value = false;
}

// When calculator category changes, reset selection
function onCalcCategoryChange() {
  const units = calculatorUoms.value;
  calcFromUomId.value = units[0]?.id || '';
  calcToUomId.value = units[1]?.id || units[0]?.id || '';
  calcResult.value = null;
}

onMounted(async () => {
  await productsStore.fetchUomCategories();
  await productsStore.fetchUoms();

  if (productsStore.uomCategories.length > 0) {
    calcCategoryId.value = productsStore.uomCategories[0]!.id;
    onCalcCategoryChange();
  }
});
</script>

<template>
  <div class="uom-page w-100">
    <!-- Header -->
    <div class="page-header d-flex flex-wrap align-center justify-space-between ga-4 px-6 py-4">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <v-icon icon="mdi-scale-balance" size="24" color="#79A88B" />
          <h1 class="page-title mb-0">Satuan Ukuran (Units of Measure - UoM)</h1>
          <span class="total-badge">{{ productsStore.uoms.length }} satuan</span>
        </div>
        <p class="page-subtitle mb-0">
          Standarisasi rasio konversi satuan dasar dan multi-kemasan untuk transaksi ERP
        </p>
      </div>

      <div class="d-flex align-center ga-3">
        <!-- Sub-navigation tabs -->
        <div class="tab-toggle-group d-flex ga-1">
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'catalog' }"
            @click="activeTab = 'catalog'"
          >
            <v-icon icon="mdi-format-list-bulleted" size="16" class="mr-1" />
            <span>Katalog Satuan</span>
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'calculator' }"
            @click="activeTab = 'calculator'"
          >
            <v-icon icon="mdi-calculator" size="16" class="mr-1" />
            <span>Kalkulator Konversi</span>
          </button>
        </div>

        <button
          v-if="canManage && activeTab === 'catalog'"
          type="button"
          class="btn-primary-create"
          @click="openCreateModal"
        >
          <v-icon icon="mdi-plus" size="18" class="mr-1" />
          <span>Tambah Satuan</span>
        </button>
      </div>
    </div>

    <!-- Tab 1: Katalog Satuan Ukuran -->
    <div v-if="activeTab === 'catalog'" class="content-body px-6 py-4">
      <div class="categories-list d-flex flex-column ga-6">
        <div
          v-for="cat in productsStore.uomCategories"
          :key="cat.id"
          class="cat-group-card"
        >
          <div class="cat-group-header px-5 py-3 d-flex align-center justify-space-between">
            <div class="d-flex align-center ga-2">
              <v-icon icon="mdi-tag-outline" size="18" color="#79A88B" />
              <span class="cat-group-title">Kategori: {{ cat.name }}</span>
            </div>
            <span class="text-caption text-secondary">
              {{ cat.uoms?.length || 0 }} satuan terdaftar
            </span>
          </div>

          <div class="erp-table-wrapper">
            <table class="erp-table">
              <thead>
                <tr>
                  <th>Nama Satuan</th>
                  <th>Simbol</th>
                  <th>Peran Satuan</th>
                  <th>Faktor terhadap Satuan Dasar</th>
                  <th>Presisi Desimal</th>
                  <th>Status</th>
                  <th v-if="canManage" class="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in cat.uoms" :key="u.id">
                  <td>
                    <span class="font-weight-bold">{{ u.name }}</span>
                  </td>
                  <td>
                    <span class="symbol-badge font-mono">{{ u.symbol }}</span>
                  </td>
                  <td>
                    <span
                      class="role-badge"
                      :class="{ 'is-base': u.isBaseUnit, 'is-secondary': !u.isBaseUnit }"
                    >
                      <v-icon :icon="u.isBaseUnit ? 'mdi-star' : 'mdi-scale'" size="13" class="mr-1" />
                      <span>{{ u.isBaseUnit ? 'Satuan Dasar (Base Unit)' : 'Satuan Turunan' }}</span>
                    </span>
                  </td>
                  <td>
                    <span class="font-mono font-weight-medium">
                      {{ u.conversionFactor }}
                    </span>
                    <span class="text-caption text-secondary ml-1">
                      (1 {{ u.symbol }} = {{ u.conversionFactor }} {{ cat.uoms?.find(x => x.isBaseUnit)?.symbol || 'base' }})
                    </span>
                  </td>
                  <td>
                    <span class="font-mono text-caption">{{ u.roundingPrecision }}</span>
                  </td>
                  <td>
                    <span class="status-chip" :class="{ 'is-active': u.isActive }">
                      {{ u.isActive ? 'Aktif' : 'Non-aktif' }}
                    </span>
                  </td>
                  <td v-if="canManage" class="text-right">
                    <button
                      type="button"
                      class="table-action-btn"
                      title="Ubah Satuan"
                      @click="openEditModal(u)"
                    >
                      <v-icon icon="mdi-pencil-outline" size="16" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- Tab 2: Kalkulator Konversi Satuan -->
    <div v-else class="content-body px-6 py-6">
      <div class="calculator-card p-6 mx-auto">
        <div class="d-flex align-center ga-2 mb-2">
          <v-icon icon="mdi-calculator-variant" size="24" color="#79A88B" />
          <h2 class="calc-title mb-0">Uji Coba Konversi Satuan Ukuran</h2>
        </div>
        <p class="text-caption text-secondary mb-6">
          Kalkulator ini menggunakan mesin kalkulasi Decimal berpresisi tinggi yang sama dengan transaksi backend API.
        </p>

        <!-- Category Selector -->
        <div class="form-group mb-5">
          <label class="form-label" for="sel-calc-cat">Pilih Kategori Satuan *</label>
          <select
            id="sel-calc-cat"
            v-model="calcCategoryId"
            class="erp-select"
            @change="onCalcCategoryChange"
          >
            <option
              v-for="cat in productsStore.uomCategories"
              :key="cat.id"
              :value="cat.id"
            >
              {{ cat.name }} ({{ cat.uoms?.length || 0 }} satuan)
            </option>
          </select>
        </div>

        <!-- Conversion Grid -->
        <div class="calc-grid mb-6">
          <div class="form-group">
            <label class="form-label" for="inp-calc-qty">Kuantitas Asal</label>
            <input
              id="inp-calc-qty"
              v-model.number="calcQuantity"
              type="number"
              min="0.0001"
              step="any"
              class="erp-input font-mono"
              @keydown="onPositiveNumberKeydown"
              @input="calcQuantity = Math.max(0, Number(calcQuantity) || 0)"
            />
          </div>
          <div class="form-group">
            <label class="form-label" for="sel-calc-from">Dari Satuan</label>
            <select
              id="sel-calc-from"
              v-model="calcFromUomId"
              class="erp-select"
            >
              <option
                v-for="u in calculatorUoms"
                :key="u.id"
                :value="u.id"
              >
                {{ u.name }} ({{ u.symbol }})
              </option>
            </select>
          </div>
          <div class="d-flex align-center justify-center pt-4">
            <v-icon icon="mdi-arrow-right-bold" size="24" color="#79A88B" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sel-calc-to">Ke Satuan Tujuan</label>
            <select
              id="sel-calc-to"
              v-model="calcToUomId"
              class="erp-select"
            >
              <option
                v-for="u in calculatorUoms"
                :key="u.id"
                :value="u.id"
              >
                {{ u.name }} ({{ u.symbol }})
              </option>
            </select>
          </div>
        </div>

        <button
          type="button"
          class="btn-run-calc w-100"
          :disabled="isConverting || !calcFromUomId || !calcToUomId"
          @click="handleRunConversion"
        >
          <v-progress-circular
            v-if="isConverting"
            indeterminate
            size="16"
            width="2"
            class="mr-2"
          />
          <span>Hitung Konversi Persis (Decimal)</span>
        </button>

        <!-- Result Box -->
        <div v-if="calcResult" class="calc-result-box mt-6 p-4 rounded text-center">
          <span class="text-caption text-secondary d-block mb-1">Hasil Konversi:</span>
          <div class="result-formula font-mono my-2">
            <strong>{{ calcResult.originalQuantity }} {{ calcResult.fromSymbol }}</strong>
            <span class="mx-2">=</span>
            <strong class="highlight-val">{{ calcResult.convertedQuantity }} {{ calcResult.toSymbol }}</strong>
          </div>
          <span class="text-caption text-secondary">
            Faktor rasio: 1 {{ calcResult.fromSymbol }} = {{ calcResult.conversionFactor }} {{ calcResult.toSymbol }} (Kategori {{ calcResult.categoryName }})
          </span>
        </div>
      </div>
    </div>

    <!-- Create/Edit UoM Modal -->
    <v-dialog v-model="isModalOpen" max-width="540" persistent>
      <div class="uom-modal-card">
        <div class="modal-header d-flex align-center justify-space-between px-6 py-4">
          <h3 class="modal-title mb-0">
            {{ editingUom ? 'Ubah Satuan Ukuran' : 'Tambah Satuan Ukuran Baru' }}
          </h3>
          <button type="button" class="btn-close" @click="isModalOpen = false">
            <v-icon icon="mdi-close" size="20" />
          </button>
        </div>

        <div class="modal-body px-6 py-4">
          <div class="form-group mb-4">
            <label class="form-label" for="inp-uom-cat">Kategori Satuan *</label>
            <select
              id="inp-uom-cat"
              v-model="formCategoryId"
              class="erp-select"
              :disabled="Boolean(editingUom)"
            >
              <option
                v-for="cat in productsStore.uomCategories"
                :key="cat.id"
                :value="cat.id"
              >
                {{ cat.name }}
              </option>
            </select>
            <span v-if="formErrors.categoryId" class="field-error-msg">{{ formErrors.categoryId }}</span>
          </div>

          <div class="row-2-col mb-4">
            <div class="form-group">
              <label class="form-label" for="inp-uom-name">Nama Satuan *</label>
              <input
                id="inp-uom-name"
                v-model="formName"
                type="text"
                class="erp-input"
                :class="{ 'has-error': formErrors.name }"
                placeholder="misal: Dozen, Rim, Gross"
              />
              <span v-if="formErrors.name" class="field-error-msg">{{ formErrors.name }}</span>
            </div>
            <div class="form-group">
              <label class="form-label" for="inp-uom-symbol">Simbol Singkatan *</label>
              <input
                id="inp-uom-symbol"
                v-model="formSymbol"
                type="text"
                class="erp-input font-mono"
                :class="{ 'has-error': formErrors.symbol }"
                placeholder="misal: dozen, rim"
              />
              <span v-if="formErrors.symbol" class="field-error-msg">{{ formErrors.symbol }}</span>
            </div>
          </div>

          <div class="row-2-col mb-4">
            <div class="form-group">
              <label class="form-label" for="inp-uom-factor">Faktor terhadap Satuan Dasar *</label>
              <input
                id="inp-uom-factor"
                v-model="formFactor"
                type="text"
                class="erp-input font-mono"
                :class="{ 'has-error': formErrors.factor }"
                placeholder="1.0"
                @keydown="onPositiveDecimalKeydown"
                @input="formFactor = formFactor.replace(/[^0-9.]/g, '')"
              />
              <span class="field-help-msg">
                1 {{ formSymbol || 'satuan' }} = X satuan dasar
              </span>
              <span v-if="formErrors.factor" class="field-error-msg">{{ formErrors.factor }}</span>
            </div>
            <div class="form-group">
              <label class="form-label" for="inp-uom-precision">Presisi Pembulatan</label>
              <input
                id="inp-uom-precision"
                v-model="formPrecision"
                type="text"
                class="erp-input font-mono"
                placeholder="0.001"
                @keydown="onPositiveDecimalKeydown"
                @input="formPrecision = formPrecision.replace(/[^0-9.]/g, '')"
              />
            </div>
          </div>

          <!-- Base Unit Checkbox (only on create) -->
          <div v-if="!editingUom" class="form-group mb-2 p-3 rounded base-unit-box">
            <label class="checkbox-label d-flex align-center ga-2 cursor-pointer">
              <input
                v-model="formIsBaseUnit"
                type="checkbox"
                class="erp-checkbox"
                @change="formIsBaseUnit ? formFactor = '1.0' : null"
              />
              <span class="font-weight-medium">Jadikan Satuan Dasar (Base Unit) untuk Kategori Ini</span>
            </label>
            <p class="text-caption text-secondary mt-1 mb-0">
              Perhatian: Setiap kategori hanya boleh memiliki 1 satuan dasar dengan faktor tepat 1.0.
            </p>
          </div>
        </div>

        <div class="modal-footer d-flex align-center justify-end ga-3 px-6 py-4">
          <button type="button" class="btn-cancel" @click="isModalOpen = false">Batal</button>
          <button type="button" class="btn-save" :disabled="productsStore.isSaving" @click="handleSaveUom">
            <span>{{ editingUom ? 'Simpan Perubahan' : 'Buat Satuan' }}</span>
          </button>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<style scoped>
.uom-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.page-header {
  border-bottom: 1px solid var(--erp-border);
  background-color: var(--erp-surface);
}

.page-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.total-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: var(--erp-primary-soft);
  color: var(--erp-primary);
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.tab-toggle-group {
  background-color: #F0F0EB;
  padding: 3px;
  border-radius: 6px;
}

.tab-btn {
  display: flex;
  align-items: center;
  padding: 6px 14px;
  font-size: 12px;
  font-weight: 600;
  border: none;
  background: transparent;
  color: var(--erp-text-secondary);
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab-btn.is-active {
  background-color: #FFFFFF;
  color: var(--erp-text-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}

.tab-btn:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.btn-primary-create {
  display: flex;
  align-items: center;
  padding: 8px 18px;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.cat-group-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 8px;
  overflow: hidden;
}

.cat-group-header {
  background-color: #FAFAF6;
  border-bottom: 1px solid var(--erp-border);
}

.cat-group-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.erp-table-wrapper {
  overflow-x: auto;
}

.erp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.erp-table thead tr {
  background-color: #FFFFFF;
  border-bottom: 1px solid var(--erp-border);
}

.erp-table th {
  padding: 10px 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.erp-table td {
  padding: 10px 14px;
  border-bottom: 1px solid #F0F0EB;
  color: var(--erp-text-primary);
  vertical-align: middle;
}

.symbol-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: #F1F5F9;
  color: #334155;
  border: 1px solid var(--erp-border);
}

.role-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.role-badge.is-base {
  background-color: #FEF3C7;
  color: #B45309;
}

.role-badge.is-secondary {
  background-color: #F1F5F9;
  color: #64748B;
}

.status-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: #DCFCE7;
  color: #15803D;
}

.table-action-btn {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--erp-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.table-action-btn:hover {
  background-color: #F1F5F9;
  color: var(--erp-text-primary);
}

.calculator-card {
  max-width: 640px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
}

.calc-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.calc-grid {
  display: grid;
  grid-template-columns: 1fr 1.3fr 40px 1.3fr;
  gap: 12px;
  align-items: center;
}

.btn-run-calc {
  padding: 10px 20px;
  font-size: 13px;
  font-weight: 600;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-run-calc:hover:not(:disabled) {
  opacity: 0.92;
}

.calc-result-box {
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
}

.result-formula {
  font-size: 18px;
  color: var(--erp-text-primary);
}

.highlight-val {
  color: var(--erp-primary);
  font-size: 20px;
}

.uom-modal-card {
  background-color: #FFFFFF;
  border-radius: 8px;
  border: 1px solid var(--erp-border);
  box-shadow: 0 10px 25px rgba(52, 76, 64, 0.08);
  color: var(--erp-text-primary);
}

.modal-header {
  border-bottom: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.modal-title {
  font-size: 15px;
  font-weight: 700;
}

.modal-footer {
  border-top: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.btn-close {
  background: transparent;
  border: none;
  cursor: pointer;
  color: var(--erp-text-secondary);
}

.form-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 4px;
}

.erp-input,
.erp-select {
  width: 100%;
  padding: 8px 12px;
  font-size: 13px;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  background-color: #FFFFFF;
}

.erp-input:focus,
.erp-select:focus {
  outline: none;
  border-color: var(--erp-primary);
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

.base-unit-box {
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
}

.erp-checkbox {
  accent-color: var(--erp-primary);
  width: 16px;
  height: 16px;
}

.btn-cancel {
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  background: transparent;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.btn-save {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.font-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (max-width: 600px) {
  .calc-grid {
    grid-template-columns: 1fr;
  }
}
</style>
