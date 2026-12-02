<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useProductsStore } from '@/stores/products';
import {
  computeTaxedLine,
  type AnalyticAccountDto,
  type TaxCodeDto,
  type WithholdingTaxCodeDto,
} from '@nusa-erp/core-manifest';
import LineTaxCell from '@/components/erp/LineTaxCell.vue';
import AnalyticDistributionField from '@/features/accounting/components/AnalyticDistributionField.vue';
import { useProductSearch } from '@/features/products/useProductSearch';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';

export interface EditablePurchaseOrderLine {
  id?: string;
  productId: string | null;
  productNameSnapshot?: string;
  productSkuSnapshot?: string | null;
  description: string;
  quantity: number;
  uomId: string;
  uomNameSnapshot?: string;
  unitPrice: number;
  /** The price the vendor price list gave this line: while the price still equals it, a new quantity, unit or vendor asks again */
  suggestedUnitPrice?: number;
  discountPercent: number;
  leadTimeDays?: number;
  receivedQuantity?: number;
  billedQuantity?: number;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  /** PPN (Phase 17.2): code while editing; name and stored amount for read-only lines */
  taxCodeId?: string | null;
  taxName?: string | null;
  taxAmount?: string | number;
  /** PPh withholding (Phase 18.4a): editable on form, displayed in detail */
  withholdingTaxCodeId?: string | null;
  withholdingTaxName?: string | null;
  withholdingTaxAmount?: string | number;
  /** Analytic distribution { accountId: percent } (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
}

const props = withDefaults(
  defineProps<{
    modelValue: EditablePurchaseOrderLine[];
    vendorId?: string | null;
    currencyCode?: string;
    /** Purchase tax codes (empty for a non-PKP company: no tax column) */
    taxCodes?: TaxCodeDto[];
    /** Purchase withholding tax codes (PPh 21/22/23/4(2)) */
    withholdingCodes?: WithholdingTaxCodeDto[];
    /** Analytic accounts for the Analytic column (hidden when empty and no line is tagged) */
    analyticAccounts?: AnalyticAccountDto[];
    readonly?: boolean;
  }>(),
  {
    vendorId: null,
    currencyCode: 'IDR',
    taxCodes: () => [],
    withholdingCodes: () => [],
    analyticAccounts: () => [],
    readonly: false,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditablePurchaseOrderLine[]): void;
}>();

const productsStore = useProductsStore();
const productSearch = useProductSearch({ canBePurchased: true });
const { openProduct } = useMasterDataNavigation();

onMounted(async () => {
  if (productsStore.products.length === 0) {
    await productsStore.fetchProducts({ canBePurchased: true, isActive: true, limit: 100 });
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }
});

