<script setup lang="ts">
import { computed } from 'vue';
import {
  computeTaxedLine,
  sumLineAmounts,
  type InvoiceLineKind,
  type LineAmounts,
  type TaxCodeDto,
  type WithholdingTaxCodeDto,
} from '@nusa-erp/core-manifest';
import type { AnalyticAccountDto } from '@nusa-erp/core-manifest';
import AnalyticDistributionField from '@/features/accounting/components/AnalyticDistributionField.vue';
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
  /** PPN code (Phase 17.2); null = no tax */
  taxCodeId: string | null;
  /** PPh Withholding code (Phase 18.4a); null = no withholding */
  withholdingTaxCodeId: string | null;
  /** Analytic distribution { accountId: percent } (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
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
  /** Tax codes the document may use (empty for a non-PKP company: no tax column) */
  taxCodes?: TaxCodeDto[];
  /** Withholding tax codes (PPh 23/4(2)/21/22) available for all companies */
  withholdingTaxCodes?: WithholdingTaxCodeDto[];
  /** Analytic accounts for the Analytic column (hidden when empty) */
  analyticAccounts?: AnalyticAccountDto[];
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

const codeById = computed(() => new Map((props.taxCodes ?? []).map((c) => [c.id, c])));
const whtById = computed(() => new Map((props.withholdingTaxCodes ?? []).map((c) => [c.id, c])));
const showTax = computed(() => (props.taxCodes?.length ?? 0) > 0 || props.modelValue.some((l) => l.taxCodeId));
const showWithholding = computed(
  () => (props.withholdingTaxCodes?.length ?? 0) > 0 || props.modelValue.some((l) => l.withholdingTaxCodeId),
);
const showAnalytic = computed(() => (props.analyticAccounts?.length ?? 0) > 0 || props.modelValue.some((l) => l.analyticDistribution));
const totalLabelColspan = computed(() => 6 + (showTax.value ? 1 : 0) + (showWithholding.value ? 1 : 0) + (showAnalytic.value ? 1 : 0));

/** Same calculation as the server (core-manifest tax-calc); the server result is what gets stored. */
function amountsOf(l: EditableInvoiceLine): LineAmounts {
  const code = l.taxCodeId ? codeById.value.get(l.taxCodeId) : undefined;
  const wht = l.withholdingTaxCodeId ? whtById.value.get(l.withholdingTaxCodeId) : undefined;
  return computeTaxedLine({
    quantity: l.quantity ?? 0,
    unitPrice: l.unitPrice ?? 0,
    discountPercent: l.discountPercent ?? 0,
    tax: code ?? null,
    withholdingTax: wht ?? null,
  });
}
const totals = computed(() => sumLineAmounts(props.modelValue.map(amountsOf)));

/** Codes offered on a line: active ones, plus the line's own code if it was archived since. */
function taxItemsFor(l: EditableInvoiceLine) {
  return (props.taxCodes ?? [])
    .filter((c) => c.isActive || c.id === l.taxCodeId)
    .map((c) => ({ value: c.id, title: c.name }));
}

function whtItemsFor(l: EditableInvoiceLine) {
  return (props.withholdingTaxCodes ?? [])
    .filter((c) => c.isActive || c.id === l.withholdingTaxCodeId)
    .map((c) => ({ value: c.id, title: `${c.code} (${Number(c.rate)}%)` }));
}

