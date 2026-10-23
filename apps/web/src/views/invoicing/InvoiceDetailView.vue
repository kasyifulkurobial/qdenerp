<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AllocationDto, InvoiceDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordStatusBar, { type WorkflowStep } from '@/components/common/RecordStatusBar.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import InvoiceStateChips from '@/features/invoicing/components/InvoiceStateChips.vue';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import RegisterPaymentDialog from '@/features/invoicing/components/RegisterPaymentDialog.vue';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useBillMatchButtons } from '@/features/accounting/composables/useAccountingSmartButtons';
import { DOCUMENT_META, formatDate, formatIdr, isOverdue } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();

const inv = ref<InvoiceDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const postOpen = ref(false);
const cancelOpen = ref(false);
const cancelReason = ref('');
const payOpen = ref(false);

const meta = computed(() => (inv.value ? DOCUMENT_META[inv.value.documentType] : null));
// Vendor bill → goods receipts of its PO (Inventory) and three-way matching (Accounting); inert when not installed
const isVendorBill = computed(() => inv.value?.documentType === 'VENDOR_BILL');
const receipts = useOrderStockButtons(
  'purchase',
  computed(() => (isVendorBill.value ? inv.value?.purchaseOrderId ?? undefined : undefined)),
  computed(() => undefined),
);
const billMatch = useBillMatchButtons(
  computed(() => inv.value?.id),
  isVendorBill,
  computed(() => `${inv.value?.status}:${inv.value?.version}`),
);
const isCredit = computed(() => Boolean(inv.value?.documentType.endsWith('CREDIT_NOTE')));
const title = computed(() => {
  if (!inv.value || !meta.value) return '';
  if (inv.value.isDownPayment && !isCredit.value) return 'Faktur Uang Muka';
  return meta.value.label;
});
const steps: WorkflowStep[] = [
  { key: 'DRAFT', label: 'Draf', icon: 'mdi-file-edit-outline' },
  { key: 'POSTED', label: 'Diposting', icon: 'mdi-check-decagram-outline' },
];

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await invoicingApi.getInvoice(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat dokumen';
  } finally {
    loading.value = false;
  }
}

function set(res: InvoiceDetailDto) {
  inv.value = res;
  workspace.updateTabTitle(`invoicing:invoice:${res.id}`, res.documentNumber ?? 'Draf');
}

watch(() => route.params.id, (id) => id && route.name === 'invoicing-invoice-detail' && load(), { immediate: true });

async function run(action: () => Promise<InvoiceDetailDto>) {
  busy.value = true;
  actionError.value = null;
  try {
    set(await action());
    return true;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
    return false;
  } finally {
    busy.value = false;
  }
}

async function postDocument() {
  if (await run(() => invoicingApi.postInvoice(inv.value!.id, inv.value!.version))) postOpen.value = false;
}

async function cancelDocument() {
  if (cancelReason.value.trim().length < 3) return;
  if (await run(() => invoicingApi.cancelInvoice(inv.value!.id, { version: inv.value!.version, reason: cancelReason.value.trim() }))) {
    cancelOpen.value = false;
    cancelReason.value = '';
  }
}

async function createCreditNote() {
  busy.value = true;
  actionError.value = null;
  try {
    const res = await invoicingApi.createCreditNote(inv.value!.id);
    nav.editInvoice(res.invoice);
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Gagal membuat nota kredit';
  } finally {
    busy.value = false;
  }
}

function openPdf() {
  window.open(invoicingApi.invoicePdfUrl(inv.value!.id), '_blank', 'noopener');
}

