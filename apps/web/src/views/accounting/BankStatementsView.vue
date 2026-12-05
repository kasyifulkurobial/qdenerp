<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type {
  BankCsvPreset,
  JournalConfigDto,
  ParsedBankCsvLineDto,
  StatementLineDto,
  StatementLineStatus,
} from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { STATEMENT_STATUS_META, formatDate, formatIdr, todayIso } from '@/features/accounting/accounting.meta';

interface DraftLine {
  key: number;
  transactionDate: string;
  description: string;
  reference: string;
  externalId: string;
  amount: number | null;
}

const auth = useAuthStore();
const nav = useAccountingNavigation();
const canReconcile = computed(() => auth.hasPermission('accounting.reconcile'));

const journals = ref<JournalConfigDto[]>([]);
const journalId = ref<string | null>(null);
const filter = ref<'all' | StatementLineStatus>('all');
const page = ref(1);
const limit = ref(20);

const bankJournals = computed(() => journals.value.filter((j) => (j.type === 'BANK' || j.type === 'CASH') && j.isActive && j.defaultAccountId));
const journalOptions = computed(() => bankJournals.value.map((j) => ({ value: j.id, title: `${j.code}, ${j.name} (${j.defaultAccountCode})` })));

onMounted(async () => {
  journals.value = await accountingApi.getJournals();
  journalId.value = bankJournals.value.find((j) => j.type === 'BANK')?.id ?? bankJournals.value[0]?.id ?? null;
});

const list = useRequest(() =>
  accountingApi.getStatementLines({ journalId: journalId.value ?? undefined, status: filter.value === 'all' ? undefined : filter.value, page: page.value, limit: limit.value }),
);
watch([journalId, filter], () => (page.value = 1));
watch([journalId, filter, page, limit], () => journalId.value && list.run());

