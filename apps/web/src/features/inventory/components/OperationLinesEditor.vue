<script setup lang="ts">
import { formatQty } from '../inventory.meta';

export interface EditableOperationLine {
  key: number;
  productId: string | null;
  uomId: string | null;
  quantity: number | null;
}

interface Option {
  value: string;
  title: string;
}

const props = defineProps<{
  modelValue: EditableOperationLine[];
  /** `planned` for receipts/deliveries/transfers, `counted` for adjustments. */
  mode: 'planned' | 'counted';
  productOptions: Option[];
  uomOptionsFor: (productId: string | null) => Option[];
  /** Current system quantity per product id (base UoM), shown for adjustments as a reference only. */
  systemQuantity?: Record<string, { quantity: string; uom: string }>;
  locked?: boolean;
  errors?: Record<number, string>;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditableOperationLine[]): void;
  (e: 'search-products', value: string): void;
  (e: 'product-selected', productId: string, key: number): void;
}>();

let nextKey = Date.now();

function update(key: number, patch: Partial<EditableOperationLine>) {
  emit('update:modelValue', props.modelValue.map((l) => (l.key === key ? { ...l, ...patch } : l)));
}

function addLine() {
  emit('update:modelValue', [...props.modelValue, { key: nextKey++, productId: null, uomId: null, quantity: null }]);
}

function removeLine(key: number) {
  emit('update:modelValue', props.modelValue.filter((l) => l.key !== key));
}

function onProduct(key: number, productId: string | null) {
  update(key, { productId, uomId: null });
  if (productId) emit('product-selected', productId, key);
}

function onQuantity(key: number, raw: string) {
  const value = raw === '' ? null : Number(raw);
  update(key, { quantity: value === null || Number.isNaN(value) ? null : value });
}
</script>

<template>
  <div class="lines-editor">
    <div class="lines-scroll">
      <table class="lines-table">
        <thead>
          <tr>
            <th class="col-seq">#</th>
            <th>Produk *</th>
            <th class="col-uom">Satuan *</th>
            <th v-if="mode === 'counted'" class="col-num">Stok sistem</th>
            <th class="col-num">{{ mode === 'counted' ? 'Hasil hitung fisik *' : 'Kuantitas rencana *' }}</th>
            <th v-if="!locked" class="col-action"><span class="sr-only">Aksi</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(line, idx) in modelValue" :key="line.key">
            <td class="col-seq">{{ idx + 1 }}</td>
            <td>
              <v-autocomplete
                :model-value="line.productId"
                :items="productOptions"
                :disabled="locked"
                placeholder="Cari produk barang…"
                density="compact"
                variant="outlined"
                hide-details="auto"
                :error-messages="errors?.[line.key]"
                no-data-text="Produk barang tidak ditemukan"
                aria-label="Produk"
                @update:search="(v: string) => emit('search-products', v)"
                @update:model-value="(v: string | null) => onProduct(line.key, v)"
              />
            </td>
            <td class="col-uom">
              <v-select
                :model-value="line.uomId"
                :items="uomOptionsFor(line.productId)"
                :disabled="locked || !line.productId"
                density="compact"
                variant="outlined"
                hide-details
                aria-label="Satuan"
                @update:model-value="(v: string) => update(line.key, { uomId: v })"
              />
            </td>
            <td v-if="mode === 'counted'" class="col-num system-qty">
              <template v-if="line.productId && systemQuantity">
                {{ formatQty(systemQuantity[line.productId]?.quantity ?? '0') }}
                <span class="uom">{{ systemQuantity[line.productId]?.uom ?? '' }}</span>
              </template>
              <template v-else>—</template>
            </td>
            <td class="col-num">
              <v-text-field
                :model-value="line.quantity ?? ''"
                type="number"
                :min="mode === 'counted' ? 0 : 0.0001"
                step="any"
                density="compact"
                variant="outlined"
                hide-details
                class="qty-input"
                :aria-label="mode === 'counted' ? 'Hasil hitung fisik' : 'Kuantitas rencana'"
                @update:model-value="(v: string) => onQuantity(line.key, v)"
              />
            </td>
            <td v-if="!locked" class="col-action">
              <v-btn
                icon="mdi-delete-outline"
                variant="text"
                size="small"
                color="error"
                :disabled="modelValue.length <= 1"
                aria-label="Hapus baris"
                @click="removeLine(line.key)"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <v-btn v-if="!locked" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="addLine">
      Tambah baris
    </v-btn>
    <p v-if="mode === 'counted'" class="lines-hint">
      Stok sistem hanya sebagai acuan. Selisih dihitung ulang oleh server terhadap stok saat penyesuaian diposting.
    </p>
  </div>
</template>

<style scoped>
.lines-scroll {
  /* positioned so the sr-only labels inside scroll with the table instead of widening the page */
  position: relative;
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 640px;
}

.lines-table th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
  white-space: nowrap;
}

.lines-table td {
  padding: 8px 12px;
  border-top: 1px solid var(--erp-divider);
  vertical-align: top;
}

.col-seq {
  width: 40px;
  text-align: left;
  color: var(--erp-text-muted);
  padding-top: 16px !important;
}

.col-uom {
  width: 170px;
}

.col-num {
  width: 170px;
  text-align: left;
}

.col-action {
  width: 52px;
  text-align: left;
}

.system-qty {
  padding-top: 16px !important;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-secondary);
}

.uom {
  color: var(--erp-text-muted);
  font-size: 12px;
}

.qty-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.lines-hint {
  font-size: 12px;
  color: var(--erp-text-secondary);
  margin: 8px 0 0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