const payments = computed(() => (inv.value?.allocations ?? []).filter((a) => a.paymentId));
const credits = computed(() => (inv.value?.allocations ?? []).filter((a) => a.creditNoteId));
const canPay = computed(() => inv.value?.status === 'POSTED' && Number(inv.value.amountDue) > 0 && auth.hasPermission('invoicing.payments.register'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  const d = inv.value;
  if (!d) return [];
  const items: SmartButtonItem[] = [];
  if (d.salesOrderId) {
    items.push({ id: `so-${d.salesOrderId}`, icon: 'mdi-cart-outline', label: 'Pesanan Penjualan', count: d.originDocumentNumber, to: `/sales/orders/${d.salesOrderId}`, module: 'sales', permission: 'sales.read' });
  }
  if (d.purchaseOrderId) {
    items.push({ id: `po-${d.purchaseOrderId}`, icon: 'mdi-shopping-outline', label: 'Pesanan Pembelian', count: d.originDocumentNumber, to: `/purchase/orders/${d.purchaseOrderId}`, module: 'purchase', permission: 'purchase.read' });
  }
  items.push(...receipts.buttons.value, ...billMatch.buttons.value);
  if (d.reversedInvoice) {
    const r = d.reversedInvoice;
    items.push({ id: `orig-${r.id}`, icon: 'mdi-file-document-outline', label: 'Dokumen Asal', count: r.documentNumber, onClick: () => nav.openInvoice(r) });
  }
  const activePayments = payments.value.filter((a) => a.status === 'ACTIVE');
  items.push({
    id: `payments-${d.id}`,
    icon: 'mdi-cash-multiple',
    label: 'Pembayaran',
    count: activePayments.length,
    permission: 'invoicing.payments.read',
    onClick: () =>
      activePayments.length === 1
        ? nav.openPayment({ id: activePayments[0]!.paymentId!, paymentNumber: activePayments[0]!.paymentNumber! })
        : nav.open(`/invoicing/payments?invoiceId=${d.id}`, `Pembayaran ${d.documentNumber ?? ''}`, 'mdi-cash-multiple', 'payments', `invoiceId=${d.id}`),
  });
  if (!isCredit.value) {
    items.push({
      id: `credit-${d.id}`,
      icon: 'mdi-file-undo-outline',
      label: 'Nota Kredit',
      count: d.creditNotes.length,
      disabled: d.creditNotes.length === 0,
      disabledTooltip: 'Belum ada nota kredit',
      onClick: () =>
        d.creditNotes.length === 1
          ? nav.openInvoice(d.creditNotes[0]!)
          : nav.open(`/invoicing/credit-notes?originInvoiceId=${d.id}`, `Nota Kredit ${d.documentNumber ?? ''}`, 'mdi-file-undo-outline', 'credit-notes', `originInvoiceId=${d.id}`),
    });
  }
  return items;
});

