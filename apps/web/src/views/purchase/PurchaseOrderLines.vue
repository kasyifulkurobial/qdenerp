<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useProductsStore } from '@/stores/products';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';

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
  discountPercent: number;
  leadTimeDays?: number;
}

const props = withDefaults(
  defineProps<{
    modelValue: EditablePurchaseOrderLine[];
    vendorId?: string | null;
    readonly?: boolean;
  }>(),
  {
    vendorId: null,
    readonly: false,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: EditablePurchaseOrderLine[]): void;
}>();

const productsStore = useProductsStore();

onMounted(async () => {
  if (productsStore.products.length === 0) {
    await productsStore.fetchProducts({ canBePurchased: true, isActive: true, limit: 100 });
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }
});

const productOptions = computed(() => {
  return productsStore.products
    .filter((p) => p.canBePurchased)
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.internalReference || '',
      costPrice: p.purchasePrice ? Number(p.purchasePrice) : 0,
      uomId: p.purchaseUomId || p.baseUomId,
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

function calculateLineSubtotal(line: EditablePurchaseOrderLine): number {
  const qty = Number(line.quantity) || 0;
  const price = Number(line.unitPrice) || 0;
  const disc = Number(line.discountPercent) || 0;
  const gross = qty * price;
  const discountAmount = (gross * disc) / 100;
  return Math.max(0, gross - discountAmount);
}

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val);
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

    // Check vendor price list if vendor is selected
    if (props.vendorId) {
      try {
        const vendorPrice = await purchaseApiService.getSuggestedVendorPrice(
          props.vendorId,
          selected.id,
          line.quantity || 1,
        );
        if (vendorPrice) {
          line.unitPrice = Number(vendorPrice.unitPrice);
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
            <th>Produk dan keterangan{{ readonly ? '' : ' *' }}</th>
            <th class="col-qty">Kuantitas{{ readonly ? '' : ' *' }}</th>
            <th class="col-uom">Satuan{{ readonly ? '' : ' *' }}</th>
            <th class="col-price">Harga satuan{{ readonly ? '' : ' *' }}</th>
            <th class="col-disc">Diskon %</th>
            <th class="col-total">Jumlah</th>
            <th v-if="!readonly" class="col-action"><span class="sr-only">Aksi</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="modelValue.length === 0">
            <td :colspan="readonly ? 7 : 8" class="empty-cell">
              <span class="wp-muted">Belum ada baris barang.</span>
            </td>
          </tr>

          <tr v-for="(line, idx) in modelValue" :key="idx">
            <td class="col-seq seq">{{ idx + 1 }}</td>

            <td>
              <template v-if="readonly">
                <span class="wp-strong">{{ line.productNameSnapshot || line.description || '—' }}</span>
                <span v-if="line.productSkuSnapshot" class="wp-muted">, {{ line.productSkuSnapshot }}</span>
                <div v-if="line.description && line.description !== line.productNameSnapshot" class="wp-muted">{{ line.description }}</div>
              </template>
              <template v-else>
                <v-autocomplete
                  :model-value="line.productId"
                  :items="productOptions"
                  item-title="displayName"
                  item-value="id"
                  placeholder="Pilih produk"
                  density="compact"
                  variant="outlined"
                  hide-details
                  aria-label="Produk"
                  @update:model-value="(val) => onProductSelected(idx, val)"
                />
                <v-text-field
                  :model-value="line.description"
                  placeholder="Keterangan"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="mt-1"
                  aria-label="Keterangan"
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
                aria-label="Kuantitas"
                @update:model-value="(val) => updateField(idx, 'quantity', parseFloat(val) || 0)"
              />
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
                aria-label="Satuan"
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
                aria-label="Harga satuan"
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
                aria-label="Diskon persen"
                @update:model-value="(val) => updateField(idx, 'discountPercent', parseFloat(val) || 0)"
              />
            </td>

            <td class="col-total">
              <span class="wp-num wp-strong">{{ formatCurrency(calculateLineSubtotal(line)) }}</span>
            </td>

            <td v-if="!readonly" class="col-action">
              <v-tooltip text="Hapus baris" location="top">
                <template #activator="{ props: tip }">
                  <span v-bind="tip">
                    <v-btn
                      icon="mdi-delete-outline"
                      size="small"
                      color="error"
                      variant="text"
                      aria-label="Hapus baris"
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

    <v-btn v-if="!readonly" variant="text" color="primary" prepend-icon="mdi-plus" class="text-none mt-2" @click="addLine">Tambah baris</v-btn>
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
