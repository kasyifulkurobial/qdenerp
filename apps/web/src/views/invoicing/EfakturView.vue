<script setup lang="ts">
import { computed, ref } from 'vue';
import type { EfakturRowDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { EFAKTUR_STATE_META, formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const nav = useInvoicingNavigation();
const canExport = computed(() => auth.hasPermission('invoicing.post'));

const from = ref('');
const to = ref('');
const list = useRequest(() => invoicingApi.getEfaktur(from.value || undefined, to.value || undefined));
const rows = computed(() => list.data.value?.rows ?? []);
const selected = ref<Set<string>>(new Set());
const exporting = ref(false);
const exportError = ref<string | null>(null);
const exported = ref<{ count: number; filename: string } | null>(null);

async function load() {
  const res = await list.run();
  if (res) {
    from.value = res.from;
    to.value = res.to;
    const exportableIds = new Set(res.rows.filter(exportable).map((r) => r.invoiceId));
    selected.value = new Set([...selected.value].filter((id) => exportableIds.has(id)));
  }
}
load();

/** Invoices without blocking issues and without an NSFP can go into an import file. */
function exportable(r: EfakturRowDto) {
  return r.state === 'READY' || r.state === 'EXPORTED';
}
const readyRows = computed(() => rows.value.filter((r) => r.state === 'READY'));
const counts = computed(() => ({
  ready: readyRows.value.length,
  blocked: rows.value.filter((r) => r.state === 'BLOCKED').length,
  numbered: rows.value.filter((r) => r.state === 'NUMBERED').length,
}));

function toggle(r: EfakturRowDto, on: boolean | null) {
  const next = new Set(selected.value);
  if (on) next.add(r.invoiceId);
  else next.delete(r.invoiceId);
  selected.value = next;
}
function selectReady() {
  selected.value = new Set(readyRows.value.map((r) => r.invoiceId));
}

async function exportSelected() {
  exporting.value = true;
  exportError.value = null;
  exported.value = null;
  try {
    const res = await invoicingApi.exportEfaktur([...selected.value]);
    const url = URL.createObjectURL(new Blob([res.xml], { type: 'application/xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    a.click();
    URL.revokeObjectURL(url);
    exported.value = { count: res.count, filename: res.filename };
    selected.value = new Set();
    await load();
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'The export failed';
  } finally {
    exporting.value = false;
  }
}

function openInvoice(r: EfakturRowDto) {
  nav.openInvoice({ id: r.invoiceId, documentNumber: r.documentNumber, documentType: 'CUSTOMER_INVOICE' });
}

const columns = computed<DataTableColumn[]>(() => [
  ...(canExport.value ? [{ key: 'select', label: 'Select', width: '64px' }] : []),
  { key: 'documentNumber', label: 'Invoice', width: '170px' },
  { key: 'invoiceDate', label: 'Date', width: '120px' },
  { key: 'partnerName', label: 'Customer' },
  { key: 'transactionCode', label: 'Code', width: '70px' },
  { key: 'untaxedAmount', label: 'Untaxed amount', width: '160px' },
  { key: 'taxTotal', label: 'PPN', width: '140px' },
  { key: 'state', label: 'Status', width: '150px' },
  { key: 'issues', label: 'Notes', width: '300px' },
]);
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader title="e-Faktur Coretax" subtitle="Posted customer invoices with PPN. Nusa prepares the XML import file; upload and sign it in Coretax.">
      <template v-if="canExport" #actions>
        <v-btn variant="text" color="primary" class="text-none" :disabled="!counts.ready" @click="selectReady">Select all ready ({{ counts.ready }})</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-download-outline" :disabled="!selected.size" :loading="exporting" @click="exportSelected">
          Download XML ({{ selected.size }})
        </v-btn>
      </template>
    </PageHeader>

    <form class="period mb-4" @submit.prevent="load">
      <v-text-field v-model="from" type="date" label="From" density="compact" variant="outlined" hide-details />
      <v-text-field v-model="to" type="date" label="To" density="compact" variant="outlined" hide-details />
      <v-btn type="submit" variant="outlined" color="primary" class="text-none" :loading="list.loading.value">Show</v-btn>
      <p v-if="rows.length" class="summary">
        {{ rows.length }} invoices: {{ counts.ready }} ready, {{ counts.blocked }} need fixing, {{ counts.numbered }} with an NSFP
      </p>
    </form>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <v-alert v-if="exportError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="exportError = null">{{ exportError }}</v-alert>
    <v-alert v-if="exported" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="exported = null">
      {{ exported.count }} invoices saved in {{ exported.filename }}. Upload the file in Coretax under e-Faktur › Pajak Keluaran › Impor Data, then record the NSFP on each invoice.
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="list.loading.value"
      hide-pagination
      empty-icon="mdi-file-certificate-outline"
      empty-title="No invoices with PPN"
      empty-description="No customer invoices with PPN were posted in this period."
      @row-click="openInvoice"
    >
      <template #cell:select="{ item }">
        <v-checkbox-btn
          :model-value="selected.has(item.invoiceId)"
          :disabled="!exportable(item)"
          density="compact"
          :aria-label="`Select ${item.documentNumber}`"
          @click.stop
          @update:model-value="toggle(item, $event)"
        />
      </template>
      <template #cell:documentNumber="{ item }">
        <span class="strong">{{ item.documentNumber }}</span>
        <div v-if="item.taxInvoiceNumber" class="muted num">NSFP {{ item.taxInvoiceNumber }}</div>
      </template>
      <template #cell:invoiceDate="{ item }"><span class="nowrap">{{ formatDate(item.invoiceDate) }}</span></template>
      <template #cell:partnerName="{ item }"><div class="partner">{{ item.partnerName }}</div></template>
      <template #cell:untaxedAmount="{ item }"><span class="num nowrap">{{ formatIdr(item.untaxedAmount) }}</span></template>
      <template #cell:taxTotal="{ item }"><span class="num strong nowrap">{{ formatIdr(item.taxTotal) }}</span></template>
      <template #cell:state="{ item }"><ToneChip :tone="EFAKTUR_STATE_META[item.state as EfakturRowDto['state']]" /></template>
      <template #cell:issues="{ item }">
        <ul v-if="item.issues.length" class="issues">
          <li v-for="(i, n) in item.issues" :key="n" :class="i.level">
            <span class="sr-only">{{ i.level === 'error' ? 'Issue:' : 'Note:' }}</span>{{ i.message }}
          </li>
        </ul>
        <span v-else class="muted">—</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.period {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.period :deep(.v-input) {
  flex: 0 1 190px;
  min-width: 150px;
}

.summary {
  margin: 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.nowrap {
  white-space: nowrap;
}

/* Keep readable columns; the table scrolls sideways on narrow screens instead of squeezing them */
.partner {
  min-width: 160px;
}

.issues {
  position: relative;
  min-width: 260px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  line-height: 1.4;
}

.issues li + li {
  margin-top: 2px;
}

.issues .error {
  color: var(--erp-status-error);
  font-weight: 500;
}

.issues .warning {
  color: var(--erp-text-secondary);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
