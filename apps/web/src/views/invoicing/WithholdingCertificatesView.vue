<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type {
  TaxPeriodSummaryDto,
  WithholdingCertificateDirection,
  WithholdingCertificateDto,
  WithholdingCertificateStatus,
  WithholdingTaxType,
} from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useAuthStore } from '@/stores/auth';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import {
  WITHHOLDING_STATUS_META,
  WITHHOLDING_TYPE_LABELS,
  formatDate,
  formatIdr,
} from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const nav = useInvoicingNavigation();
const canEdit = computed(() => auth.hasPermission('invoicing.post'));

const now = new Date();
const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

const from = ref(defaultFrom);
const to = ref(defaultTo);
const direction = ref<WithholdingCertificateDirection | ''>('');
const taxType = ref<WithholdingTaxType | ''>('');
const status = ref<WithholdingCertificateStatus | ''>('');
const search = ref('');

const loading = ref(false);
const error = ref<string | null>(null);
const rows = ref<WithholdingCertificateDto[]>([]);
const summary = ref<TaxPeriodSummaryDto | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const [certList, sum] = await Promise.all([
      invoicingApi.getWithholdingCertificates({
        from: from.value || undefined,
        to: to.value || undefined,
        direction: direction.value || undefined,
        taxType: taxType.value || undefined,
        status: status.value || undefined,
        search: search.value.trim() || undefined,
      }),
      invoicingApi.getWithholdingSummary(from.value || undefined, to.value || undefined),
    ]);
    rows.value = certList;
    summary.value = sum;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load Bukti Potong register';
  } finally {
    loading.value = false;
  }
}

onMounted(load);

const columns = computed<DataTableColumn[]>(() => [
  { key: 'certificateNumber', label: 'No. Bukti Potong', width: '175px' },
  { key: 'certificateDate', label: 'Date', width: '115px' },
  { key: 'direction', label: 'Direction', width: '150px' },
  { key: 'invoiceNumber', label: 'Document', width: '150px' },
  { key: 'partnerName', label: 'Partner & NPWP/NIK' },
  { key: 'taxType', label: 'Pasal & Kode Objek', width: '220px' },
  { key: 'grossAmount', label: 'Penghasilan Bruto', width: '155px' },
  { key: 'taxAmount', label: 'PPh Amount', width: '150px' },
  { key: 'ntpn', label: 'NTPN / Masa', width: '165px' },
  { key: 'status', label: 'Status', width: '135px' },
  ...(canEdit.value ? [{ key: 'actions', label: '', width: '120px' }] : []),
]);

function openInvoice(c: WithholdingCertificateDto) {
  nav.openInvoice({
    id: c.invoiceId,
    documentNumber: c.invoiceNumber,
    documentType: c.invoiceDocumentType,
  });
}

// Dialog for recording NTPN / e-Bupot details
const dialogOpen = ref(false);
const editing = ref<WithholdingCertificateDto | null>(null);
const editCertNo = ref('');
const editNtpn = ref('');
const editSettledAt = ref('');
const editPeriod = ref('');
const editStatus = ref<'POSTED' | 'SETTLED' | 'REPORTED'>('POSTED');
const originalStatus = ref<'POSTED' | 'SETTLED' | 'REPORTED'>('POSTED');
const editNotes = ref('');
const saving = ref(false);
const saveError = ref<string | null>(null);

function openEdit(c: WithholdingCertificateDto) {
  editing.value = c;
  editCertNo.value = c.certificateNumber;
  editNtpn.value = c.ntpn ?? '';
  editSettledAt.value = c.settledAt ? c.settledAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  editPeriod.value = c.reportedPeriod ?? c.certificateDate.slice(0, 7);
  editStatus.value = c.status === 'CANCELLED' ? 'POSTED' : c.status;
  originalStatus.value = editStatus.value;
  editNotes.value = c.notes ?? '';
  saveError.value = null;
  dialogOpen.value = true;
}

