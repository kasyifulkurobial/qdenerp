<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  CORETAX_TRANSACTION_CODES,
  defaultTransactionCode,
  normalizeTaxInvoiceNumber,
  type CoretaxTransactionCode,
  type InvoiceDetailDto,
} from '@nusa-erp/core-manifest';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { formatDate } from '@/features/invoicing/invoicing.meta';

/** e-Faktur Coretax data of a posted customer invoice with PPN: transaction code and the NSFP from Coretax. */
const props = defineProps<{ invoice: InvoiceDetailDto; canEdit: boolean }>();
const emit = defineEmits<{ updated: []; openList: [] }>();

const effectiveCode = computed<CoretaxTransactionCode>(
  () => props.invoice.taxTransactionCode ?? defaultTransactionCode(props.invoice.lines.filter((l) => l.taxCodeId)),
);
const code = ref<CoretaxTransactionCode>(effectiveCode.value);
const nsfp = ref(props.invoice.taxInvoiceNumber ?? '');
const saving = ref(false);
const error = ref<string | null>(null);
watch(
  () => [props.invoice.taxTransactionCode, props.invoice.taxInvoiceNumber],
  () => {
    code.value = effectiveCode.value;
    nsfp.value = props.invoice.taxInvoiceNumber ?? '';
  },
);

const nsfpError = computed(() => (nsfp.value.trim() && !normalizeTaxInvoiceNumber(nsfp.value) ? 'The NSFP has 17 digits' : ''));
const dirty = computed(() => code.value !== effectiveCode.value || nsfp.value.trim() !== (props.invoice.taxInvoiceNumber ?? ''));
const codeLocked = computed(() => Boolean(props.invoice.taxInvoiceNumber));
const codeLabel = computed(() => CORETAX_TRANSACTION_CODES.find((c) => c.code === effectiveCode.value)?.label ?? effectiveCode.value);

async function save() {
  if (nsfpError.value) return;
  saving.value = true;
  error.value = null;
  try {
    await invoicingApi.updateEfaktur(props.invoice.id, {
      ...(codeLocked.value ? {} : { transactionCode: code.value }),
      taxInvoiceNumber: nsfp.value.trim() ? nsfp.value.trim() : null,
    });
    emit('updated');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The e-Faktur data could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="card mb-4">
    <div class="head">
      <h2 class="section-title">e-Faktur Coretax</h2>
      <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-file-certificate-outline" @click="emit('openList')">e-Faktur list</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3" closable @click:close="error = null">{{ error }}</v-alert>

    <div v-if="canEdit" class="fields">
      <v-select
        v-model="code"
        :items="CORETAX_TRANSACTION_CODES"
        item-title="label"
        item-value="code"
        label="Transaction code"
        density="compact"
        variant="outlined"
        :disabled="codeLocked"
        :hint="codeLocked ? 'Locked once the NSFP is recorded' : ''"
        persistent-hint
      />
      <v-text-field
        v-model="nsfp"
        label="NSFP from Coretax"
        placeholder="17 digits"
        density="compact"
        variant="outlined"
        inputmode="numeric"
        :error-messages="nsfpError"
        hint="Fill in after the invoice is uploaded and signed in Coretax"
        persistent-hint
      />
      <v-btn color="primary" elevation="0" class="text-none save" :loading="saving" :disabled="!dirty || Boolean(nsfpError)" @click="save">Save</v-btn>
    </div>
    <dl class="facts" :class="{ 'mt-4': canEdit }">
      <div v-if="!canEdit"><dt>Transaction code</dt><dd>{{ codeLabel }}</dd></div>
      <div v-if="!canEdit"><dt>NSFP</dt><dd>{{ invoice.taxInvoiceNumber ?? 'Not recorded yet' }}</dd></div>
      <div><dt>Last XML export</dt><dd>{{ invoice.efakturExportedAt ? formatDate(invoice.efakturExportedAt) : 'Not exported yet' }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}

.fields {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  gap: 12px;
  align-items: start;
}

.save {
  margin-top: 2px;
}

@media (max-width: 760px) {
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }

  .save {
    justify-self: start;
  }
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.facts dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.facts dd {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-primary);
}
</style>
