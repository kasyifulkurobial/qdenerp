<script setup lang="ts">
import AnalyticDistributionField from '@/features/accounting/components/AnalyticDistributionField.vue';
import type { AnalyticAccountDto } from '@nusa-erp/core-manifest';
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { computeTaxedLine, type TaxCodeDto, type PriceListDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import LineTaxCell from '@/components/erp/LineTaxCell.vue';
import { useProductSearch } from '@/features/products/useProductSearch';
import { retailApi } from '@/features/retail/retail.service';
import { productsApiService } from '@/features/products/products.service';

export interface EditableOrderLine {
  id?: string;
  lineType?: 'PRODUCT' | 'SECTION' | 'NOTE';
  isOptional?: boolean;
  productId: string | null;
  productNameSnapshot?: string;
  productSkuSnapshot?: string | null;
  description: string;
  quantity: number;
  uomId: string;
  uomNameSnapshot?: string | null;
  unitPrice: number;
  discountPercent: number;
  costPrice?: number | string;
  margin?: number | string;
  marginPercent?: number | string;
  /** PPN (Phase 17.2): code while editing; name and stored amount for read-only lines */
  taxCodeId?: string | null;
  taxName?: string | null;
  taxAmount?: string | number;
  /** Analytic distribution { accountId: percent } (Phase 18.8) */
  analyticDistribution?: Record<string, number> | null;
}

const props = withDefaults(
  defineProps<{
    modelValue: EditableOrderLine[];
    readonly?: boolean;
    /** Sale tax codes (empty for a non-PKP company: no tax column) */
    taxCodes?: TaxCodeDto[];
    /** Analytic accounts for the Analytic column (hidden when empty and no line is tagged) */
    analyticAccounts?: AnalyticAccountDto[];
    priceListId?: string | null;
  }>(),
  {
    readonly: false,
    taxCodes: () => [],
    analyticAccounts: () => [],
    priceListId: null,
  },
);

const showAnalytic = computed(() => props.analyticAccounts.length > 0 || props.modelValue.some((l) => l.analyticDistribution));
const showTax = computed(() => props.taxCodes.length > 0 || props.modelValue.some((l) => l.taxCodeId));
const codeById = computed(() => new Map(props.taxCodes.map((c) => [c.id, c])));

/** Same calculation as the server (core-manifest tax-calc). */
function amountsOf(line: EditableOrderLine) {
  if (line.lineType === 'SECTION' || line.lineType === 'NOTE') {
    return { subtotal: '0.00', taxAmount: '0.00', totalAmount: '0.00' };
  }
  const code = line.taxCodeId ? codeById.value.get(line.taxCodeId) : undefined;
  return computeTaxedLine({
    quantity: Number(line.quantity) || 0,
    unitPrice: Number(line.unitPrice) || 0,
    discountPercent: Number(line.discountPercent) || 0,
    tax: code ?? null,
  });
}

/** Compute cost and gross profit margin (Odoo 19 sale_margin parity) */
function marginOf(line: EditableOrderLine) {
  if (line.lineType === 'SECTION' || line.lineType === 'NOTE') {
    return { costPrice: 0, margin: 0, marginPercent: 0, isNegative: false };
  }
  const qty = Number(line.quantity) || 0;
  const unitPrice = Number(line.unitPrice) || 0;
  const discountPercent = Number(line.discountPercent) || 0;
  const subtotal = qty * unitPrice * (1 - discountPercent / 100);

  let cost = 0;
  if (line.costPrice !== undefined && line.costPrice !== null && line.costPrice !== '') {
    cost = Number(line.costPrice) || 0;
  } else if (line.productId) {
    const prod = productsStore.products.find((p) => p.id === line.productId);
    if (prod) {
      cost = Number(prod.averageCost) > 0 ? Number(prod.averageCost) : (Number(prod.purchasePrice) || 0);
    }
  }

  const margin = subtotal - (cost * qty);
  const marginPercent = subtotal > 0 ? (margin / subtotal) * 100 : 0;
  const isNegative = margin < 0 && subtotal > 0;

  return { costPrice: cost, margin, marginPercent, isNegative };
}

function setAnalytic(index: number, analyticDistribution: Record<string, number> | null) {
  const updated = [...props.modelValue];
  updated[index] = { ...updated[index]!, analyticDistribution };
  emit('update:modelValue', updated);
}

function setTax(index: number, taxCodeId: string | null) {
  const updated = [...props.modelValue];
  updated[index] = { ...updated[index]!, taxCodeId };
  emit('update:modelValue', updated);
}

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditableOrderLine[]): void;
}>();