const filters: FilterOption[] = [
  { id: 'all', label: 'All' },
  ...(Object.keys(STATEMENT_STATUS_META) as StatementLineStatus[]).map((s) => ({ id: s, label: STATEMENT_STATUS_META[s].label })),
];
const columns: DataTableColumn[] = [
  { key: 'transactionDate', label: 'Date', width: '120px' },
  { key: 'description', label: 'Description' },
  { key: 'reference', label: 'Reference', width: '160px' },
  { key: 'amount', label: 'Amount', width: '160px' },
  { key: 'remaining', label: 'Unmatched', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
  { key: 'actions', label: '', width: '56px' },
];

// Manual statement entry
let nextKey = 2;
const blank = (key: number): DraftLine => ({ key, transactionDate: todayIso(), description: '', reference: '', externalId: '', amount: null });
const drafts = ref<DraftLine[]>([blank(1)]);
const saving = ref(false);
const formError = ref<string | null>(null);
const notice = ref<string | null>(null);

async function saveLines() {
  formError.value = notice.value = null;
  if (!journalId.value) return;
  const bad = drafts.value.find((d) => !d.transactionDate || d.description.trim().length < 2 || !d.amount);
  if (bad) {
    formError.value = 'Every line needs a date, a description (min. 2 characters) and a non-zero amount.';
    return;
  }
  saving.value = true;
  try {
    const res = await accountingApi.createStatementLines({
      journalId: journalId.value,
      lines: drafts.value.map((d) => ({
        transactionDate: d.transactionDate,
        description: d.description.trim(),
        reference: d.reference.trim() || null,
        externalId: d.externalId.trim() || null,
        amount: d.amount!,
      })),
    });
    notice.value = `${res.created.length} statement lines recorded.${res.possibleDuplicates.length ? ` Note: ${res.possibleDuplicates.length} lines look like existing statement lines (same date, amount and description). Check them before reconciling.` : ''}`;
    drafts.value = [blank(nextKey++)];
    await list.run();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'The statement lines could not be recorded';
  } finally {
    saving.value = false;
  }
}

// Indonesian Bank CSV Import (BCA / Mandiri / BRI / Generic)
const csvDialog = ref(false);
const csvPreset = ref<BankCsvPreset>('AUTO');
const csvYearHint = ref(new Date().getFullYear());
const csvText = ref('');
const csvPreviewLines = ref<ParsedBankCsvLineDto[]>([]);
const csvDetectedPreset = ref<BankCsvPreset | null>(null);
const csvLoading = ref(false);
const csvError = ref<string | null>(null);

const presetOptions: Array<{ value: BankCsvPreset; title: string }> = [
  { value: 'AUTO', title: 'Auto-detect Bank Format (BCA / Mandiri / BRI / Generic)' },
  { value: 'BCA', title: 'BCA (KlikBCA / myBCA CSV)' },
  { value: 'MANDIRI', title: 'Bank Mandiri (Kopra / MCM / Livin CSV)' },
  { value: 'BRI', title: 'BRI (QLola / CMS / BRImo CSV)' },
  { value: 'GENERIC', title: 'Generic CSV (Date, Description, Reference, Amount or Debit/Credit)' },
];

function openCsvDialog() {
  csvError.value = null;
  csvPreviewLines.value = [];
  csvDetectedPreset.value = null;
  csvDialog.value = true;
}

function loadSampleCsv(bank: 'BCA' | 'MANDIRI' | 'BRI') {
  csvPreset.value = bank;
  csvPreviewLines.value = [];
  csvError.value = null;
  const yr = csvYearHint.value;
  if (bank === 'BCA') {
    csvText.value = [
      'No. Rekening,1234567890',
      `Periode,01/10/${yr} - 31/10/${yr}`,
      'Mata Uang,IDR',
      'Tanggal Transaksi,Keterangan,Cabang,Jumlah,Saldo',
      '15/10,"TRSF E-BANKING CR PT NUSANTARA PELANGGAN",0000,"1.250.000,00 CR","15.250.000,00"',
      '16/10,"BYR VIA E-BANKING DB PT VENDOR LOGISTIK",0000,"450.000,00 DB","14.800.000,00"',
    ].join('\n');
  } else if (bank === 'MANDIRI') {
    csvText.value = [
      'Account No,Date,Description,Reference No,Debit,Credit,Balance',
      `14000998877,${yr}-10-15,MCM INWARD TRF DARI CUSTOMER,REF-MDR-001,0.00,2500000.00,22500000.00`,
      `14000998877,${yr}-10-16,PEMBAYARAN TAGIHAN VENDOR,REF-MDR-002,750000.00,0.00,21750000.00`,
    ].join('\n');
  } else {
    csvText.value = [
      'Tanggal Transaksi;Uraian Transaksi;No. Referensi;Mutasi Debet;Mutasi Kredit;Saldo',
      `15/10/${yr};TRANSFER MASUK PELANGGAN BRI;BRI-REF-101;0,00;1.800.000,00;18.800.000,00`,
      `16/10/${yr};PEMBAYARAN SUPPLIER BRI;BRI-REF-102;600.000,00;0,00;18.200.000,00`,
    ].join('\n');
  }
}

function onCsvFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    csvText.value = String(reader.result ?? '');
    csvPreviewLines.value = [];
  };
  reader.readAsText(file);
}

async function previewCsv() {
  if (!journalId.value) return;
  csvError.value = null;
  csvLoading.value = true;
  try {
    const res = await accountingApi.importBankCsv({
      journalId: journalId.value,
      csvText: csvText.value,
      preset: csvPreset.value,
      yearHint: csvYearHint.value,
      dryRun: true,
    });
    csvDetectedPreset.value = res.detectedPreset;
    csvPreviewLines.value = res.parsedLines;
  } catch (err) {
    csvError.value = err instanceof Error ? err.message : 'Could not parse CSV content';
  } finally {
    csvLoading.value = false;
  }
}

async function commitCsvImport() {
  if (!journalId.value) return;
  csvError.value = null;
  csvLoading.value = true;
  try {
    const res = await accountingApi.importBankCsv({
      journalId: journalId.value,
      csvText: csvText.value,
      preset: csvPreset.value,
      yearHint: csvYearHint.value,
      dryRun: false,
    });
    notice.value = `Imported ${res.created.length} statement lines (${res.detectedPreset} format).${
      res.possibleDuplicates.length
        ? ` Note: ${res.possibleDuplicates.length} lines look like existing statement lines.`
        : ''
    }${res.skippedDuplicates ? ` ${res.skippedDuplicates} lines were already recorded and skipped.` : ''}`;
    csvDialog.value = false;
    csvText.value = '';
    csvPreviewLines.value = [];
    await list.run();
  } catch (err) {
    csvError.value = err instanceof Error ? err.message : 'Failed to import bank statement CSV';
  } finally {
    csvLoading.value = false;
  }
}