function addLine() {
  emit('update:modelValue', [
    ...props.modelValue,
    {
      key: nextKey++,
      lineKind: 'PRODUCT',
      productId: null,
      productName: null,
      description: '',
      quantity: 1,
      uomId: null,
      unitPrice: null,
      discountPercent: 0,
      taxCodeId: null,
      withholdingTaxCodeId: null,
      analyticDistribution: null,
    },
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
            <th>Product / description *</th>
            <th class="uom">Unit</th>
            <th class="num">Quantity *</th>
            <th class="num">Unit price *</th>
            <th class="disc">Discount %</th>
            <th v-if="showTax" class="tax">Tax (PPN)</th>
            <th v-if="showWithholding" class="tax">Withholding (PPh)</th>
            <th v-if="showAnalytic" class="tax">Analytic</th>
            <th class="num">Amount</th>
            <th v-if="!linked" class="act"><span class="sr-only">Actions</span></th>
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
                  placeholder="Additional description"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Description"
                  @update:model-value="(v: string) => update(line.key, { description: v })"
                />
              </template>
              <template v-else>
                <v-autocomplete
                  :model-value="line.productId"
                  :items="productOptions"
                  placeholder="Select a product (optional)"
                  density="compact"
                  variant="outlined"
                  hide-details="auto"
                  clearable
                  :error-messages="errors?.[line.key]"
                  aria-label="Product"
                  @update:search="(v: string) => emit('search-products', v)"
                  @update:model-value="(v: string | null) => onProduct(line.key, v)"
                />
                <v-text-field
                  :model-value="line.description"
                  :placeholder="line.productId ? 'Additional description' : 'Description required for a line without a product'"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Description"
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
                aria-label="Unit"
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
                <v-text-field :model-value="line.quantity ?? ''" type="number" min="0" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Quantity" @update:model-value="(v: string) => update(line.key, { quantity: num(v) })" />
              </td>
              <td class="num">
                <v-text-field :model-value="line.unitPrice ?? ''" type="number" min="0" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Unit price" @update:model-value="(v: string) => update(line.key, { unitPrice: num(v) })" />
              </td>
              <td class="disc">
                <v-text-field :model-value="line.discountPercent ?? ''" type="number" min="0" max="100" step="any" density="compact" variant="outlined" hide-details class="right" aria-label="Discount percent" @update:model-value="(v: string) => update(line.key, { discountPercent: num(v) })" />
              </td>
            </template>
            <td v-if="showTax" class="tax">
              <v-select
                v-if="line.lineKind === 'PRODUCT'"
                :model-value="line.taxCodeId"
                :items="taxItemsFor(line)"
                placeholder="No VAT"
                clearable
                density="compact"
                variant="outlined"
                hide-details
                aria-label="Tax code"
                @update:model-value="(v: string | null) => update(line.key, { taxCodeId: v ?? null })"
              />
              <span v-else class="muted">—</span>
              <div v-if="line.taxCodeId && Number(amountsOf(line).taxAmount)" class="tax-amount">PPN {{ formatIdr(amountsOf(line).taxAmount) }}</div>
            </td>
            <td v-if="showWithholding" class="tax">
              <v-select
                v-if="line.lineKind === 'PRODUCT'"
                :model-value="line.withholdingTaxCodeId"
                :items="whtItemsFor(line)"
                placeholder="No PPh"
                clearable
                density="compact"
                variant="outlined"
                hide-details
                aria-label="Withholding tax code"
                @update:model-value="(v: string | null) => update(line.key, { withholdingTaxCodeId: v ?? null })"
              />
              <span v-else class="muted">—</span>
              <div v-if="line.withholdingTaxCodeId && Number(amountsOf(line).withholdingTaxAmount)" class="tax-amount">
                − PPh {{ formatIdr(amountsOf(line).withholdingTaxAmount) }}
              </div>
            </td>
            <td v-if="showAnalytic" class="tax">
              <AnalyticDistributionField
                v-if="line.lineKind === 'PRODUCT'"
                :model-value="line.analyticDistribution"
                :accounts="analyticAccounts ?? []"
                @update:model-value="(v: Record<string, number> | null) => update(line.key, { analyticDistribution: v })"
              />
              <span v-else class="muted">—</span>
            </td>
            <td class="num amount">{{ formatIdr(amountsOf(line).totalAmount) }}</td>
            <td v-if="!linked" class="act">
              <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" :disabled="modelValue.length <= 1" aria-label="Delete line" @click="removeLine(line.key)" />
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr v-if="Number(totals.taxTotal) || Number(totals.withholdingTaxTotal)">
            <td :colspan="totalLabelColspan" class="total-label">Untaxed amount</td>
            <td class="num">{{ formatIdr(totals.untaxedTotal) }}</td>
            <td v-if="!linked" />
          </tr>
          <tr v-if="Number(totals.taxTotal)">
            <td :colspan="totalLabelColspan" class="total-label">VAT (PPN)</td>
            <td class="num">{{ formatIdr(totals.taxTotal) }}</td>
            <td v-if="!linked" />
          </tr>
          <tr v-if="Number(totals.withholdingTaxTotal)">
            <td :colspan="totalLabelColspan" class="total-label">Withholding Tax (PPh)</td>
            <td class="num">− {{ formatIdr(totals.withholdingTaxTotal) }}</td>
            <td v-if="!linked" />
          </tr>
          <tr>
            <td :colspan="totalLabelColspan" class="total-label">Estimated total</td>
            <td class="num amount">{{ formatIdr(totals.totalAmount) }}</td>
            <td v-if="!linked" />
          </tr>
        </tfoot>
      </table>
    </div>
    <v-btn v-if="!linked" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="addLine">Add line</v-btn>
    <p class="hint">
      The server recalculates the final total: line amounts to 2 decimals; PPN and PPh per line are rounded to whole rupiah.
      <template v-if="!showTax">VAT (PPN) is only available for PKP companies.</template>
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

.tax {
  width: 210px;
}

.tax-amount {
  margin-top: 4px;
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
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