const router = useRouter();
const workspaceStore = useWorkspaceStore();
const productsStore = useProductsStore();
const productSearch = useProductSearch({ canBeSold: true });

function openProductMaster(productId: string | null, productName?: string) {
  if (!productId) return;
  workspaceStore.openTab(
    {
      moduleId: 'products',
      viewId: 'products-detail',
      recordId: productId,
      title: productName || 'Product',
      icon: 'mdi-package-variant-closed',
      path: `/products/${productId}`,
      closable: true,
    },
    { root: false },
  );
  router.push(`/products/${productId}`);
}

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
  const options = productSearch.merged(productsStore.products).map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.internalReference || '',
    salePrice: p.salePrice ? Number(p.salePrice) : 0,
    uomId: p.baseUomId,
    uomName: p.baseUomName || '',
    displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
    taxCodeId: p.saleTaxCodeId as string | null,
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
  if (line.lineType === 'SECTION' || line.lineType === 'NOTE') return 0;
  const qty = Number(line.quantity) || 0;
  const price = Number(line.unitPrice) || 0;
  return qty * price;
}

function calculateLineDiscount(line: EditableOrderLine): number {
  if (line.lineType === 'SECTION' || line.lineType === 'NOTE') return 0;
  const gross = calculateLineGross(line);
  const discPercent = Math.min(100, Math.max(0, Number(line.discountPercent) || 0));
  return (gross * discPercent) / 100;
}

function calculateLineNet(line: EditableOrderLine): number {
  return calculateLineGross(line) - calculateLineDiscount(line);
}

function handleAddProduct() {
  const defaultUom = productsStore.uoms[0]?.id || '';
  const newLine: EditableOrderLine = {
    lineType: 'PRODUCT',
    isOptional: false,
    productId: null,
    productNameSnapshot: '',
    productSkuSnapshot: '',
    description: '',
    quantity: 1,
    uomId: defaultUom,
    unitPrice: 0,
    discountPercent: 0,
  };
  emit('update:modelValue', [...props.modelValue, newLine]);
}

function handleAddSection() {
  const newLine: EditableOrderLine = {
    lineType: 'SECTION',
    isOptional: false,
    productId: null,
    productNameSnapshot: 'Section Header',
    description: 'Section Header',
    quantity: 0,
    uomId: '',
    unitPrice: 0,
    discountPercent: 0,
  };
  emit('update:modelValue', [...props.modelValue, newLine]);
}

function handleAddNote() {
  const newLine: EditableOrderLine = {
    lineType: 'NOTE',
    isOptional: false,
    productId: null,
    productNameSnapshot: '',
    description: 'Note:',
    quantity: 0,
    uomId: '',
    unitPrice: 0,
    discountPercent: 0,
  };
  emit('update:modelValue', [...props.modelValue, newLine]);
}

function handleRemoveLine(index: number) {
  const updated = [...props.modelValue];
  updated.splice(index, 1);
  emit('update:modelValue', updated);
}

// -------------------------------------------------------------
// PRICELIST AUTO-CALCULATION (Odoo Parity)
// -------------------------------------------------------------
const activePriceList = ref<PriceListDto | null>(null);

async function loadPriceList(id: string | null | undefined) {
  if (!id) {
    activePriceList.value = null;
    return;
  }
  try {
    const pl = await retailApi.getPriceList(id);
    activePriceList.value = pl;
  } catch (err) {
    console.error('Failed to load pricelist:', err);
    activePriceList.value = null;
  }
}

watch(
  () => props.priceListId,
  async (newId) => {
    await loadPriceList(newId);
    recomputePricelistForLines();
  },
  { immediate: true },
);