async function saveEdit() {
  if (!editing.value) return;
  saveError.value = null;
  const trimmedNtpn = editNtpn.value.trim().toUpperCase();
  if (trimmedNtpn && !/^[A-Z0-9]{16}$/.test(trimmedNtpn)) {
    saveError.value = 'NTPN must be exactly 16 alphanumeric characters';
    return;
  }
  if (editPeriod.value.trim() && !/^\d{4}-(0[1-9]|1[0-2])$/.test(editPeriod.value.trim())) {
    saveError.value = 'Masa Pajak must be YYYY-MM (e.g. 2026-10)';
    return;
  }
  saving.value = true;
  try {
    await invoicingApi.updateWithholdingCertificate(editing.value.id, {
      certificateNumber: editCertNo.value.trim(),
      ntpn: trimmedNtpn || null,
      settledAt: trimmedNtpn && editSettledAt.value ? new Date(editSettledAt.value).toISOString() : null,
      reportedPeriod: editPeriod.value.trim() || null,
      // Only send the status when the user changed it, so the API can settle automatically once an NTPN is recorded.
      ...(editStatus.value !== originalStatus.value ? { status: editStatus.value } : {}),
      notes: editNotes.value.trim() || null,
    });
    dialogOpen.value = false;
    await load();
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : 'Failed to update Bukti Potong';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader
      title="Bukti Potong (PPh) & Ringkasan Pajak Masa"
      subtitle="Register of PPh withholding certificates (PPh 23, 4(2), 21, 22) and monthly PPN / PPh tax period summary for e-Bupot Unifikasi."
    />

    <form class="period mb-4" @submit.prevent="load">
      <v-text-field v-model="from" type="date" label="From" density="compact" variant="outlined" hide-details />
      <v-text-field v-model="to" type="date" label="To" density="compact" variant="outlined" hide-details />
      <v-select
        v-model="direction"
        :items="[
          { value: '', title: 'All directions' },
          { value: 'OUTBOUND_VENDOR', title: 'Vendor Bill (Utang PPh)' },
          { value: 'INBOUND_CUSTOMER', title: 'Customer Invoice (Prepaid PPh)' },
        ]"
        label="Direction"
        density="compact"
        variant="outlined"
        hide-details
      />
      <v-select
        v-model="taxType"
        :items="[
          { value: '', title: 'All PPh types' },
          { value: 'PPH_23', title: 'PPh Pasal 23' },
          { value: 'PPH_4_2', title: 'PPh Final Pasal 4(2)' },
          { value: 'PPH_21', title: 'PPh Pasal 21' },
          { value: 'PPH_22', title: 'PPh Pasal 22' },
        ]"
        label="Pasal PPh"
        density="compact"
        variant="outlined"
        hide-details
      />
      <v-select
        v-model="status"
        :items="[
          { value: '', title: 'All statuses' },
          { value: 'POSTED', title: 'Posted' },
          { value: 'SETTLED', title: 'NTPN Settled' },
          { value: 'REPORTED', title: 'SPT Reported' },
          { value: 'CANCELLED', title: 'Cancelled' },
        ]"
        label="Status"
        density="compact"
        variant="outlined"
        hide-details
      />
      <v-text-field
        v-model="search"
        placeholder="Search No. Bupot, partner, NTPN..."
        prepend-inner-icon="mdi-magnify"
        density="compact"
        variant="outlined"
        hide-details
        clearable
      />
      <v-btn type="submit" color="primary" elevation="0" class="text-none" :loading="loading">Filter</v-btn>
    </form>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <section v-if="summary" class="summary-grid mb-4" aria-label="Tax Period Summary">
      <div class="kpi-card">
        <div class="kpi-label">PPN Keluaran − PPN Masukan</div>
        <div class="kpi-value num">{{ formatIdr(summary.ppnNetPayable) }}</div>
        <div class="kpi-sub num">
          Keluaran {{ formatIdr(summary.ppnOutputTotal) }} · Masukan {{ formatIdr(summary.ppnInputTotal) }}
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Utang PPh Dipotong (Vendor Bills)</div>
        <div class="kpi-value num">{{ formatIdr(summary.outboundWithholdingTotal) }}</div>
        <div class="kpi-sub">To be settled via e-Billing (NTPN) & e-Bupot Unifikasi</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">PPh Dipotong Pelanggan (Kredit Pajak)</div>
        <div class="kpi-value num">{{ formatIdr(summary.inboundWithholdingTotal) }}</div>
        <div class="kpi-sub">Prepaid PPh 23/22/4(2) from customer invoices</div>
      </div>
    </section>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="loading"
      hide-pagination
      empty-icon="mdi-file-percent-outline"
      empty-title="No Bukti Potong in this period"
      empty-description="Post a Vendor Bill or Customer Invoice with a PPh withholding tax code to generate a Bukti Potong automatically."
      @row-click="openInvoice"
    >
      <template #cell:certificateNumber="{ item }">
        <span class="strong num">{{ item.certificateNumber }}</span>
      </template>
      <template #cell:certificateDate="{ item }">
        <span class="nowrap">{{ formatDate(item.certificateDate) }}</span>
      </template>
      <template #cell:direction="{ item }">
        <span class="muted">
          {{ item.direction === 'OUTBOUND_VENDOR' ? 'Potong Vendor (Utang)' : 'Dipotong Customer' }}
        </span>
      </template>
      <template #cell:invoiceNumber="{ item }">
        <span class="strong">{{ item.invoiceNumber ?? '—' }}</span>
      </template>
      <template #cell:partnerName="{ item }">
        <div class="strong">{{ item.partnerNameSnapshot }}</div>
        <div class="muted num">
          {{ item.partnerTaxIdTypeSnapshot ?? 'NPWP' }}: {{ item.partnerTaxIdSnapshot ?? '—' }}
        </div>
      </template>
      <template #cell:taxType="{ item }">
        <div class="strong">{{ WITHHOLDING_TYPE_LABELS[item.taxType as WithholdingTaxType] ?? item.taxType }}</div>
        <div class="muted num">{{ item.taxObjectCode }} · {{ item.taxNameSnapshot }}</div>
      </template>
      <template #cell:grossAmount="{ item }">
        <span class="num nowrap">{{ formatIdr(item.grossAmount) }}</span>
      </template>
      <template #cell:taxAmount="{ item }">
        <span class="num strong nowrap">{{ formatIdr(item.taxAmount) }}</span>
        <div class="muted num">{{ Number(item.taxRate) }}%<template v-if="item.correctsCertificateId"> · Correction</template></div>
      </template>
      <template #cell:ntpn="{ item }">
        <div class="num strong">{{ item.ntpn ?? '—' }}</div>
        <div v-if="item.reportedPeriod" class="muted num">Masa {{ item.reportedPeriod }}</div>
      </template>
      <template #cell:status="{ item }">
        <ToneChip :tone="WITHHOLDING_STATUS_META[item.status as WithholdingCertificateStatus]" />
      </template>
      <template v-if="canEdit" #cell:actions="{ item }">
        <v-btn
          v-if="item.status !== 'CANCELLED' && !item.correctsCertificateId"
          size="small"
          variant="text"
          color="primary"
          class="text-none"
          @click.stop="openEdit(item)"
        >
          Record NTPN
        </v-btn>
      </template>
    </DataTable>

    <v-dialog v-model="dialogOpen" max-width="520">
      <v-card v-if="editing" class="pa-4">
        <h3 class="dialog-title mb-1">Update Bukti Potong & NTPN</h3>
        <p class="muted mb-4">{{ editing.partnerNameSnapshot }} · {{ editing.taxNameSnapshot }} ({{ formatIdr(editing.taxAmount) }})</p>

        <v-alert v-if="saveError" type="error" variant="tonal" density="compact" class="mb-3">{{ saveError }}</v-alert>

        <v-text-field
          v-model="editCertNo"
          label="Nomor Bukti Potong (e-Bupot)"
          density="comfortable"
          variant="outlined"
          maxlength="60"
        />
        <v-text-field
          v-model="editNtpn"
          label="NTPN (16-char Nomor Transaksi Penerimaan Negara)"
          placeholder="e.g. 8A1B2C3D4E5F6G7H"
          density="comfortable"
          variant="outlined"
          maxlength="16"
          hint="Recording an NTPN marks the certificate as settled"
          persistent-hint
          class="mb-2"
          @update:model-value="(v: string) => (editNtpn = v.toUpperCase())"
        />
        <div class="dialog-row">
          <v-text-field v-model="editSettledAt" type="date" label="Tanggal Setor" density="comfortable" variant="outlined" />
          <v-text-field v-model="editPeriod" label="Masa Pajak (YYYY-MM)" placeholder="2026-10" density="comfortable" variant="outlined" maxlength="7" />
        </div>
        <v-select
          v-model="editStatus"
          :items="[
            { value: 'POSTED', title: 'Posted' },
            { value: 'SETTLED', title: 'NTPN Settled' },
            { value: 'REPORTED', title: 'SPT Reported' },
          ]"
          label="Status"
          density="comfortable"
          variant="outlined"
        />
        <v-textarea v-model="editNotes" label="Notes" rows="2" auto-grow density="comfortable" variant="outlined" hide-details />

        <div class="d-flex justify-end gap-2 mt-4">
          <v-btn variant="text" class="text-none" :disabled="saving" @click="dialogOpen = false">Cancel</v-btn>
          <v-btn color="primary" elevation="0" class="text-none" :loading="saving" @click="saveEdit">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>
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
  gap: 10px;
}

.period :deep(.v-input) {
  flex: 1 1 165px;
  min-width: 145px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.kpi-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 16px 20px;
}

.kpi-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.kpi-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
  margin: 4px 0;
}

.kpi-sub {
  font-size: 12px;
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

.dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.dialog-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
</style>
