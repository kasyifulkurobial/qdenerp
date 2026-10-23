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

// Products of existing lines may be outside the loaded page; they are listed from the line snapshot so the select shows a name
const productOptions = computed(() => {
  const options = productsStore.products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.internalReference || '',
    salePrice: p.salePrice ? Number(p.salePrice) : 0,
    uomId: p.baseUomId,
    uomName: p.baseUomName || '',
    displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
  }));
  for (const line of props.modelValue) {
    if (!line.productId || !line.productNameSnapshot || options.some((o) => o.id === line.productId)) continue;
    const sku = line.productSkuSnapshot || '';
    options.push({
      id: line.productId,
      name: line.productNameSnapshot,
      sku,
      salePrice: Number(line.unitPrice) || 0,
      uomId: line.uomId,
      uomName: line.uomNameSnapshot || '',
      displayName: sku ? `[${sku}] ${line.productNameSnapshot}` : line.productNameSnapshot,
    });
  }
  return options;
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
  <div class="sales-lines">
    <div class="wp-table-scroll">
      <table class="wp-table lines-table" :class="{ editable: !readonly }">
        <thead>
          <tr>
            <th class="col-seq">#</th>
            <th>Produk dan keterangan</th>
            <th class="col-qty">Kuantitas</th>
            <th class="col-uom">Satuan</th>
            <th class="col-price">Harga satuan</th>
            <th class="col-disc">Diskon %</th>
            <th class="col-total">Jumlah</th>
            <th v-if="!readonly" class="col-action"><span class="sr-only">Aksi</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="modelValue.length === 0">
            <td :colspan="readonly ? 7 : 8" class="empty-cell">
              <span class="wp-muted">Belum ada baris produk.</span>
            </td>
          </tr>

          <tr v-for="(line, idx) in modelValue" :key="idx">
            <td class="col-seq seq">{{ idx + 1 }}</td>

            <td>
              <template v-if="readonly">
                <span class="wp-strong">{{ line.productNameSnapshot || line.description || 'Item kustom' }}</span>
                <span v-if="line.productSkuSnapshot" class="wp-muted">, {{ line.productSkuSnapshot }}</span>
                <div v-if="line.description && line.description !== line.productNameSnapshot" class="wp-muted">{{ line.description }}</div>
              </template>
              <template v-else>
                <v-autocomplete
                  v-model="line.productId"
                  :items="productOptions"
                  item-title="displayName"
                  item-value="id"
                  placeholder="Pilih produk"
                  variant="outlined"
                  density="compact"
                  hide-details
                  clearable
                  aria-label="Produk"
                  @update:model-value="handleProductChange(idx, $event)"
                />
                <v-text-field
                  v-model="line.description"
                  placeholder="Keterangan atau spesifikasi"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="mt-1"
                  aria-label="Keterangan"
                  @update:model-value="handleFieldChange"
                />
              </template>
            </td>

            <td class="col-qty">
              <span v-if="readonly" class="wp-num">{{ Number(line.quantity).toLocaleString('id-ID') }}</span>
              <v-text-field
                v-else
                v-model.number="line.quantity"
                type="number"
                min="0.0001"
                step="1"
                variant="outlined"
                density="compact"
                hide-details
                class="num-input"
                aria-label="Kuantitas"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handleQuantityChange(idx, $event)"
              />
            </td>

            <td class="col-uom">
              <span v-if="readonly">{{ line.uomNameSnapshot || 'Pcs' }}</span>
              <v-select
                v-else
                v-model="line.uomId"
                :items="uomOptions"
                item-title="displayName"
                item-value="id"
                variant="outlined"
                density="compact"
                hide-details
                aria-label="Satuan"
                @update:model-value="handleFieldChange"
              />
            </td>

            <td class="col-price">
              <span v-if="readonly" class="wp-num">{{ formatIDR(line.unitPrice) }}</span>
              <v-text-field
                v-else
                v-model.number="line.unitPrice"
                type="number"
                min="0"
                step="500"
                variant="outlined"
                density="compact"
                hide-details
                class="num-input"
                aria-label="Harga satuan"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handlePriceChange(idx, $event)"
              />
            </td>

            <td class="col-disc">
              <span v-if="readonly" class="wp-num">{{ Number(line.discountPercent) ? `${Number(line.discountPercent)}%` : '—' }}</span>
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
                class="num-input"
                aria-label="Diskon persen"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="handleDiscountChange(idx, $event)"
              />
            </td>

            <td class="col-total">
              <div class="wp-num wp-strong">{{ formatIDR(calculateLineNet(line)) }}</div>
              <div v-if="Number(line.discountPercent) > 0" class="wp-num wp-muted">sebelum diskon {{ formatIDR(calculateLineGross(line)) }}</div>
            </td>

            <td v-if="!readonly" class="col-action">
              <v-tooltip text="Hapus baris" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="tip" icon="mdi-delete-outline" variant="text" color="error" size="small" aria-label="Hapus baris" @click="handleRemoveLine(idx)" />
                </template>
              </v-tooltip>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <v-btn v-if="!readonly" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="handleAddLine">Tambah baris</v-btn>
  </div>
</template>

<style scoped>
.lines-table.editable {
  min-width: 900px;
}

.lines-table.editable td {
  vertical-align: top;
}

.col-seq {
  width: 40px;
}

.seq {
  color: var(--erp-text-muted);
}

.editable .seq,
.editable .col-total {
  padding-top: 16px;
}

.col-qty {
  width: 110px;
}

.col-uom {
  width: 150px;
}

.col-price {
  width: 150px;
}

.col-disc {
  width: 100px;
}

.col-total {
  width: 160px;
}

.col-action {
  width: 52px;
}

.editable .col-action {
  padding-top: 8px;
}

.empty-cell {
  padding: 20px 12px !important;
}

.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
