<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { StockOperationDetailDto } from '@nusa-erp/core-manifest';
import { inventoryApi } from '@/features/inventory/api/inventory.service';

const props = defineProps<{
  modelValue: boolean;
  operation: StockOperationDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'returned', newOp: StockOperationDetailDto): void;
}>();

interface ReturnLineState {
  lineId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  uomSymbol: string;
  doneQuantity: number;
  alreadyReturnedQuantity: number;
  maxReturnable: number;
  returnQuantity: number;
  lotNumber: string;
}

const lines = ref<ReturnLineState[]>([]);
const notes = ref('');
const loading = ref(false);
const error = ref<string | null>(null);

const isOpen = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

function initLines() {
  if (!props.operation) {
    lines.value = [];
    return;
  }

  lines.value = props.operation.lines
    .map((l) => {
      const doneQty = parseFloat(l.doneQuantity || '0');
      const returnedQty = parseFloat(l.returnedQuantity || '0');
      const max = Math.max(0, Number((doneQty - returnedQty).toFixed(4)));
      return {
        lineId: l.id,
        productId: l.productId,
        productName: l.productName,
        productSku: l.productSku,
        uomSymbol: l.uomSymbol,
        doneQuantity: doneQty,
        alreadyReturnedQuantity: returnedQty,
        maxReturnable: max,
        returnQuantity: max, // default to remaining returnable quantity (Odoo behavior)
        lotNumber: l.lotNumberSnapshot || '',
      };
    })
    .filter((l) => l.maxReturnable > 0);

  notes.value = `Return of ${props.operation.documentNumber}`;
  error.value = null;
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) initLines();
  },
  { immediate: true },
);

function returnAll() {
  lines.value.forEach((l) => {
    l.returnQuantity = l.maxReturnable;
  });
}

function clearAll() {
  lines.value.forEach((l) => {
    l.returnQuantity = 0;
  });
}

const totalReturnItems = computed(() => {
  return lines.value.reduce((sum, l) => sum + (l.returnQuantity > 0 ? 1 : 0), 0);
});

const canSubmit = computed(() => {
  return totalReturnItems.value > 0 && !loading.value;
});

const directionLabel = computed(() => {
  if (!props.operation) return '';
  if (props.operation.type === 'DELIVERY') {
    return 'Customer Delivery → Customer Return (Receipt back to warehouse)';
  }
  if (props.operation.type === 'RECEIPT') {
    return 'Vendor Receipt → Vendor Return (Delivery back to vendor)';
  }
  return 'Internal Transfer → Reversed Transfer';
});

