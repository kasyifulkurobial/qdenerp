<script setup lang="ts">
import { computed } from 'vue';
import type { InvoiceLineKind } from '@nusa-erp/core-manifest';
import { formatIdr } from '../invoicing.meta';

export interface EditableInvoiceLine {
  key: number;
  lineKind: InvoiceLineKind;
  productId: string | null;
  productName: string | null;
  description: string;
  quantity: number | null;
  uomId: string | null;
  unitPrice: number | null;
  discountPercent: number | null;
}

interface Option {
  value: string;
  title: string;
}

const props = defineProps<{
  modelValue: EditableInvoiceLine[];
  /** Lines generated from an order or original document: product, unit and links are fixed. */
  linked: boolean;
  productOptions: Option[];
  uomOptionsFor: (productId: string | null) => Option[];
  errors?: Record<number, string>;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditableInvoiceLine[]): void;
  (e: 'search-products', value: string): void;
  (e: 'product-selected', productId: string, key: number): void;
}>();

let nextKey = Date.now();

function update(key: number, patch: Partial<EditableInvoiceLine>) {
  emit('update:modelValue', props.modelValue.map((l) => (l.key === key ? { ...l, ...patch } : l)));
}

function num(raw: string): number | null {
  if (raw === '') return null;
  const v = Number(raw);
  return Number.isNaN(v) ? null : v;
}

/** Preview only; the server recomputes and rounds every amount (IDR, 2 decimals, half-up). */
function lineTotal(l: EditableInvoiceLine): number {
  const gross = Math.round((l.quantity ?? 0) * (l.unitPrice ?? 0) * 100) / 100;
  return gross - Math.round(gross * (l.discountPercent ?? 0)) / 100;
}

const total = computed(() => props.modelValue.reduce((acc, l) => acc + lineTotal(l), 0));

function addLine() {
  emit('update:modelValue', [
    ...props.modelValue,
    { key: nextKey++, lineKind: 'PRODUCT', productId: null, productName: null, description: '', quantity: 1, uomId: null, unitPrice: null, discountPercent: 0 },
  ]);
}

function removeLine(key: number) {
  emit('update:modelValue', props.modelValue.filter((l) => l.key !== key));
}

function onProduct(key: number, productId: string | null) {
  update(key, { productId, uomId: null });
  if (productId) emit('product-selected', productId, key);
}
</script>

<template>
  <div>
    <div class="lines-scroll">
      <table class="lines-table">
        <thead>
          <tr>
            <th class="seq">#</th>
            <th>Produk / Deskripsi *</th>
            <th class="uom">Satuan</th>
            <th class="num">Kuantitas *</th>
            <th class="num">Harga Satuan *</th>
            <th class="disc">Diskon %</th>
            <th class="num">Jumlah</th>
            <th v-if="!linked" class="act"><span class="sr-only">Aksi</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(line, idx) in modelValue" :key="line.key" :class="{ deduction: line.lineKind === 'DOWN_PAYMENT_DEDUCTION' }">
            <td class="seq">{{ idx + 1 }}</td>
            <td>
              <template v-if="linked || line.lineKind !== 'PRODUCT'">
                <div class="fixed-name">{{ line.productName }}</div>
                <v-text-field
                  v-if="line.lineKind !== 'DOWN_PAYMENT_DEDUCTION'"
                  :model-value="line.description"
                  placeholder="Keterangan tambahan"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Keterangan"
                  @update:model-value="(v: string) => update(line.key, { description: v })"
                />
              </template>
              <template v-else>
                <v-autocomplete
                  :model-value="line.productId"
                  :items="productOptions"
                  placeholder="Pilih produk (opsional)"
                  density="compact"
                  variant="outlined"
                  hide-details="auto"
                  clearable
                  :error-messages="errors?.[line.key]"
                  aria-label="Produk"
                  @update:search="(v: string) => emit('search-products', v)"
                  @update:model-value="(v: string | null) => onProduct(line.key, v)"
                />
                <v-text-field
                  :model-value="line.description"
                  :placeholder="line.productId ? 'Keterangan tambahan' : 'Deskripsi wajib untuk baris tanpa produk'"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Deskripsi"
                  @update:model-value="(v: string) => update(line.key, { description: v })"
                />
              </template>
            </td>
            <td class="uom">
              <v-select
                v-if="!linked && line.lineKind === 'PRODUCT' && line.productId"
                :model-value="line.uomId"
                :items="uomOptionsFor(line.productId)"
                density="compact"
                variant="outlined"
                hide-details
                aria-label="Satuan"
                @update:model-value="(v: string) => update(line.key, { uomId: v })"
              />
              <span v-else class="muted">—</span>
            </td>
            <template v-if="line.lineKind === 'DOWN_PAYMENT_DEDUCTION'">
              <td class="num">1</td>
              <td class="num">{{ formatIdr(line.unitPrice) }}</td>
              <td class="disc">—</td>
            </template>
            <template v-else>
              <td class="num">
                <v-text-field :model-value="line.quantity ?? ''" type="number" min="0" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Kuantitas" @update:model-value="(v: string) => update(line.key, { quantity: num(v) })" />
              </td>
              <td class="num">
                <v-text-field :model-value="line.unitPrice ?? ''" type="number" min="0" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Harga satuan" @update:model-value="(v: string) => update(line.key, { unitPrice: num(v) })" />
              </td>
              <td class="disc">
                <v-text-field :model-value="line.discountPercent ?? ''" type="number" min="0" max="100" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Diskon persen" @update:model-value="(v: string) => update(line.key, { discountPercent: num(v) })" />
              </td>
            </template>
            <td class="num amount">{{ formatIdr(lineTotal(line)) }}</td>
            <td v-if="!linked" class="act">
              <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" :disabled="modelValue.length <= 1" aria-label="Hapus baris" @click="removeLine(line.key)" />
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td :colspan="6" class="total-label">Perkiraan total</td>
            <td class="num amount">{{ formatIdr(total) }}</td>
            <td v-if="!linked" />
          </tr>
        </tfoot>
      </table>
    </div>
    <v-btn v-if="!linked" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="addLine">Tambah baris</v-btn>
    <p class="hint">Total final dihitung ulang oleh server (pembulatan 2 desimal per baris). Tidak ada perhitungan pajak.</p>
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
  min-width: 860px;
  border-collapse: collapse;
  font-size: 13px;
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

.seq {
  width: 40px;
  text-align: left;
  color: var(--erp-text-muted);
  padding-top: 16px !important;
}

.uom {
  width: 150px;
}

.num {
  width: 150px;
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.disc {
  width: 110px;
}

.act {
  width: 52px;
}

.amount {
  padding-top: 16px !important;
  font-weight: 600;
}

.fixed-name {
  font-weight: 500;
  padding-top: 8px;
}

.deduction td {
  color: var(--erp-status-error);
}

.muted {
  color: var(--erp-text-muted);
  display: inline-block;
  padding-top: 8px;
}

.right :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.total-label {
  text-align: left;
  color: var(--erp-text-secondary);
  font-weight: 600;
}

.hint {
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