const toDelete = ref<StatementLineDto | null>(null);
const deleting = ref(false);
async function confirmDelete() {
  if (!toDelete.value) return;
  deleting.value = true;
  formError.value = null;
  try {
    await accountingApi.deleteStatementLine(toDelete.value.id);
    await list.run();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'The statement line could not be deleted';
  } finally {
    deleting.value = false;
    toDelete.value = null;
  }
}

function openReconcile(row: StatementLineDto) {
  if (!canReconcile.value) return;
  nav.open(`/accounting/reconciliation?line=${row.id}`, 'Reconciliation', 'mdi-check-all', 'reconciliation', `line=${row.id}`);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Bank & Cash" subtitle="Record bank statement lines manually or import CSV statements from BCA, Bank Mandiri, BRI, or generic bank exports.">
      <template #actions>
        <v-btn
          v-if="canReconcile && journalId"
          variant="outlined"
          color="primary"
          class="text-none mr-2"
          prepend-icon="mdi-file-delimited-outline"
          @click="openCsvDialog"
        >
          Import CSV (BCA / Mandiri / BRI)
        </v-btn>
        <v-btn
          v-if="canReconcile"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-check-all"
          @click="nav.open('/accounting/reconciliation', 'Reconciliation', 'mdi-check-all', 'reconciliation')"
        >
          Reconcile
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-4">
      <v-select v-model="journalId" :items="journalOptions" label="Bank or cash journal" density="compact" variant="outlined" hide-details class="wp-grow" />
    </div>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <v-alert v-if="formError || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="formError = null">{{ formError || list.error.value }}</v-alert>
    <v-alert v-if="journals.length && !bankJournals.length" type="info" variant="tonal" density="compact" class="mb-4">There is no active bank or cash journal with a default account yet. Set one up in Configuration.</v-alert>

    <section v-if="canReconcile && journalId" class="wp-card mb-4" aria-label="Record statement lines">
      <h2 class="wp-section-title">Record statement lines</h2>
      <div class="wp-table-scroll">
        <table class="wp-table editor">
          <thead>
            <tr><th style="width: 160px">Date *</th><th>Description *</th><th style="width: 150px">Reference</th><th style="width: 150px">Bank line ID</th><th class="wp-num" style="width: 170px">Amount * (±)</th><th style="width: 48px" /></tr>
          </thead>
          <tbody>
            <tr v-for="d in drafts" :key="d.key">
              <td><v-text-field v-model="d.transactionDate" type="date" density="compact" variant="outlined" hide-details aria-label="Date" /></td>
              <td><v-text-field v-model="d.description" density="compact" variant="outlined" hide-details aria-label="Description" maxlength="255" /></td>
              <td><v-text-field v-model="d.reference" density="compact" variant="outlined" hide-details aria-label="Reference" maxlength="100" /></td>
              <td><v-text-field v-model="d.externalId" density="compact" variant="outlined" hide-details aria-label="Bank line ID" maxlength="100" title="Optional. When filled in, a line with the same ID is rejected as a duplicate." /></td>
              <td><v-text-field v-model.number="d.amount" type="number" step="0.01" density="compact" variant="outlined" hide-details aria-label="Amount" class="num-input" /></td>
              <td><v-btn icon="mdi-close" size="small" variant="text" :disabled="drafts.length <= 1" aria-label="Delete line" @click="drafts = drafts.filter((x) => x.key !== d.key)" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="wp-toolbar mt-3">
        <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-plus" @click="drafts.push(blank(nextKey++))">Add a line</v-btn>
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="saveLines">Save lines</v-btn>
      </div>
    </section>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :clickable-rows="canReconcile"
      empty-icon="mdi-bank-outline"
      empty-title="No statement lines yet"
      empty-description="Record bank statement lines above or import a CSV statement, then match them with journal items in Reconciliation."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openReconcile"
    >
      <template #cell:transactionDate="{ item }">{{ formatDate(item.transactionDate) }}</template>
      <template #cell:description="{ item }">{{ item.description }}<span v-if="item.externalId" class="wp-muted">, ID {{ item.externalId }}</span></template>
      <template #cell:reference="{ item }"><span class="wp-muted">{{ item.reference || '—' }}</span></template>
      <template #cell:amount="{ item }"><span class="wp-num" :class="{ 'wp-negative': Number(item.amount) < 0 }">{{ formatIdr(item.amount) }}</span></template>
      <template #cell:remaining="{ item }"><span class="wp-num">{{ Number(item.remaining) ? formatIdr(item.remaining) : '—' }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="STATEMENT_STATUS_META[item.status as StatementLineStatus]" /></template>
      <template #cell:actions="{ item }">
        <v-btn v-if="canReconcile && item.matches.length === 0" icon="mdi-delete-outline" size="small" variant="text" aria-label="Delete statement line" @click.stop="toDelete = item" />
      </template>
    </DataTable>

    <!-- CSV IMPORT DIALOG -->
    <v-dialog v-model="csvDialog" max-width="860" persistent>
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between py-3 px-4">
          <span class="text-subtitle-1 font-weight-bold">Import Bank Statement CSV (BCA / Mandiri / BRI)</span>
          <v-btn icon="mdi-close" size="small" variant="text" @click="csvDialog = false" />
        </v-card-title>
        <v-divider />
        <v-card-text class="pa-4">
          <v-alert v-if="csvError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="csvError = null">
            {{ csvError }}
          </v-alert>

          <div class="d-flex flex-wrap ga-3 mb-3">
            <v-select
              v-model="csvPreset"
              :items="presetOptions"
              label="Bank CSV Preset"
              density="compact"
              variant="outlined"
              hide-details
              style="min-width: 320px; flex: 1"
            />
            <v-text-field
              v-model.number="csvYearHint"
              type="number"
              label="Statement Year (for DD/MM dates)"
              density="compact"
              variant="outlined"
              hide-details
              style="max-width: 220px"
            />
          </div>

          <div class="d-flex flex-wrap align-center ga-2 mb-3">
            <input type="file" accept=".csv,.txt" @change="onCsvFileSelected" />
            <v-spacer />
            <span class="text-caption text-medium-emphasis">Load sample:</span>
            <v-btn size="x-small" variant="tonal" class="text-none" @click="loadSampleCsv('BCA')">BCA Sample</v-btn>
            <v-btn size="x-small" variant="tonal" class="text-none" @click="loadSampleCsv('MANDIRI')">Mandiri Sample</v-btn>
            <v-btn size="x-small" variant="tonal" class="text-none" @click="loadSampleCsv('BRI')">BRI Sample</v-btn>
          </div>

          <v-textarea
            v-model="csvText"
            label="CSV Content (paste or upload .csv file)"
            rows="6"
            variant="outlined"
            density="compact"
            placeholder="Tanggal Transaksi,Keterangan,Cabang,Jumlah,Saldo..."
            class="mono-textarea mb-3"
          />

          <div v-if="csvPreviewLines.length" class="preview-box">
            <div class="d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold">
                Preview ({{ csvPreviewLines.length }} lines parsed, format: {{ csvDetectedPreset }})
              </span>
            </div>
            <div class="wp-table-scroll" style="max-height: 220px">
              <table class="wp-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Description</th>
                    <th>Reference</th>
                    <th class="wp-num">Amount (±)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(pl, idx) in csvPreviewLines" :key="idx">
                    <td>{{ pl.transactionDate }}</td>
                    <td>{{ pl.description }}</td>
                    <td>{{ pl.reference || '—' }}</td>
                    <td class="wp-num" :class="{ 'wp-negative': pl.amount < 0 }">{{ formatIdr(pl.amount) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </v-card-text>
        <v-divider />
        <v-card-actions class="px-4 py-3">
          <v-btn variant="text" class="text-none" @click="csvDialog = false">Cancel</v-btn>
          <v-spacer />
          <v-btn
            variant="outlined"
            color="primary"
            class="text-none"
            prepend-icon="mdi-eye-outline"
            :loading="csvLoading"
            :disabled="!csvText.trim()"
            @click="previewCsv"
          >
            Preview Lines
          </v-btn>
          <v-btn
            color="primary"
            elevation="0"
            class="text-none"
            prepend-icon="mdi-database-import-outline"
            :loading="csvLoading"
            :disabled="!csvText.trim()"
            @click="commitCsvImport"
          >
            Import Statement Lines
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      :model-value="toDelete !== null"
      title="Delete this statement line?"
      :message="toDelete ? `The line ${toDelete.description} (${formatIdr(toDelete.amount)}) was never matched and will be deleted.` : ''"
      confirm-text="Delete"
      color="error"
      icon="mdi-delete-outline"
      :loading="deleting"
      @update:model-value="(v: boolean) => !v && (toDelete = null)"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.editor {
  min-width: 860px;
}

.editor td {
  padding: 6px 8px;
}

.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.mono-textarea :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.preview-box {
  padding: 12px;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.015);
}
</style>
