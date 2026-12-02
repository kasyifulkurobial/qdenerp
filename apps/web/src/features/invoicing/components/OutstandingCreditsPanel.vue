<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { InvoiceDetailDto, OutstandingCreditDto } from '@nusa-erp/core-manifest';
import { invoicingApi } from '../api/invoicing.service';
import { formatDate, formatIdr } from '../invoicing.meta';

/**
 * The outstanding credits of an open invoice or bill (Odoo: the "Outstanding credits / debits" widget): payments of the same
 * partner that are not fully applied (advances, overpayments) and credit notes with a balance left. "Add" applies one to this
 * document; nothing is posted, the credit already sits on the partner's receivable (or payable) account.
 */
const props = defineProps<{ invoice: InvoiceDetailDto }>();
const emit = defineEmits<{ (e: 'updated', invoice: InvoiceDetailDto): void }>();

const credits = ref<OutstandingCreditDto[]>([]);
const busyId = ref<string | null>(null);
const error = ref<string | null>(null);

const eligible = computed(
  () =>
    props.invoice.status === 'POSTED' &&
    !props.invoice.documentType.endsWith('CREDIT_NOTE') &&
    Number(props.invoice.amountDue) > 0,
);
const outbound = computed(() => props.invoice.documentType === 'VENDOR_BILL');

async function load() {
  credits.value = [];
  if (!eligible.value) return;
  try {
    credits.value = await invoicingApi.getInvoiceCredits(props.invoice.id);
  } catch {
    credits.value = []; // the panel only shows up when there is something to apply
  }
}

watch(() => [props.invoice.id, props.invoice.version, props.invoice.amountPaid, props.invoice.status], load, { immediate: true });

async function add(c: OutstandingCreditDto) {
  busyId.value = c.id;
  error.value = null;
  try {
    emit('updated', await invoicingApi.applyCredit(props.invoice.id, c.kind === 'PAYMENT' ? { paymentId: c.id } : { creditNoteId: c.id }));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The credit could not be applied';
  } finally {
    busyId.value = null;
  }
}
</script>

<template>
  <section v-if="credits.length" class="card mb-4" aria-label="Outstanding credits">
    <h2 class="section-title">{{ outbound ? 'Outstanding debits' : 'Outstanding credits' }}</h2>
    <p class="hint">
      Payments and credit notes of this {{ outbound ? 'vendor' : 'customer' }} that are not applied yet. Adding one settles this document
      with it; no journal entry is made.
    </p>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ error }}</v-alert>
    <div class="table-scroll">
      <table class="lines">
        <thead>
          <tr><th>Document</th><th>Type</th><th>Date</th><th class="num">Available</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="c in credits" :key="`${c.kind}-${c.id}`">
            <td class="strong">{{ c.number ?? '—' }}</td>
            <td>{{ c.kind === 'PAYMENT' ? 'Payment' : 'Credit note' }}</td>
            <td>{{ formatDate(c.date) }}</td>
            <td class="num">{{ formatIdr(c.available) }}<span v-if="c.available !== c.amount" class="muted"> of {{ formatIdr(c.amount) }}</span></td>
            <td class="act">
              <v-btn size="small" variant="tonal" color="primary" class="text-none" prepend-icon="mdi-plus" :loading="busyId === c.id" :disabled="busyId !== null" @click="add(c)">
                Add
              </v-btn>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 4px;
}

.hint {
  font-size: 13px;
  color: var(--erp-text-secondary);
  margin: 0 0 12px;
}

.muted {
  color: var(--erp-text-secondary);
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.lines th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines td {
  padding: 8px 12px;
  border-top: 1px solid var(--erp-divider);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.act {
  width: 110px;
}
</style>