async function submitReturn() {
  if (!props.operation) return;
  const activeLines = lines.value.filter((l) => l.returnQuantity > 0);
  if (activeLines.length === 0) {
    error.value = 'Enter a return quantity greater than zero for at least one line.';
    return;
  }

  // Validate quantities
  for (const l of activeLines) {
    if (l.returnQuantity > l.maxReturnable) {
      error.value = `Return quantity for "${l.productName}" (${l.returnQuantity}) exceeds max returnable (${l.maxReturnable}).`;
      return;
    }
  }

  loading.value = true;
  error.value = null;

  try {
    const res = await inventoryApi.createReturn(props.operation.id, {
      lines: activeLines.map((l) => ({
        lineId: l.lineId,
        quantity: l.returnQuantity,
        lotNumber: l.lotNumber.trim() || undefined,
      })),
      notes: notes.value.trim() || undefined,
    });

    isOpen.value = false;
    emit('returned', res);
  } catch (err: any) {
    error.value = err?.message || 'Could not create return operation.';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="840" persistent>
    <v-card class="return-modal">
      <v-card-item class="pb-2">
        <template #prepend>
          <v-avatar color="primary" variant="tonal" size="40" class="mr-3">
            <v-icon icon="mdi-keyboard-return" size="24" />
          </v-avatar>
        </template>
        <v-card-title class="text-h6 font-weight-bold">
          Return Transfer
        </v-card-title>
        <v-card-subtitle class="text-caption">
          Source Document: <strong>{{ operation?.documentNumber }}</strong>
          <span v-if="operation?.partnerName"> · {{ operation.partnerName }}</span>
        </v-card-subtitle>
      </v-card-item>

      <v-divider />

      <v-card-text class="pt-4 pb-2">
        <!-- Direction Info Badge -->
        <div class="direction-banner mb-4 pa-3 rounded-lg d-flex align-center">
          <v-icon icon="mdi-swap-horizontal-bold" class="mr-2 text-primary" size="20" />
          <div class="text-body-2 font-weight-medium text-primary">
            {{ directionLabel }}
          </div>
        </div>

        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
          {{ error }}
        </v-alert>

        <div class="d-flex align-center justify-space-between mb-2">
          <div class="text-subtitle-2 font-weight-bold">Products to Return</div>
          <div class="d-flex gap-2">
            <v-btn size="x-small" variant="text" color="primary" @click="returnAll">
              Return All
            </v-btn>
            <v-btn size="x-small" variant="text" color="secondary" @click="clearAll">
              Clear All
            </v-btn>
          </div>
        </div>

        <!-- Return Lines Table (strict left-aligned) -->
        <v-table density="comfortable" class="return-table mb-4">
          <thead>
            <tr>
              <th>Product</th>
              <th style="width: 130px;">Done</th>
              <th style="width: 130px;">Returnable</th>
              <th style="width: 170px;">Return Quantity</th>
              <th v-if="lines.some((l) => l.lotNumber)" style="width: 160px;">Lot / Serial</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="line in lines" :key="line.lineId">
              <td>
                <div class="font-weight-medium">{{ line.productName }}</div>
                <div v-if="line.productSku" class="text-caption text-medium-emphasis">
                  {{ line.productSku }}
                </div>
              </td>
              <td>
                <span class="font-weight-medium">{{ line.doneQuantity }}</span>
                <span class="text-caption text-medium-emphasis ml-1">{{ line.uomSymbol }}</span>
              </td>
              <td>
                <span class="font-weight-medium">{{ line.maxReturnable }}</span>
                <span class="text-caption text-medium-emphasis ml-1">{{ line.uomSymbol }}</span>
                <div v-if="line.alreadyReturnedQuantity > 0" class="text-caption text-medium-emphasis">
                  ({{ line.alreadyReturnedQuantity }} returned)
                </div>
              </td>
              <td>
                <v-text-field
                  v-model.number="line.returnQuantity"
                  type="number"
                  density="compact"
                  variant="outlined"
                  hide-details
                  :min="0"
                  :max="line.maxReturnable"
                  step="any"
                  :suffix="line.uomSymbol"
                  class="return-qty-field"
                />
              </td>
              <td v-if="lines.some((l) => l.lotNumber)">
                <v-text-field
                  v-if="line.lotNumber"
                  v-model="line.lotNumber"
                  density="compact"
                  variant="outlined"
                  hide-details
                  placeholder="Lot/Serial #"
                />
                <span v-else class="text-caption text-medium-emphasis">—</span>
              </td>
            </tr>
          </tbody>
        </v-table>

        <!-- Notes -->
        <v-textarea
          v-model="notes"
          label="Return Reason / Notes"
          variant="outlined"
          density="comfortable"
          rows="2"
          placeholder="e.g. Damaged goods, over-shipment, wrong specification…"
          class="mt-2"
        />
      </v-card-text>

      <v-divider />

      <v-card-actions class="pa-4">
        <v-spacer />
        <v-btn
          variant="text"
          class="text-none"
          :disabled="loading"
          @click="isOpen = false"
        >
          Cancel
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-keyboard-return"
          :loading="loading"
          :disabled="!canSubmit"
          @click="submitReturn"
        >
          Create Return ({{ totalReturnItems }} {{ totalReturnItems === 1 ? 'item' : 'items' }})
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.return-modal {
  border-radius: var(--erp-radius-lg, 12px);
}

.direction-banner {
  background-color: var(--erp-primary-surface, rgba(121, 168, 139, 0.1));
  border: 1px solid var(--erp-primary-border, rgba(121, 168, 139, 0.3));
}

.return-table {
  border: 1px solid var(--erp-border, #e0e0e0);
  border-radius: 8px;
  overflow: hidden;
}

.return-qty-field {
  max-width: 140px;
  margin-left: auto;
}
</style>

