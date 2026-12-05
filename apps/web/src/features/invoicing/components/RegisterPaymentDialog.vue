<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { FinancialAccountDto, FinancialJournalDto, InvoiceDetailDto, PaymentDetailDto, PaymentMethod } from '@nusa-erp/core-manifest';
import { invoicingApi } from '../api/invoicing.service';
import { METHOD_LABELS, formatIdr, isControlRole, newKey } from '../invoicing.meta';

/** Short transactional dialog; the resulting payment has its own detail page. */
const props = defineProps<{ modelValue: boolean; document: InvoiceDetailDto }>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'registered', payment: PaymentDetailDto): void;
}>();

const journals = ref<FinancialJournalDto[]>([]);
const journalId = ref<string | null>(null);
const method = ref<PaymentMethod>('BANK_TRANSFER');
const paymentDate = ref(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()));
const amount = ref<number | null>(null);
const reference = ref('');
const saving = ref(false);
const error = ref<string | null>(null);
// Payment difference handling (Odoo): keep the difference open, or mark the document as fully paid and write it off
const handling = ref<'OPEN' | 'WRITE_OFF'>('OPEN');
const writeoffAccountId = ref<string | null>(null);
const accounts = ref<FinancialAccountDto[]>([]);
// One key per dialog session: a double click or network retry cannot register twice
let idempotencyKey = newKey();

const due = computed(() => Number(props.document.amountDue));
// More than what is due is allowed: the rest stays open as a credit of the partner ("Keep open"), to apply to another document
const difference = computed(() => Math.round(((amount.value ?? 0) - due.value) * 100) / 100);
const outbound = computed(() => ['CUSTOMER_CREDIT_NOTE', 'VENDOR_BILL'].includes(props.document.documentType));

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    idempotencyKey = newKey();
    error.value = null;
    amount.value = due.value;
    reference.value = '';
    handling.value = 'OPEN';
    writeoffAccountId.value = null;
    try {
      accounts.value = (await invoicingApi.getAccounts()).filter((a) => a.isActive && !isControlRole(a.role));
      journals.value = (await invoicingApi.getJournals()).filter((j) => j.isActive && (j.type === 'CASH' || j.type === 'BANK'));
      journalId.value = journals.value.find((j) => j.type === 'BANK')?.id ?? journals.value[0]?.id ?? null;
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
  const writeOff = handling.value === 'WRITE_OFF' && difference.value !== 0;
  if (writeOff && !writeoffAccountId.value) return void (error.value = 'Choose the difference account');
  saving.value = true;
  try {
    const payment = await invoicingApi.registerPayment({
      idempotencyKey,
      journalId: journalId.value,
      method: method.value,
      paymentDate: new Date(paymentDate.value).toISOString(),
      reference: reference.value.trim() || null,
      // Marked as fully paid, the document is settled in full whatever came in; otherwise at most what is due
      allocations: [{ invoiceId: props.document.id, amount: writeOff ? due.value : Math.min(Math.round(amount.value * 100) / 100, due.value) }],
      ...(difference.value > 0 || writeOff ? { amount: Math.round(amount.value * 100) / 100 } : {}),
      ...(writeOff ? { differenceHandling: 'WRITE_OFF' as const, writeoffAccountId: writeoffAccountId.value! } : {}),
    });
    emit('registered', payment);
    emit('update:modelValue', false);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The payment could not be registered';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="480" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="dialog-card" rounded="lg">
      <v-card-title class="dialog-title">{{ outbound ? 'Register outgoing payment' : 'Register incoming payment' }}</v-card-title>
      <v-card-text>
        <p class="dialog-hint">
          {{ document.documentNumber }}, {{ formatIdr(document.amountDue) }} due. The payment is posted to the journal right away and recorded
          as <strong>not reconciled with the bank</strong>.
        </p>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-select v-model="journalId" :items="journals.map((j) => ({ value: j.id, title: `${j.code} — ${j.name}` }))" label="Cash or bank journal *" density="comfortable" variant="outlined" />
        <v-select v-model="method" :items="Object.entries(METHOD_LABELS).map(([value, title]) => ({ value, title }))" label="Method" density="comfortable" variant="outlined" />
        <div class="row">
          <v-text-field v-model.number="amount" type="number" min="0.01" step="any" label="Amount *" prefix="Rp" density="comfortable" variant="outlined" />
          <v-text-field v-model="paymentDate" type="date" label="Date" density="comfortable" variant="outlined" />
        </div>
        <v-text-field v-model="reference" label="Reference (transfer or receipt number)" density="comfortable" variant="outlined" maxlength="255" hide-details />
        <template v-if="difference !== 0">
          <v-radio-group v-model="handling" density="compact" hide-details class="mt-3" label="Payment difference">
            <v-radio value="OPEN" :label="difference > 0 ? `Keep open: ${formatIdr(difference)} stays as a credit of the ${outbound ? 'vendor' : 'customer'}` : `Keep open: ${formatIdr(-difference)} stays due on this document`" />
            <v-radio value="WRITE_OFF" :label="`Mark as fully paid: write ${formatIdr(Math.abs(difference))} off`" />
          </v-radio-group>
          <v-select
            v-if="handling === 'WRITE_OFF'"
            v-model="writeoffAccountId"
            :items="accounts.map((a) => ({ value: a.id, title: `${a.code} — ${a.name}` }))"
            label="Difference account *"
            density="comfortable"
            variant="outlined"
            class="mt-3"
            hide-details
          />
        </template>
      </v-card-text>
      <v-card-actions class="dialog-actions">
        <v-spacer />
        <v-btn variant="text" class="text-none" :disabled="saving" @click="emit('update:modelValue', false)">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" :loading="saving" @click="submit">Register payment</v-btn>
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
