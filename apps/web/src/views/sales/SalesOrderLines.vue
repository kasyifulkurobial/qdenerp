<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useProductsStore } from '@/stores/products';

export interface EditableOrderLine {
  id?: string;
  productId: string | null;
  productNameSnapshot?: string;
  productSkuSnapshot?: string | null;
  description: string;
  quantity: number;
  uomId: string;
  uomNameSnapshot?: string;
  unitPrice: number;
  discountPercent: number;
}

const props = withDefaults(
  defineProps<{
    modelValue: EditableOrderLine[];
    readonly?: boolean;
  }>(),
  {
    readonly: false,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditableOrderLine[]): void;
}>();

const productsStore = useProductsStore();

onMounted(async () => {
  if (productsStore.products.length === 0) {
    await productsStore.fetchProducts({ canBeSold: true, isActive: true, limit: 100 });
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }
});

const productOptions = computed(() => {
  return productsStore.products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.internalReference || '',
    salePrice: p.salePrice ? Number(p.salePrice) : 0,
    uomId: p.baseUomId,
    uomName: p.baseUomName || '',
    displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
  }));
});

const uomOptions = computed(() => {
  return productsStore.uoms.map((u) => ({
    id: u.id,
    name: u.name,
    symbol: u.symbol,
    displayName: `${u.name} (${u.symbol})`,
  }));
});

function formatIDR(val: number | string | null | undefined): string {
  if (val === null || val === undefined) return 'Rp 0';
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(num)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num);
}

function calculateLineGross(line: EditableOrderLine): number {
  const qty = Number(line.quantity) || 0;
  const price = Number(line.unitPrice) || 0;
  return qty * price;
}

function calculateLineDiscount(line: EditableOrderLine): number {
  const gross = calculateLineGross(line);
  const discPercent = Math.min(100, Math.max(0, Number(line.discountPercent) || 0));
  return (gross * discPercent) / 100;
}

function calculateLineNet(line: EditableOrderLine): number {
  return calculateLineGross(line) - calculateLineDiscount(line);
}

function handleAddLine() {
  const defaultUom = productsStore.uoms[0]?.id || '';
  const newLine: EditableOrderLine = {
    productId: null,
    productNameSnapshot: '',
    productSkuSnapshot: '',
    description: '',
    quantity: 1,
    uomId: defaultUom,
    unitPrice: 0,
    discountPercent: 0,
  };
  const updated = [...props.modelValue, newLine];
  emit('update:modelValue', updated);
}

function handleRemoveLine(index: number) {
  const updated = [...props.modelValue];
  updated.splice(index, 1);
  emit('update:modelValue', updated);
}

function handleProductChange(lineIndex: number, productId: string | null) {
  const updated = [...props.modelValue];
  const current = updated[lineIndex];
  if (!current) return;
  const line: EditableOrderLine = { ...current };

  if (!productId) {
    line.productId = null;
    line.productNameSnapshot = '';
    line.productSkuSnapshot = '';
    updated[lineIndex] = line;
    emit('update:modelValue', updated);
    return;
  }

  const selected = productOptions.value.find((p) => p.id === productId);
  if (selected) {
    line.productId = selected.id;
    line.productNameSnapshot = selected.name;
    line.productSkuSnapshot = selected.sku || null;
    line.description = selected.displayName;
    line.unitPrice = selected.salePrice;
    if (selected.uomId) {
      line.uomId = selected.uomId;
      line.uomNameSnapshot = selected.uomName;
    }
  }

  updated[lineIndex] = line;
  emit('update:modelValue', updated);
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
}

function handleQuantityChange(lineIndex: number, val: any) {
  const updated = [...props.modelValue];
  const line = updated[lineIndex];
  if (!line) return;
  const num = Math.max(0.0001, Math.abs(Number(val) || 0));
  line.quantity = num;
  emit('update:modelValue', updated);
}

