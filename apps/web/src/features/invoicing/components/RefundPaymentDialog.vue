<script setup lang="ts">
import { ref, watch } from 'vue';
import type { FinancialJournalDto, PaymentDetailDto, PaymentMethod } from '@nusa-erp/core-manifest';
import { invoicingApi } from '../api/invoicing.service';
import { METHOD_LABELS, formatIdr, newKey } from '../invoicing.meta';

/**
 * Give back the open credit of a payment (an advance or an overpayment): an outgoing payment to the customer, or an incoming one
 * from the vendor. The refund is a payment of its own and takes the amount off the credit.
 */
const props = defineProps<{ modelValue: boolean; payment: PaymentDetailDto }>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'refunded', payment: PaymentDetailDto): void;
}>();

const journals = ref<FinancialJournalDto[]>([]);
const journalId = ref<string | null>(null);
const method = ref<PaymentMethod>('BANK_TRANSFER');
const paymentDate = ref(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()));
const amount = ref<number | null>(null);
const reference = ref('');
const saving = ref(false);
const error = ref<string | null>(null);
let idempotencyKey = newKey();

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    idempotencyKey = newKey();
    error.value = null;
    amount.value = Number(props.payment.unallocatedAmount);
    reference.value = '';
    try {
      journals.value = (await invoicingApi.getJournals()).filter((j) => j.isActive && (j.type === 'CASH' || j.type === 'BANK'));
      journalId.value = journals.value.find((j) => j.id === props.payment.journalId)?.id ?? journals.value.find((j) => j.type === 'BANK')?.id ?? journals.value[0]?.id ?? null;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'The payment journals could not be loaded';
    }
  },
  { immediate: true },
);

watch(journalId, (id) => {
  const j = journals.value.find((x) => x.id === id);
  if (j) method.value = j.type === 'CASH' ? 'CASH' : 'BANK_TRANSFER';
});

async function submit() {
  error.value = null;
  if (!journalId.value) return void (error.value = 'Select a cash or bank journal');
  if (!amount.value || amount.value <= 0) return void (error.value = 'The amount must be greater than 0');
  if (amount.value > Number(props.payment.unallocatedAmount)) return void (error.value = `The amount exceeds the open credit of ${formatIdr(props.payment.unallocatedAmount)}`);
  saving.value = true;
  try {
    const refund = await invoicingApi.refundPayment(props.payment.id, {
      idempotencyKey,
      journalId: journalId.value,
      method: method.value,
      paymentDate: new Date(paymentDate.value).toISOString(),
      reference: reference.value.trim() || null,
      amount: Math.round(amount.value * 100) / 100,
    });
    emit('refunded', refund);
    emit('update:modelValue', false);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The refund could not be registered';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="480" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="dialog-card" rounded="lg">
      <v-card-title class="dialog-title">{{ payment.direction === 'INBOUND' ? 'Refund to the customer' : 'Refund from the vendor' }}</v-card-title>
      <v-card-text>
        <p class="dialog-hint">
          {{ payment.paymentNumber }} holds an open credit of {{ formatIdr(payment.unallocatedAmount) }}.
          {{ payment.direction === 'INBOUND' ? 'The money goes back to the customer' : 'The vendor pays the advance back' }}; the refund is a payment of its own.
        </p>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-select v-model="journalId" :items="journals.map((j) => ({ value: j.id, title: `${j.code} — ${j.name}` }))" label="Cash or bank journal *" density="comfortable" variant="outlined" />
        <v-select v-model="method" :items="Object.entries(METHOD_LABELS).map(([value, title]) => ({ value, title }))" label="Method" density="comfortable" variant="outlined" />
        <div class="row">
          <v-text-field v-model.number="amount" type="number" min="0.01" step="any" label="Amount *" prefix="Rp" density="comfortable" variant="outlined" />
          <v-text-field v-model="paymentDate" type="date" label="Date" density="comfortable" variant="outlined" />
        </div>
        <v-text-field v-model="reference" label="Reference (transfer or receipt number)" density="comfortable" variant="outlined" maxlength="255" hide-details />
      </v-card-text>
      <v-card-actions class="dialog-actions">
        <v-spacer />
        <v-btn variant="text" class="text-none" :disabled="saving" @click="emit('update:modelValue', false)">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" :loading="saving" @click="submit">Register refund</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  border: 1px solid var(--erp-border);
  padding: 8px;
}

.dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.dialog-hint {
  font-size: 13px;
  color: var(--erp-text-secondary);
  margin: 0 0 12px;
}

.row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.dialog-actions {
  border-top: 1px solid var(--erp-divider);
  padding: 8px 16px 12px;
}
</style>
