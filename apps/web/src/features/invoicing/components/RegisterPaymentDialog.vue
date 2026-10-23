<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { FinancialJournalDto, InvoiceDetailDto, PaymentDetailDto, PaymentMethod } from '@nusa-erp/core-manifest';
import { invoicingApi } from '../api/invoicing.service';
import { METHOD_LABELS, formatIdr, newKey } from '../invoicing.meta';

/** Short transactional dialog; the resulting payment has its own detail page. */
const props = defineProps<{ modelValue: boolean; document: InvoiceDetailDto }>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'registered', payment: PaymentDetailDto): void;
}>();

const journals = ref<FinancialJournalDto[]>([]);
const journalId = ref<string | null>(null);
const method = ref<PaymentMethod>('BANK_TRANSFER');
const paymentDate = ref(new Date().toISOString().slice(0, 10));
const amount = ref<number | null>(null);
const reference = ref('');
const saving = ref(false);
const error = ref<string | null>(null);
// One key per dialog session: a double click or network retry cannot register twice
let idempotencyKey = newKey();

const due = computed(() => Number(props.document.amountDue));
const outbound = computed(() => ['CUSTOMER_CREDIT_NOTE', 'VENDOR_BILL'].includes(props.document.documentType));

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    idempotencyKey = newKey();
    error.value = null;
    amount.value = due.value;
    reference.value = '';
    try {
      journals.value = (await invoicingApi.getJournals()).filter((j) => j.isActive && (j.type === 'CASH' || j.type === 'BANK'));
      journalId.value = journals.value.find((j) => j.type === 'BANK')?.id ?? journals.value[0]?.id ?? null;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Gagal memuat jurnal pembayaran';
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
  if (!journalId.value) return void (error.value = 'Pilih jurnal kas/bank');
  if (!amount.value || amount.value <= 0) return void (error.value = 'Nominal harus lebih dari 0');
  if (amount.value > due.value) return void (error.value = `Nominal melebihi sisa tagihan ${formatIdr(due.value)}`);
  saving.value = true;
  try {
    const payment = await invoicingApi.registerPayment({
      idempotencyKey,
      journalId: journalId.value,
      method: method.value,
      paymentDate: new Date(paymentDate.value).toISOString(),
      reference: reference.value.trim() || null,
      allocations: [{ invoiceId: props.document.id, amount: Math.round(amount.value * 100) / 100 }],
    });
    emit('registered', payment);
    emit('update:modelValue', false);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal mencatat pembayaran';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="480" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="dialog-card" rounded="lg">
      <v-card-title class="dialog-title">{{ outbound ? 'Catat Pembayaran Keluar' : 'Catat Pembayaran Masuk' }}</v-card-title>
      <v-card-text>
        <p class="dialog-hint">
          {{ document.documentNumber }}, sisa {{ formatIdr(document.amountDue) }}. Pembayaran langsung diposting ke jurnal dan tercatat
          sebagai <strong>belum direkonsiliasi bank</strong>.
        </p>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-select v-model="journalId" :items="journals.map((j) => ({ value: j.id, title: `${j.code} — ${j.name}` }))" label="Jurnal kas/bank *" density="comfortable" variant="outlined" />
        <v-select v-model="method" :items="Object.entries(METHOD_LABELS).map(([value, title]) => ({ value, title }))" label="Metode" density="comfortable" variant="outlined" />
        <div class="row">
          <v-text-field v-model.number="amount" type="number" min="0.01" step="any" label="Nominal *" prefix="Rp" density="comfortable" variant="outlined" />
          <v-text-field v-model="paymentDate" type="date" label="Tanggal" density="comfortable" variant="outlined" />
        </div>
        <v-text-field v-model="reference" label="Referensi (no. transfer, kuitansi)" density="comfortable" variant="outlined" maxlength="255" hide-details />
      </v-card-text>
      <v-card-actions class="dialog-actions">
        <v-spacer />
        <v-btn variant="text" class="text-none" :disabled="saving" @click="emit('update:modelValue', false)">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" :loading="saving" @click="submit">Catat Pembayaran</v-btn>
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