function handlePriceChange(lineIndex: number, val: any) {
  const updated = [...props.modelValue];
  const line = updated[lineIndex];
  if (!line) return;
  const num = Math.max(0, Math.abs(Number(val) || 0));
  line.unitPrice = num;
  emit('update:modelValue', updated);
}

function handleDiscountChange(lineIndex: number, val: any) {
  const updated = [...props.modelValue];
  const line = updated[lineIndex];
  if (!line) return;
  const num = Math.min(100, Math.max(0, Math.abs(Number(val) || 0)));
  line.discountPercent = num;
  emit('update:modelValue', updated);
}

function handleFieldChange() {
  emit('update:modelValue', [...props.modelValue]);
}
</script>

<template>
  <div class="sales-lines-wrapper">
    <div class="table-responsive">
      <table class="sales-lines-table">
        <thead>
          <tr>
            <th class="col-seq text-center">#</th>
            <th class="col-product">Produk & Deskripsi</th>
            <th class="col-qty text-right">Kuantitas</th>
            <th class="col-uom">Satuan</th>
            <th class="col-price text-right">Harga Satuan (Rp)</th>
            <th class="col-disc text-right">Diskon (%)</th>
            <th class="col-total text-right">Total Bersih</th>
            <th v-if="!readonly" class="col-action text-center">Aksi</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="modelValue.length === 0">
            <td :colspan="readonly ? 7 : 8" class="text-center py-6 text-slate-500">
              <v-icon size="32" color="#B4C7BC" class="mb-1">mdi-cart-off</v-icon>
              <p class="text-body-2 mb-2">Belum ada item produk dalam pesanan ini.</p>
              <v-btn
                v-if="!readonly"
                color="#79A88B"
                variant="tonal"
                size="small"
                class="text-none font-weight-bold"
                prepend-icon="mdi-plus"
                @click="handleAddLine"
              >
                Tambah Item Pertama
              </v-btn>
            </td>
          </tr>

          <tr v-for="(line, idx) in modelValue" :key="idx" class="line-row">
            <!-- Sequence -->
            <td class="text-center text-caption font-weight-bold text-slate-500">
              {{ idx + 1 }}
            </td>

            <!-- Product & Description -->
            <td>
              <div v-if="readonly">
                <div class="font-weight-bold text-body-2 text-slate-800">
                  {{ line.productNameSnapshot || line.description || 'Item Kustom' }}
                </div>
                <div v-if="line.productSkuSnapshot" class="text-caption text-slate-500">
                  SKU: {{ line.productSkuSnapshot }}
                </div>
                <div v-if="line.description && line.description !== line.productNameSnapshot" class="text-caption text-slate-600">
                  {{ line.description }}
                </div>
              </div>
              <div v-else class="d-flex flex-column gap-1">
                <v-select
                  v-model="line.productId"
                  :items="productOptions"
                  item-title="displayName"
                  item-value="id"
                  placeholder="Pilih Produk..."
                  variant="outlined"
                  density="compact"
                  hide-details
                  clearable
                  class="product-select"
                  @update:model-value="handleProductChange(idx, $event)"
                />
                <v-text-field
                  v-model="line.description"
                  placeholder="Keterangan / spesifikasi item..."
                  variant="plain"
                  density="compact"
                  hide-details
                  class="desc-input mt-1"
                  @update:model-value="handleFieldChange"
                />
              </div>
            </td>

            <!-- Quantity -->
            <td class="text-right">
              <div v-if="readonly" class="font-weight-medium text-body-2 text-slate-800">
                {{ Number(line.quantity).toLocaleString('id-ID') }}
              </div>
              <v-text-field
                v-else
                v-model.number="line.quantity"
                type="number"
                min="0.0001"
                step="1"
                variant="outlined"
                density="compact"
                hide-details
                class="qty-field"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handleQuantityChange(idx, $event)"
              />
            </td>

            <!-- UoM -->
            <td>
              <div v-if="readonly" class="text-body-2 text-slate-700">
                {{ line.uomNameSnapshot || 'Pcs' }}
              </div>
              <v-select
                v-else
                v-model="line.uomId"
                :items="uomOptions"
                item-title="displayName"
                item-value="id"
                variant="outlined"
                density="compact"
                hide-details
                class="uom-select"
                @update:model-value="handleFieldChange"
              />
            </td>

            <!-- Unit Price -->
            <td class="text-right">
              <div v-if="readonly" class="font-weight-medium text-body-2 text-slate-800">
                {{ formatIDR(line.unitPrice) }}
              </div>
              <v-text-field
                v-else
                v-model.number="line.unitPrice"
                type="number"
                min="0"
                step="500"
                variant="outlined"
                density="compact"
                hide-details
                class="price-field"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handlePriceChange(idx, $event)"
              />
            </td>

            <!-- Discount Percent -->
            <td class="text-right">
              <div v-if="readonly" class="text-body-2 text-slate-700">
                {{ Number(line.discountPercent || 0) }}%
              </div>
              <v-text-field
                v-else
                v-model.number="line.discountPercent"
                type="number"
                min="0"
                max="100"
                step="1"
                variant="outlined"
                density="compact"
                hide-details
                class="disc-field"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handleDiscountChange(idx, $event)"
              />
            </td>

            <!-- Line Total -->
            <td class="text-right">
              <div class="font-weight-bold text-body-2 text-slate-800">
                {{ formatIDR(calculateLineNet(line)) }}
              </div>
              <div v-if="Number(line.discountPercent) > 0" class="text-caption text-slate-400 text-decoration-line-through">
                {{ formatIDR(calculateLineGross(line)) }}
              </div>
            </td>

            <!-- Action -->
            <td v-if="!readonly" class="text-center">
              <v-btn
                icon="mdi-trash-can-outline"
                variant="text"
                color="red-lighten-1"
                density="comfortable"
                size="small"
                @click="handleRemoveLine(idx)"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Bottom Action Button -->
    <div v-if="!readonly" class="mt-3 d-flex justify-start">
      <v-btn
        color="#79A88B"
        variant="tonal"
        size="small"
        prepend-icon="mdi-plus"
        class="text-none font-weight-bold"
        @click="handleAddLine"
      >
        Tambah Baris Produk
      </v-btn>
    </div>
  </div>