function openAllocation(a: AllocationDto) {
  if (a.paymentId) nav.openPayment({ id: a.paymentId, paymentNumber: a.paymentNumber ?? '' });
  else if (a.creditNoteId) {
    const target = a.creditNoteId === inv.value?.id ? a.invoiceId : a.creditNoteId;
    const number = a.creditNoteId === inv.value?.id ? a.invoiceNumber : a.creditNoteNumber;
    nav.openInvoice({ id: target, documentNumber: number, documentType: inv.value!.documentType });
  }
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !inv" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !inv" icon="mdi-alert-circle-outline" title="Dokumen tidak dapat dimuat" :description="loadError" />

    <template v-else-if="inv && meta">
      <PageHeader :title="inv.documentNumber ?? `Draf ${title}`" :subtitle="title">
        <template #actions>
          <template v-if="inv.status === 'DRAFT'">
            <v-btn v-if="auth.hasPermission('invoicing.update')" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" :disabled="busy" @click="nav.editInvoice(inv)">Ubah</v-btn>
            <v-btn v-if="auth.hasPermission('invoicing.post')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-check-decagram-outline" :disabled="busy" @click="postOpen = true">Posting</v-btn>
          </template>
          <v-btn v-if="canPay" color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-plus" :disabled="busy" @click="payOpen = true">Catat Pembayaran</v-btn>
          <v-btn
            v-if="inv.status === 'POSTED' && !isCredit && auth.hasPermission('invoicing.create')"
            variant="outlined"
            color="primary"
            class="text-none"
            prepend-icon="mdi-file-undo-outline"
            :loading="busy"
            @click="createCreditNote"
          >
            Buat Nota Kredit
          </v-btn>
          <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-printer-outline" @click="openPdf">PDF</v-btn>
          <v-btn v-if="inv.status !== 'CANCELLED' && auth.hasPermission('invoicing.cancel')" variant="text" color="error" class="text-none" prepend-icon="mdi-cancel" :disabled="busy" @click="cancelOpen = true">Batalkan</v-btn>
        </template>
      </PageHeader>

      <div class="status-row mb-4">
        <RecordStatusBar :status="inv.status" :steps="steps" :cancel-reason="inv.cancelReason" cancelled-title="DOKUMEN DIBATALKAN (JURNAL DIBALIK)" />
        <InvoiceStateChips v-if="inv.status === 'POSTED'" :status="inv.status" :payment-state="inv.paymentState" :overdue="isOverdue(inv.dueDate, inv.amountDue)" />
      </div>

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>

      <section class="card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="facts">
          <div><dt>{{ meta.side === 'VENDOR' ? 'Vendor' : 'Pelanggan' }}</dt><dd>{{ inv.partnerName }}</dd></div>
          <div v-if="inv.partnerAddressSnapshot"><dt>Alamat</dt><dd>{{ inv.partnerAddressSnapshot }}</dd></div>
          <div v-if="inv.vendorReference"><dt>Ref. vendor</dt><dd>{{ inv.vendorReference }}</dd></div>
          <div><dt>Tanggal</dt><dd>{{ formatDate(inv.invoiceDate) }}</dd></div>
          <div><dt>Jatuh tempo</dt><dd :class="{ overdue: isOverdue(inv.dueDate, inv.amountDue) }">{{ formatDate(inv.dueDate) }}</dd></div>
          <div v-if="inv.invoicingBasis"><dt>Dasar penagihan</dt><dd>{{ inv.invoicingBasis === 'ORDERED' ? 'Kuantitas dipesan' : inv.invoicingBasis === 'DELIVERED' ? 'Kuantitas terkirim' : 'Kuantitas diterima' }}</dd></div>
          <div><dt>Dibuat oleh</dt><dd>{{ inv.createdByName || 'Sistem' }}</dd></div>
          <div v-if="inv.postedAt"><dt>Diposting</dt><dd>{{ formatDate(inv.postedAt) }}</dd></div>
        </dl>
        <p v-if="inv.notes" class="notes">{{ inv.notes }}</p>
      </section>

      <section class="card mb-4">
        <h2 class="section-title">Baris</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr>
                <th>Deskripsi</th>
                <th class="num">Kuantitas</th>
                <th class="num">Harga</th>
                <th class="num">Diskon</th>
                <th class="num">Jumlah</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in inv.lines" :key="l.id" :class="{ deduction: l.lineKind === 'DOWN_PAYMENT_DEDUCTION' }">
                <td>
                  <span class="strong">{{ l.productNameSnapshot }}</span>
                  <span v-if="l.productSkuSnapshot" class="muted">, {{ l.productSkuSnapshot }}</span>
                  <div v-if="l.description" class="muted">{{ l.description }}</div>
                </td>
                <td class="num">{{ Number(l.quantity).toLocaleString('id-ID') }} <span class="muted">{{ l.uomNameSnapshot ?? '' }}</span></td>
                <td class="num">{{ formatIdr(l.unitPrice) }}</td>
                <td class="num">{{ Number(l.discountPercent) ? `${Number(l.discountPercent)}%` : '—' }}</td>
                <td class="num strong">{{ formatIdr(l.totalAmount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <dl class="totals">
          <div><dt>Subtotal</dt><dd>{{ formatIdr(inv.subtotal) }}</dd></div>
          <div v-if="Number(inv.discountTotal)"><dt>Diskon</dt><dd>− {{ formatIdr(inv.discountTotal) }}</dd></div>
          <div class="grand"><dt>Total</dt><dd>{{ formatIdr(inv.totalAmount) }}</dd></div>
          <template v-if="inv.status === 'POSTED'">
            <div><dt>Dibayar / dikreditkan</dt><dd>{{ formatIdr(inv.amountPaid) }}</dd></div>
            <div class="grand"><dt>Sisa</dt><dd>{{ formatIdr(inv.amountDue) }}</dd></div>
          </template>
        </dl>
      </section>

      <section v-if="payments.length || credits.length || inv.appliedTo.length" class="card mb-4">
        <h2 class="section-title">Pelunasan</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr><th>Dokumen</th><th>Jenis</th><th>Tanggal</th><th class="num">Nominal</th><th>Status</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in [...payments, ...credits, ...inv.appliedTo]" :key="a.id" class="clickable" tabindex="0" @click="openAllocation(a)" @keydown.enter="openAllocation(a)">
                <td class="strong">{{ a.paymentNumber ?? (a.creditNoteId === inv.id ? a.invoiceNumber : a.creditNoteNumber) }}</td>
                <td>{{ a.paymentId ? 'Pembayaran' : a.creditNoteId === inv.id ? 'Diterapkan ke dokumen' : 'Nota kredit' }}</td>
                <td>{{ formatDate(a.createdAt) }}</td>
                <td class="num">{{ formatIdr(a.amount) }}</td>
                <td><span :class="a.status === 'ACTIVE' ? 'ok' : 'muted'">{{ a.status === 'ACTIVE' ? 'Aktif' : 'Dibatalkan' }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <JournalEntriesPanel :entries="inv.journalEntries" />

      <ConfirmDialog
        v-model="postOpen"
        :title="`Posting ${title.toLowerCase()}?`"
        :message="`Jurnal seimbang sebesar ${formatIdr(inv.totalAmount)} akan dibuat dan dokumen tidak dapat diubah lagi. Koreksi selanjutnya melalui nota kredit atau pembatalan dengan jurnal pembalik.`"
        confirm-text="Ya, posting"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="postDocument"
      />
      <ConfirmDialog
        v-model="cancelOpen"
        title="Batalkan dokumen?"
        :message="inv.status === 'POSTED' ? 'Jurnal pembalik akan diposting. Dokumen dengan pembayaran aktif harus dibatalkan pembayarannya terlebih dahulu.' : 'Draf akan dibatalkan tanpa dampak jurnal.'"
        confirm-text="Batalkan dokumen"
        cancel-text="Kembali"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelDocument"
      >
        <v-textarea v-model="cancelReason" label="Alasan pembatalan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="cancelReason.trim().length < 3 ? 'Minimal 3 karakter' : ''" persistent-hint />
      </ConfirmDialog>
      <RegisterPaymentDialog v-model="payOpen" :document="inv" @registered="load" />
    </template>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  overflow-x: auto;
}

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
  margin: 0 0 12px;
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

.notes {
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
  color: var(--erp-text-secondary);
  white-space: pre-line;
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines {
  width: 100%;
  min-width: 620px;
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
  padding: 10px 12px;
  border-top: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
}

.num {
  text-align: left;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.deduction td {
  color: var(--erp-status-error);
}

.overdue {
  color: var(--erp-status-error);
}

.ok {
  color: var(--erp-status-success);
  font-weight: 600;
}

.clickable {
  cursor: pointer;
}

.clickable:hover {
  background-color: var(--erp-hover);
}

.clickable:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.totals {
  margin: 16px 0 0 auto;
  max-width: 360px;
}

.totals div {
  display: flex;
  justify-content: space-between;
  padding: 4px 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.totals dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.totals .grand {
  border-top: 1px solid var(--erp-divider);
  padding-top: 8px;
  font-weight: 700;
  font-size: 14px;
}
</style>