const productOptions = computed(() => {
  const options = productSearch.merged(productsStore.products)
    .filter((p) => p.canBePurchased)
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.internalReference || '',
      costPrice: p.purchasePrice ? Number(p.purchasePrice) : 0,
      uomId: p.purchaseUomId || p.baseUomId,
      uomName: p.baseUomName || '',
      displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
      taxCodeId: p.purchaseTaxCodeId as string | null,
    }));
  // A product of an opened order that is not among the loaded ones keeps its name (the select would show its id)
  for (const line of props.modelValue) {
    if (!line.productId || !line.productNameSnapshot || options.some((o) => o.id === line.productId)) continue;
    const sku = line.productSkuSnapshot || '';
    options.push({
      id: line.productId,
      name: line.productNameSnapshot,
      sku,
      costPrice: Number(line.unitPrice) || 0,
      uomId: line.uomId,
      uomName: line.uomNameSnapshot || '',
      displayName: sku ? `[${sku}] ${line.productNameSnapshot}` : line.productNameSnapshot,
      taxCodeId: line.taxCodeId ?? null,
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

const showAnalytic = computed(() => props.analyticAccounts.length > 0 || props.modelValue.some((l) => l.analyticDistribution));
const showTax = computed(() => props.taxCodes.length > 0 || props.modelValue.some((l) => l.taxCodeId));
const showWithholding = computed(
  () =>
    (!props.readonly && props.withholdingCodes.length > 0) ||
    props.modelValue.some((l) => Boolean(l.withholdingTaxCodeId) || Number(l.withholdingTaxAmount ?? 0) > 0),
);
const showFulfillment = computed(() => props.readonly && props.modelValue.some((l) => l.receivedQuantity !== undefined || l.billedQuantity !== undefined));
const codeById = computed(() => new Map(props.taxCodes.map((c) => [c.id, c])));
const whtById = computed(() => new Map(props.withholdingCodes.map((c) => [c.id, c])));

function whtOptionsFor(line: EditablePurchaseOrderLine) {
  return props.withholdingCodes
    .filter((c) => c.isActive || c.id === line.withholdingTaxCodeId)
    .map((c) => ({ value: c.id, title: `${c.name} (${Number(c.rate)}%)` }));
}

/** Same calculation as the server (core-manifest tax-calc). */
function amountsOf(line: EditablePurchaseOrderLine) {
  const code = line.taxCodeId ? codeById.value.get(line.taxCodeId) : undefined;
  const wht = line.withholdingTaxCodeId ? whtById.value.get(line.withholdingTaxCodeId) : undefined;
  return computeTaxedLine({
    quantity: Number(line.quantity) || 0,
    unitPrice: Number(line.unitPrice) || 0,
    discountPercent: Number(line.discountPercent) || 0,
    tax: code ?? null,
    withholdingTax: wht ?? null,
  });
}

function calculateLineSubtotal(line: EditablePurchaseOrderLine): number {
  const qty = Number(line.quantity) || 0;
  const price = Number(line.unitPrice) || 0;
  const disc = Number(line.discountPercent) || 0;
  const gross = qty * price;
  const discountAmount = (gross * disc) / 100;
  return Math.max(0, gross - discountAmount);
}

function formatCurrency(val: number): string {
  const curr = (props.currencyCode || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: curr,
      maximumFractionDigits: curr === 'IDR' ? 0 : 2,
    }).format(val);
  } catch {
    return `${curr} ${val.toLocaleString('id-ID')}`;
  }
}

async function onProductSelected(index: number, productId: string | null) {
  const lines = [...props.modelValue];
  const current = lines[index];
  if (!current) return;
  const line: EditablePurchaseOrderLine = { ...current };

  if (!productId) {
    line.productId = null;
    line.productNameSnapshot = '';
    line.productSkuSnapshot = null;
    lines[index] = line;
    emit('update:modelValue', lines);
    return;
  }

  const selected = productOptions.value.find((p) => p.id === productId);
  if (selected) {
    line.productId = selected.id;
    line.productNameSnapshot = selected.name;
    line.productSkuSnapshot = selected.sku || null;
    line.uomId = selected.uomId || line.uomId;
    line.uomNameSnapshot = selected.uomName || line.uomNameSnapshot;
    line.unitPrice = selected.costPrice || 0;
    line.suggestedUnitPrice = undefined;
    // The product's default purchase tax, when the company may use it
    if (selected.taxCodeId && codeById.value.get(selected.taxCodeId)?.isActive) line.taxCodeId = selected.taxCodeId;

    // Check vendor price list if vendor is selected
    if (props.vendorId) {
      try {
        const vendorPrice = await purchaseApiService.getSuggestedVendorPrice(
          props.vendorId,
          selected.id,
          line.quantity || 1,
          line.uomId || undefined,
          props.currencyCode,
        );
        if (vendorPrice) {
          line.unitPrice = Number(vendorPrice.unitPrice);
          line.suggestedUnitPrice = line.unitPrice;
          line.leadTimeDays = vendorPrice.leadTimeDays;
        }
      } catch {
        // Fallback to product cost price
      }
    }
  }

  lines[index] = line;
  emit('update:modelValue', lines);
}

/** True while the price of a line is the one the price list or the product gave it, not one somebody typed */
function priceIsAutomatic(line: EditablePurchaseOrderLine): boolean {
  if (line.suggestedUnitPrice !== undefined) return Number(line.unitPrice) === line.suggestedUnitPrice;
  const product = productOptions.value.find((p) => p.id === line.productId);
  return Boolean(product) && Number(line.unitPrice) === Number(product!.costPrice || 0);
}

/** A new quantity, unit, vendor, or currency can match another price tier (Odoo _compute_price_unit) */
async function refreshVendorPrice(index: number) {
  const line = props.modelValue[index];
  if (!line || !props.vendorId || !line.productId || !priceIsAutomatic(line)) return;
  const product = productOptions.value.find((p) => p.id === line.productId);
  try {
    const found = await purchaseApiService.getSuggestedVendorPrice(
      props.vendorId,
      line.productId,
      line.quantity || 1,
      line.uomId || undefined,
      props.currencyCode,
    );
    const current = props.modelValue[index];
    // The line may have been edited or removed while the answer was on its way
    if (!current || current.productId !== line.productId || current.quantity !== line.quantity || current.uomId !== line.uomId) return;
    const lines = [...props.modelValue];
    if (found) lines[index] = { ...current, unitPrice: Number(found.unitPrice), suggestedUnitPrice: Number(found.unitPrice), leadTimeDays: found.leadTimeDays };
    else if (current.suggestedUnitPrice !== undefined) lines[index] = { ...current, unitPrice: Number(product?.costPrice || 0), suggestedUnitPrice: undefined };
    else return;
    emit('update:modelValue', lines);
  } catch {
    // keep the price as it is
  }
}

// Re-query vendor pricelists when vendor or currency changes (Odoo purchase_order_line.py:396)
watch(
  () => [props.vendorId, props.currencyCode],
  ([newVendor], [oldVendor]) => {
    if (props.readonly || !newVendor || newVendor === oldVendor) return;
    for (let i = 0; i < props.modelValue.length; i++) {
      void refreshVendorPrice(i);
    }
  },
);

function updateField(index: number, field: keyof EditablePurchaseOrderLine, value: any) {
  const lines = [...props.modelValue];
  const current = lines[index];
  if (!current) return;
  const line: EditablePurchaseOrderLine = { ...current, [field]: value };

  if (field === 'uomId') {
    const selectedUom = uomOptions.value.find((u) => u.id === value);
    if (selectedUom) {
      line.uomNameSnapshot = selectedUom.name;
    }
  }

  lines[index] = line;
  emit('update:modelValue', lines);
  if (field === 'quantity' || field === 'uomId') void refreshVendorPrice(index);
}

function addLine() {
  const defaultUom = productsStore.uoms.find((u) => u.isBaseUnit) || productsStore.uoms[0];
  const newLine: EditablePurchaseOrderLine = {
    productId: null,
    description: '',
    quantity: 1,
    uomId: defaultUom ? defaultUom.id : '',
    uomNameSnapshot: defaultUom ? defaultUom.name : '',
    unitPrice: 0,
    discountPercent: 0,
    leadTimeDays: 1,
    taxCodeId: null,
    withholdingTaxCodeId: null,
  };
  emit('update:modelValue', [...props.modelValue, newLine]);
}

function removeLine(index: number) {
  const lines = [...props.modelValue];
  lines.splice(index, 1);
  emit('update:modelValue', lines);
}
</script>

<template>
  <div class="purchase-order-lines">
    <div class="wp-table-scroll">
      <table class="wp-table lines-table" :class="{ editable: !readonly }">
        <thead>
          <tr>
            <th class="col-seq">#</th>
            <th class="col-product">Product and description{{ readonly ? '' : ' *' }}</th>
            <th class="col-qty">Quantity{{ readonly ? '' : ' *' }}</th>
            <th v-if="showFulfillment" class="col-qty">Received</th>
            <th v-if="showFulfillment" class="col-qty">Billed</th>
            <th class="col-uom">Unit{{ readonly ? '' : ' *' }}</th>
            <th class="col-price">Unit price{{ readonly ? '' : ' *' }}</th>
            <th class="col-disc">Discount %</th>
            <th v-if="showTax" class="col-tax">Tax (PPN)</th>
            <th v-if="showWithholding" class="col-tax">Withholding (PPh)</th>
            <th v-if="showAnalytic" class="col-tax">Analytic</th>
            <th class="col-total">Amount</th>
            <th v-if="!readonly" class="col-action"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="modelValue.length === 0">
            <td :colspan="(readonly ? 7 : 8) + (showTax ? 1 : 0) + (showWithholding ? 1 : 0) + (showAnalytic ? 1 : 0) + (showFulfillment ? 2 : 0)" class="empty-cell">
              <span class="wp-muted">No lines yet.</span>
            </td>
          </tr>

          <tr v-for="(line, idx) in modelValue" :key="idx">
            <td class="col-seq seq">{{ idx + 1 }}</td>

            <td class="col-product">
              <template v-if="readonly">
                <div class="d-flex align-center gap-2">
                  <button
                    v-if="line.productId"
                    type="button"
                    class="link-btn wp-strong"
                    @click="openProduct(line.productId, line.productNameSnapshot)"
                  >
                    {{ line.productNameSnapshot || line.description || '—' }}
                  </button>
                  <span v-else class="wp-strong">{{ line.productNameSnapshot || line.description || '—' }}</span>
                  <v-tooltip v-if="line.productId" text="Open master product" location="top">
                    <template #activator="{ props: tip }">
                      <v-btn
                        v-bind="tip"
                        icon="mdi-arrow-top-right"
                        variant="text"
                        size="x-small"
                        color="primary"
                        class="product-link-btn"
                        aria-label="Open master product"
                        @click="openProduct(line.productId, line.productNameSnapshot)"
                      />
                    </template>
                  </v-tooltip>
                </div>
                <span v-if="line.productSkuSnapshot" class="wp-muted">, {{ line.productSkuSnapshot }}</span>
                <div v-if="line.description && line.description !== line.productNameSnapshot" class="wp-muted">{{ line.description }}</div>
              </template>
              <template v-else>
                <v-autocomplete
                  :model-value="line.productId"
                  :items="productOptions"
                  item-title="displayName"
                  item-value="id"
                  placeholder="Select a product"
                  density="compact"
                  variant="outlined"
                  hide-details
                  aria-label="Product"
                  @update:search="productSearch.search"
                  @update:model-value="(val) => onProductSelected(idx, val)"
                />
                <v-text-field
                  :model-value="line.description"
                  placeholder="Description"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Description"
                  @update:model-value="(val) => updateField(idx, 'description', val)"
                />
              </template>
            </td>

            <td class="col-qty">
              <span v-if="readonly" class="wp-num">{{ Number(line.quantity).toLocaleString('id-ID') }}</span>
              <v-text-field
                v-else
                :model-value="line.quantity"
                type="number"
                min="0.0001"
                step="1"
                density="compact"
                variant="outlined"
                hide-details
                class="num-input"
                aria-label="Quantity"
                @update:model-value="(val) => updateField(idx, 'quantity', parseFloat(val) || 0)"
              />
            </td>

            <td v-if="showFulfillment" class="col-qty">
              <span class="wp-num">{{ Number(line.receivedQuantity ?? 0).toLocaleString('id-ID') }}</span>
            </td>

            <td v-if="showFulfillment" class="col-qty">
              <span class="wp-num">{{ Number(line.billedQuantity ?? 0).toLocaleString('id-ID') }}</span>
            </td>

            <td class="col-uom">
              <span v-if="readonly">{{ line.uomNameSnapshot || '—' }}</span>
              <v-select
                v-else
                :model-value="line.uomId"
                :items="uomOptions"
                item-title="displayName"
                item-value="id"
                density="compact"
                variant="outlined"
                hide-details
                aria-label="Unit"
                @update:model-value="(val) => updateField(idx, 'uomId', val)"
              />
            </td>

            <td class="col-price">
              <span v-if="readonly" class="wp-num">{{ formatCurrency(line.unitPrice) }}</span>
              <v-text-field
                v-else
                :model-value="line.unitPrice"
                type="number"
                min="0"
                density="compact"
                variant="outlined"
                hide-details
                class="num-input"
                aria-label="Unit price"
                @update:model-value="(val) => updateField(idx, 'unitPrice', parseFloat(val) || 0)"
              />
            </td>

            <td class="col-disc">
              <span v-if="readonly" class="wp-num">{{ line.discountPercent ? `${line.discountPercent}%` : '—' }}</span>
              <v-text-field
                v-else
                :model-value="line.discountPercent"
                type="number"
                min="0"
                max="100"
                density="compact"
                variant="outlined"
                hide-details
                class="num-input"
                aria-label="Discount percent"
                @update:model-value="(val) => updateField(idx, 'discountPercent', parseFloat(val) || 0)"
              />
            </td>

            <td v-if="showTax" class="col-tax">
              <LineTaxCell
                :model-value="line.taxCodeId"
                :codes="taxCodes"
                :readonly="readonly"
                :tax-name="line.taxName"
                :tax-amount="readonly ? line.taxAmount : amountsOf(line).taxAmount"
                @update:model-value="(v: string | null) => updateField(idx, 'taxCodeId', v)"
              />
            </td>

            <td v-if="showWithholding" class="col-tax">
              <div class="wht-cell">
                <template v-if="readonly">
                  <span v-if="line.withholdingTaxCodeId || Number(line.withholdingTaxAmount ?? 0) > 0">
                    {{ line.withholdingTaxName || 'PPh' }}
                  </span>
                  <span v-else class="wp-muted">—</span>
                  <div v-if="Number(line.withholdingTaxAmount ?? 0) > 0" class="wht-amount">
                    − {{ formatCurrency(Number(line.withholdingTaxAmount)) }}
                  </div>
                </template>
                <template v-else>
                  <v-select
                    :model-value="line.withholdingTaxCodeId ?? null"
                    :items="whtOptionsFor(line)"
                    placeholder="No PPh"
                    clearable
                    density="compact"
                    variant="outlined"
                    hide-details
                    aria-label="Withholding tax code"
                    @update:model-value="(v: string | null) => updateField(idx, 'withholdingTaxCodeId', v ?? null)"
                  />
                  <div v-if="line.withholdingTaxCodeId && Number(amountsOf(line).withholdingTaxAmount)" class="wht-amount">
                    − {{ formatCurrency(Number(amountsOf(line).withholdingTaxAmount)) }}
                  </div>
                </template>
              </div>
            </td>

            <td v-if="showAnalytic" class="col-tax">
              <AnalyticDistributionField
                :model-value="line.analyticDistribution"
                :accounts="analyticAccounts"
                :disabled="readonly"
                @update:model-value="(v: Record<string, number> | null) => updateField(idx, 'analyticDistribution', v)"
              />
            </td>

            <td class="col-total">
              <span class="wp-num wp-strong">{{ formatCurrency(readonly ? calculateLineSubtotal(line) : Number(amountsOf(line).totalAmount)) }}</span>
            </td>

            <td v-if="!readonly" class="col-action">
              <v-tooltip text="Remove line" location="top">
                <template #activator="{ props: tip }">
                  <span v-bind="tip">
                    <v-btn
                      icon="mdi-delete-outline"
                      size="small"
                      color="error"
                      variant="text"
                      aria-label="Remove line"
                      :disabled="modelValue.length <= 1"
                      @click="removeLine(idx)"
                    />
                  </span>
                </template>
              </v-tooltip>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <v-btn v-if="!readonly" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="addLine">Add line</v-btn>
  </div>
</template>

<style scoped>
.lines-table.editable {
  min-width: 1260px;
}

.lines-table.editable th,
.lines-table.editable td {
  padding-left: 6px;
  padding-right: 6px;
}

.lines-table.editable td {
  vertical-align: top;
}

.col-seq {
  width: 36px;
}

.col-product {
  min-width: 260px;
}

.seq {
  color: var(--erp-text-muted);
}

.editable .seq,
.editable .col-total {
  padding-top: 16px;
}

.col-qty {
  width: 100px;
}

.col-uom {
  width: 135px;
}

.col-price {
  width: 140px;
}

.col-disc {
  width: 90px;
}

.col-tax {
  min-width: 170px;
}

.col-total {
  width: 150px;
}

.col-action {
  width: 48px;
}

.editable .col-action {
  padding-top: 8px;
}

.wht-cell {
  min-width: 165px;
}

.wht-amount {
  margin-top: 4px;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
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

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>