</template>

<style scoped>
.sales-lines-wrapper {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
  padding: 12px;
}

.table-responsive {
  overflow-x: auto;
}

.sales-lines-table {
  width: 100%;
  border-collapse: collapse;
}

.sales-lines-table th {
  background-color: #FAFAF6;
  color: #344C40;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  padding: 10px 12px;
  border-bottom: 2px solid #E5E9E4;
}

.sales-lines-table td {
  padding: 8px 12px;
  border-bottom: 1px solid #F0F4F1;
  vertical-align: middle;
}

.col-seq {
  width: 40px;
}

.col-product {
  min-width: 250px;
}

.col-qty {
  width: 110px;
}

.col-uom {
  width: 140px;
}

.col-price {
  width: 150px;
}

.col-disc {
  width: 100px;
}

.col-total {
  width: 140px;
}

.col-action {
  width: 50px;
}

.product-select :deep(.v-field__input) {
  font-size: 0.85rem;
  padding-top: 4px;
  padding-bottom: 4px;
}

.desc-input :deep(.v-field__input) {
  font-size: 0.8rem;
  padding-top: 0;
  padding-bottom: 0;
  color: #64748B;
}

.qty-field :deep(.v-field__input),
.price-field :deep(.v-field__input),
.disc-field :deep(.v-field__input) {
  font-size: 0.85rem;
  text-align: right;
  padding-top: 4px;
  padding-bottom: 4px;
}

.uom-select :deep(.v-field__input) {
  font-size: 0.85rem;
  padding-top: 4px;
  padding-bottom: 4px;
}

.text-slate-800 {
  color: #1E293B;
}

.text-slate-700 {
  color: #334155;
}

.text-slate-600 {
  color: #475569;
}

.text-slate-500 {
  color: #64748B;
}

.text-slate-400 {
  color: #94A3B8;
}
</style>
