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
    <div class="d-flex align-center justify-space-between mb-2">
      <h3 class="text-subtitle-2 font-weight-bold deep-sage--text">
        Item Barang / Jasa Pembelian
      </h3>
      <v-btn
        v-if="!readonly"
        size="small"
        color="primary"
        variant="tonal"
        prepend-icon="mdi-plus"
        class="text-none"
        @click="addLine"
      >
        Tambah Baris
      </v-btn>
    </div>

    <!-- Lines Table -->
    <v-table density="compact" class="border rounded-lg lines-table">
      <thead>
        <tr class="bg-soft-sage">
          <th style="width: 40px" class="text-center">#</th>
          <th style="min-width: 220px">Produk / Barang *</th>
          <th style="min-width: 140px">Deskripsi</th>
          <th style="width: 100px" class="text-right">Kuantitas *</th>
          <th style="width: 130px">Satuan (UoM) *</th>
          <th style="width: 140px" class="text-right">Harga Satuan *</th>
          <th style="width: 90px" class="text-right">Diskon %</th>
          <th style="width: 130px" class="text-right">Subtotal</th>
          <th v-if="!readonly" style="width: 50px" class="text-center">Aksi</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(line, idx) in modelValue" :key="idx">
          <!-- Sequence -->
          <td class="text-center text-medium-emphasis text-caption">
            {{ idx + 1 }}
          </td>

          <!-- Product Selector -->
          <td>
            <div v-if="readonly" class="font-weight-medium">
              {{ line.productSkuSnapshot ? `[${line.productSkuSnapshot}] ` : '' }}{{ line.productNameSnapshot || '—' }}
            </div>
            <v-autocomplete
              v-else
              :model-value="line.productId"
              :items="productOptions"
              item-title="displayName"
              item-value="id"
              placeholder="Pilih produk..."
              density="compact"
              variant="plain"
              hide-details
              class="line-input"
              @update:model-value="(val) => onProductSelected(idx, val)"
            />
          </td>

          <!-- Description -->
          <td>
            <div v-if="readonly" class="text-caption text-medium-emphasis">
              {{ line.description || '—' }}
            </div>
            <v-text-field
              v-else
              :model-value="line.description"
              placeholder="Keterangan..."
              density="compact"
              variant="plain"
              hide-details
              class="line-input"
              @update:model-value="(val) => updateField(idx, 'description', val)"
            />
          </td>

          <!-- Quantity -->
          <td class="text-right">
            <div v-if="readonly">
              {{ Number(line.quantity).toLocaleString('id-ID') }}
            </div>
            <v-text-field
              v-else
              :model-value="line.quantity"
              type="number"
              min="0.0001"
              step="1"
              density="compact"
              variant="plain"
              hide-details
              class="line-input text-right-input"
              @update:model-value="(val) => updateField(idx, 'quantity', parseFloat(val) || 0)"
            />
          </td>

          <!-- UoM -->
          <td>
            <div v-if="readonly" class="text-caption">
              {{ line.uomNameSnapshot || '—' }}
            </div>
            <v-select
              v-else
              :model-value="line.uomId"
              :items="uomOptions"
              item-title="displayName"
              item-value="id"
              density="compact"
              variant="plain"
              hide-details
              class="line-input"
              @update:model-value="(val) => updateField(idx, 'uomId', val)"
            />
          </td>

          <!-- Unit Price -->
          <td class="text-right">
            <div v-if="readonly">
              {{ formatCurrency(line.unitPrice) }}
            </div>
            <v-text-field
              v-else
              :model-value="line.unitPrice"
              type="number"
              min="0"
              density="compact"
              variant="plain"
              hide-details
              class="line-input text-right-input"
              @update:model-value="(val) => updateField(idx, 'unitPrice', parseFloat(val) || 0)"
            />
          </td>

          <!-- Discount % -->
          <td class="text-right">
            <div v-if="readonly">
              {{ line.discountPercent ? `${line.discountPercent}%` : '—' }}
            </div>
            <v-text-field
              v-else
              :model-value="line.discountPercent"
              type="number"
              min="0"
              max="100"
              density="compact"
              variant="plain"
              hide-details
              class="line-input text-right-input"
              @update:model-value="(val) => updateField(idx, 'discountPercent', parseFloat(val) || 0)"
            />
          </td>

          <!-- Subtotal -->
          <td class="text-right font-weight-bold deep-sage--text">
            {{ formatCurrency(calculateLineSubtotal(line)) }}
          </td>

          <!-- Delete Action -->
          <td v-if="!readonly" class="text-center">
            <v-btn
              icon="mdi-delete-outline"
              size="x-small"
              color="error"
              variant="text"
              :disabled="modelValue.length <= 1"
              @click="removeLine(idx)"
            />
          </td>
        </tr>

        <tr v-if="modelValue.length === 0">
          <td colspan="9" class="text-center py-6 text-medium-emphasis">
            Belum ada item barang dalam pesanan pembelian.
            <div class="mt-2" v-if="!readonly">
              <v-btn size="small" color="primary" variant="tonal" @click="addLine">
                Tambah Baris Pertama
              </v-btn>
            </div>
          </td>
        </tr>
      </tbody>
    </v-table>
  </div>
</template>

<style scoped>
.deep-sage--text {
  color: #344c40;
}

.bg-soft-sage {
  background-color: #eaf3eb !important;
}

.lines-table {
  background-color: #ffffff;
}

.line-input :deep(.v-field__input) {
  padding-top: 4px;
  padding-bottom: 4px;
  min-height: 32px;
  font-size: 0.875rem;
}

.text-right-input :deep(input) {
  text-align: right;
}
</style>