function getPricelistRule(productId: string | null, quantity: number) {
  if (!activePriceList.value || !activePriceList.value.items || !productId) return null;
  const product = productsStore.products.find((p) => p.id === productId);
  const templateId = (product as any)?.templateId;

  const matches = activePriceList.value.items.filter((i) => {
    const targetMatch = i.productId === productId || (templateId && i.templateId === templateId);
    if (!targetMatch) return false;
    const minQty = Math.max(0.0001, Number(i.minQuantity) || 1);
    return quantity >= minQty;
  });

  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const aProd = a.productId ? 1 : 0;
    const bProd = b.productId ? 1 : 0;
    if (aProd !== bProd) return bProd - aProd;
    return (Number(b.minQuantity) || 1) - (Number(a.minQuantity) || 1);
  });
  return matches[0];
}

/** Base unit and sale price of products that are not in the loaded catalog (read when their unit changes) */
const fetchedBaseUom = ref<Record<string, string>>({});
const fetchedSalePrice = ref<Record<string, number>>({});

/** How many units of the product one unit of the line is (a dozen of a product priced per piece = 12) */
function unitRatio(line: { productId: string | null; uomId: string }): number {
  // A product of an opened order may not be in the loaded catalog: its own unit is then read from the product itself
  const baseUomId = (line.productId && fetchedBaseUom.value[line.productId]) || productOptions.value.find((p) => p.id === line.productId)?.uomId;
  const base = productsStore.uoms.find((u) => u.id === baseUomId);
  const chosen = productsStore.uoms.find((u) => u.id === line.uomId);
  const ratio = base && chosen ? Number(chosen.conversionFactor) / Number(base.conversionFactor) : 1;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

function resolveLinePrice(productId: string | null, quantity: number, defaultSalePrice: number): number {
  const rule = getPricelistRule(productId, quantity);
  if (!rule) return defaultSalePrice;
  if (rule.fixedPrice !== null && rule.fixedPrice !== undefined) {
    return Number(rule.fixedPrice);
  }
  if (rule.discountPercent !== null && rule.discountPercent !== undefined) {
    return defaultSalePrice * (1 - Number(rule.discountPercent) / 100);
  }
  return defaultSalePrice;
}

/** The catalog price of a line, per unit of the line */
function catalogPrice(line: { productId: string | null; uomId: string }, quantity: number, salePrice: number): number {
  return Math.round(resolveLinePrice(line.productId, quantity, salePrice) * unitRatio(line) * 100) / 100;
}

function recomputePricelistForLines() {
  if (!props.modelValue || props.modelValue.length === 0) return;
  const updated = [...props.modelValue];
  let changed = false;
  for (let i = 0; i < updated.length; i++) {
    const line = updated[i];
    if (!line || line.lineType === 'SECTION' || line.lineType === 'NOTE' || !line.productId) continue;
    const prod = productOptions.value.find((p) => p.id === line.productId);
    const basePrice = prod?.salePrice ?? line.unitPrice;
    const newPrice = catalogPrice(line, line.quantity, basePrice);
    if (newPrice !== line.unitPrice) {
      updated[i] = { ...line, unitPrice: newPrice };
      changed = true;
    }
  }
  if (changed) {
    emit('update:modelValue', updated);
  }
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
    line.uomId = selected.uomId;
    line.unitPrice = catalogPrice(line, line.quantity, selected.salePrice);
    // The product's default sale tax, when the company may use it
    if (selected.taxCodeId && codeById.value.get(selected.taxCodeId)?.isActive) line.taxCodeId = selected.taxCodeId;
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
  if (line.productId) {
    const prod = productOptions.value.find((p) => p.id === line.productId);
    const basePrice = prod?.salePrice ?? line.unitPrice;
    line.unitPrice = catalogPrice(line, num, basePrice);
  }
  emit('update:modelValue', updated);
}

/** A new unit reprices the line: the price of the product is per its own unit (a dozen costs twelve pieces) */
async function handleUomChange(lineIndex: number) {
  const updated = [...props.modelValue];
  const line = updated[lineIndex];
  if (!line) return;
  const inCatalog = !!line.productId && productSearch.merged(productsStore.products).some((p) => p.id === line.productId);
  if (line.productId && !inCatalog && !fetchedBaseUom.value[line.productId]) {
    try {
      const detail = await productsApiService.getProductById(line.productId);
      fetchedBaseUom.value = { ...fetchedBaseUom.value, [line.productId]: detail.baseUomId };
      fetchedSalePrice.value = { ...fetchedSalePrice.value, [line.productId]: Number(detail.salePrice) || 0 };
    } catch {
      return; // without the product's own unit the price is left as it is
    }
  }
  const selected = uomOptions.value.find((u) => u.id === line.uomId);
  if (selected) line.uomNameSnapshot = selected.name;
  if (line.productId && line.lineType !== 'SECTION' && line.lineType !== 'NOTE') {
    const prod = productOptions.value.find((p) => p.id === line.productId);
    line.unitPrice = catalogPrice(line, line.quantity, (line.productId && fetchedSalePrice.value[line.productId]) || prod?.salePrice || line.unitPrice);
  }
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
            <th class="col-seq">No.</th>
            <th>Product and description</th>
            <th class="col-qty">Quantity</th>
            <th class="col-uom">Unit</th>
            <th class="col-price">Unit price</th>
            <th class="col-disc">Discount %</th>
            <th class="col-cost">Cost</th>
            <th class="col-margin">Margin</th>
            <th v-if="showTax" class="col-tax">Tax</th>
            <th v-if="showAnalytic" class="col-tax">Analytic</th>
            <th class="col-total">Amount</th>
            <th v-if="!readonly" class="col-action"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="modelValue.length === 0">
            <td :colspan="(readonly ? 9 : 10) + (showTax ? 1 : 0) + (showAnalytic ? 1 : 0)" class="empty-cell">
              <span class="wp-muted">No order lines yet.</span>
            </td>
          </tr>

          <template v-for="(line, idx) in modelValue" :key="idx">
            <!-- SECTION ROW -->
            <tr v-if="line.lineType === 'SECTION'" class="section-row">
              <td class="col-seq seq">{{ idx + 1 }}</td>
              <td :colspan="(readonly ? 7 : 8) + (showTax ? 1 : 0) + (showAnalytic ? 1 : 0)" class="section-content">
                <div v-if="readonly" class="section-title-readonly">
                  <v-icon size="small" color="primary" class="mr-1">mdi-format-title</v-icon>
                  {{ line.productNameSnapshot || line.description || 'Section' }}
                </div>
                <div v-else class="d-flex align-center gap-2">
                  <v-icon size="small" color="primary">mdi-format-title</v-icon>
                  <v-text-field
                    v-model="line.description"
                    placeholder="Section title (e.g. Hardware, Services)..."
                    variant="plain"
                    density="compact"
                    hide-details
                    class="section-input font-weight-bold"
                    @update:model-value="() => { line.productNameSnapshot = line.description; handleFieldChange(); }"
                  />
                </div>
              </td>
              <td class="col-total">
                <span class="wp-muted">—</span>
              </td>
              <td v-if="!readonly" class="col-action">
                <v-tooltip text="Delete section" location="top">
                  <template #activator="{ props: tip }">
                    <v-btn v-bind="tip" icon="mdi-delete-outline" variant="text" color="error" size="small" aria-label="Delete section" @click="handleRemoveLine(idx)" />
                  </template>
                </v-tooltip>
              </td>
            </tr>

            <!-- NOTE ROW -->
            <tr v-else-if="line.lineType === 'NOTE'" class="note-row">
              <td class="col-seq seq">{{ idx + 1 }}</td>
              <td :colspan="(readonly ? 7 : 8) + (showTax ? 1 : 0) + (showAnalytic ? 1 : 0)" class="note-content">
                <div v-if="readonly" class="note-text-readonly wp-muted font-italic">
                  <v-icon size="small" color="grey" class="mr-1">mdi-note-text-outline</v-icon>
                  {{ line.description }}
                </div>
                <div v-else class="d-flex align-start gap-2">
                  <v-icon size="small" color="grey" class="mt-1">mdi-note-text-outline</v-icon>
                  <v-textarea
                    v-model="line.description"
                    placeholder="Add a note or special instructions..."
                    variant="plain"
                    density="compact"
                    rows="1"
                    auto-grow
                    hide-details
                    class="note-input font-italic"
                    @update:model-value="() => { line.productNameSnapshot = line.description; handleFieldChange(); }"
                  />
                </div>
              </td>
              <td class="col-total">
                <span class="wp-muted">—</span>
              </td>
              <td v-if="!readonly" class="col-action">
                <v-tooltip text="Delete note" location="top">
                  <template #activator="{ props: tip }">
                    <v-btn v-bind="tip" icon="mdi-delete-outline" variant="text" color="error" size="small" aria-label="Delete note" @click="handleRemoveLine(idx)" />
                  </template>
                </v-tooltip>
              </td>
            </tr>

            <!-- REGULAR PRODUCT ROW -->
            <tr v-else :class="{ 'optional-row': line.isOptional }">
              <td class="col-seq seq">{{ idx + 1 }}</td>

              <td>
                <template v-if="readonly">
                  <div class="d-flex align-center gap-2">
                    <span class="wp-strong">{{ line.productNameSnapshot || line.description || 'Custom item' }}</span>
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
                          @click="openProductMaster(line.productId, line.productNameSnapshot)"
                        />
                      </template>
                    </v-tooltip>
                    <v-chip v-if="line.isOptional" size="x-small" color="amber-darken-3" variant="tonal">Optional</v-chip>
                  </div>
                  <span v-if="line.productSkuSnapshot" class="wp-muted">, {{ line.productSkuSnapshot }}</span>
                  <div v-if="line.description && line.description !== line.productNameSnapshot" class="wp-muted">{{ line.description }}</div>
                </template>
                <template v-else>
                  <div class="line-product-cell d-flex align-start gap-1">
                    <div class="line-product-inputs flex-grow-1 d-flex flex-column gap-1">
                      <v-autocomplete
                        v-model="line.productId"
                        :items="productOptions"
                        item-title="displayName"
                        item-value="id"
                        placeholder="Select a product"
                        variant="outlined"
                        density="compact"
                        hide-details
                        clearable
                        aria-label="Product"
                        class="w-100"
                        @update:search="productSearch.search"
                        @update:model-value="handleProductChange(idx, $event)"
                      />
                      <v-text-field
                        v-model="line.description"
                        placeholder="Description or specification"
                        variant="outlined"
                        density="compact"
                        hide-details
                        aria-label="Description"
                        class="w-100"
                        @update:model-value="handleFieldChange"
                      />
                    </div>
                    <div class="line-product-actions d-flex align-center flex-shrink-0 pt-1">
                      <!-- Master Product Jump Arrow (Odoo Parity) -->
                      <v-tooltip v-if="line.productId" text="Open master product" location="top">
                        <template #activator="{ props: tip }">
                          <v-btn
                            v-bind="tip"
                            icon="mdi-arrow-top-right"
                            variant="text"
                            size="small"
                            color="primary"
                            class="product-link-btn"
                            aria-label="Open master product"
                            @click="openProductMaster(line.productId, line.productNameSnapshot)"
                          />
                        </template>
                      </v-tooltip>
                      <v-tooltip :text="line.isOptional ? 'Optional item (excluded from order totals)' : 'Mark as optional item'" location="top">
                        <template #activator="{ props: tip }">
                          <v-btn
                            v-bind="tip"
                            :icon="line.isOptional ? 'mdi-star' : 'mdi-star-outline'"
                            :color="line.isOptional ? 'amber-darken-3' : 'grey'"
                            variant="text"
                            size="small"
                            aria-label="Toggle optional"
                            @click="line.isOptional = !line.isOptional; handleFieldChange();"
                          />
                        </template>
                      </v-tooltip>
                      <v-chip v-if="line.isOptional" size="x-small" color="amber-darken-3" variant="tonal" class="ml-1">Optional</v-chip>
                    </div>
                  </div>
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
                  aria-label="Quantity"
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
                  aria-label="Unit"
                  @update:model-value="handleUomChange(idx)"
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
                  aria-label="Unit price"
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
                  aria-label="Discount percent"
                  @keydown="onPositiveNumberKeydown"
                  @update:model-value="handleDiscountChange(idx, $event)"
                />
              </td>

              <td class="col-cost">
                <span v-if="readonly" class="wp-num">{{ formatIDR(marginOf(line).costPrice) }}</span>
                <v-text-field
                  v-else
                  v-model.number="line.costPrice"
                  type="number"
                  min="0"
                  placeholder="Auto"
                  variant="outlined"
                  density="compact"
                  hide-details
                  class="num-input"
                  aria-label="Cost price"
                  @keydown="onPositiveNumberKeydown"
                  @update:model-value="handleFieldChange"
                />
              </td>

              <td class="col-margin">
                <div class="d-flex align-center gap-1">
                  <v-chip
                    v-if="marginOf(line).isNegative"
                    size="x-small"
                    color="error"
                    variant="flat"
                    prepend-icon="mdi-alert-circle"
                    title="Selling below cost"
                  >
                    {{ formatIDR(marginOf(line).margin) }} ({{ marginOf(line).marginPercent.toFixed(0) }}%)
                  </v-chip>
                  <span
                    v-else
                    class="wp-num"
                    :class="marginOf(line).margin > 0 ? 'text-success' : 'wp-muted'"
                  >
                    {{ formatIDR(marginOf(line).margin) }}
                    <span v-if="marginOf(line).margin > 0" class="text-caption wp-muted">
                      ({{ marginOf(line).marginPercent.toFixed(0) }}%)
                    </span>
                  </span>
                </div>
              </td>

              <td v-if="showTax" class="col-tax">
                <LineTaxCell
                  :model-value="line.taxCodeId"
                  :codes="taxCodes"
                  :readonly="readonly"
                  :tax-name="line.taxName"
                  :tax-amount="readonly ? line.taxAmount : amountsOf(line).taxAmount"
                  @update:model-value="setTax(idx, $event)"
                />
              </td>

              <td v-if="showAnalytic" class="col-tax">
                <AnalyticDistributionField
                  :model-value="line.analyticDistribution"
                  :accounts="analyticAccounts"
                  :disabled="readonly"
                  @update:model-value="(v: Record<string, number> | null) => setAnalytic(idx, v)"
                />
              </td>

              <td class="col-total">
                <div class="wp-num wp-strong">{{ formatIDR(readonly ? calculateLineNet(line) : Number(amountsOf(line).totalAmount)) }}</div>
                <div v-if="Number(line.discountPercent) > 0" class="wp-num wp-muted">before discount {{ formatIDR(calculateLineGross(line)) }}</div>
              </td>

              <td v-if="!readonly" class="col-action">
                <v-tooltip text="Delete line" location="top">
                  <template #activator="{ props: tip }">
                    <v-btn v-bind="tip" icon="mdi-delete-outline" variant="text" color="error" size="small" aria-label="Delete line" @click="handleRemoveLine(idx)" />
                  </template>
                </v-tooltip>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div v-if="!readonly" class="d-flex align-center gap-2 mt-3">
      <v-btn variant="text" color="primary" prepend-icon="mdi-plus" class="text-none" @click="handleAddProduct">
        Add a product
      </v-btn>
      <v-btn variant="text" color="primary" prepend-icon="mdi-format-title" class="text-none" @click="handleAddSection">
        Add a section
      </v-btn>
      <v-btn variant="text" color="primary" prepend-icon="mdi-note-text-outline" class="text-none" @click="handleAddNote">
        Add a note
      </v-btn>
    </div>
  </div>
</template>

<style scoped>
.lines-table.editable {
  min-width: 1340px;
}

.lines-table.editable th,
.lines-table.editable td {
  padding-left: 6px;
  padding-right: 6px;
}

.lines-table.editable td {
  vertical-align: top;
}

.col-product {
  min-width: 280px;
}

.line-product-inputs {
  min-width: 210px;
}

.section-row {
  background-color: var(--erp-surface-hover, rgba(0, 0, 0, 0.03));
  border-top: 2px solid var(--erp-divider);
  border-bottom: 1px solid var(--erp-divider);
}

.section-content {
  padding-top: 8px !important;
  padding-bottom: 8px !important;
}

.section-title-readonly {
  font-weight: 700;
  font-size: 14px;
  color: var(--erp-text-primary);
  display: flex;
  align-items: center;
}

.section-input :deep(input) {
  font-size: 14px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.note-row {
  background-color: transparent;
  border-bottom: 1px dashed var(--erp-divider);
}

.note-content {
  padding-top: 6px !important;
  padding-bottom: 6px !important;
}

.note-text-readonly {
  font-size: 13px;
  color: var(--erp-text-secondary);
  display: flex;
  align-items: center;
}

.note-input :deep(textarea) {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.optional-row {
  opacity: 0.92;
  background-color: rgba(245, 158, 11, 0.04);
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
  width: 84px;
}

.col-uom {
  width: 132px;
}

.col-price {
  width: 128px;
}

.col-disc {
  width: 82px;
}

.col-cost {
  width: 124px;
}

.col-margin {
  width: 136px;
}

.col-total {
  width: 124px;
}

.col-action {
  width: 44px;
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

.product-link-btn {
  flex-shrink: 0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>

