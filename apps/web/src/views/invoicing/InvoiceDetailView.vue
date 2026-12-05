<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AllocationDto, InvoiceDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import RecordChatter from '@/components/common/RecordChatter.vue';
import EfakturPanel from '@/features/invoicing/components/EfakturPanel.vue';
import RegisterPaymentDialog from '@/features/invoicing/components/RegisterPaymentDialog.vue';
import OutstandingCreditsPanel from '@/features/invoicing/components/OutstandingCreditsPanel.vue';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useBillMatchButtons } from '@/features/accounting/composables/useAccountingSmartButtons';
import { useBillLandedCosts } from '@/features/inventory/composables/useBillLandedCosts';
import {
  DOCUMENT_META,
  PAYMENT_STATE_META,
  WITHHOLDING_STATUS_META,
  WITHHOLDING_TYPE_LABELS,
  formatDate,
  formatIdr,
  isOverdue,
} from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();
const { openContact, openProduct } = useMasterDataNavigation();

const inv = ref<InvoiceDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const postOpen = ref(false);
const cancelOpen = ref(false);
const cancelReason = ref('');
const payOpen = ref(false);
const deleteOpen = ref(false);
const resetOpen = ref(false);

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
const landedCosts = useBillLandedCosts(
  computed(() => inv.value?.id),
  computed(() => inv.value?.documentType === 'VENDOR_BILL' || inv.value?.documentType === 'VENDOR_CREDIT_NOTE'),
  computed(() => `${inv.value?.status}:${inv.value?.version}`),
);
const isCredit = computed(() => Boolean(inv.value?.documentType.endsWith('CREDIT_NOTE')));
const title = computed(() => {
  if (!inv.value || !meta.value) return '';
  if (inv.value.isDownPayment && !isCredit.value) return 'Down payment invoice';
  return meta.value.label;
});
const steps: RecordStep[] = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'POSTED', label: 'Posted' },
];
const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await invoicingApi.getInvoice(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'The document could not be loaded';
  } finally {
    loading.value = false;
  }
}

function set(res: InvoiceDetailDto) {
  inv.value = res;
  workspace.updateTabTitle(`invoicing:invoice:${res.id}`, res.documentNumber ?? 'Draft');
}

watch(() => route.params.id, (id) => id && route.name === 'invoicing-invoice-detail' && load(), { immediate: true });

async function run(action: () => Promise<InvoiceDetailDto>) {
  busy.value = true;
  actionError.value = null;
  try {
    set(await action());
    return true;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The action could not be completed';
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
    actionError.value = err instanceof Error ? err.message : 'The credit note could not be created';
  } finally {
    busy.value = false;
  }
}

async function duplicateDocument() {
  busy.value = true;
  actionError.value = null;
  try {
    nav.editInvoice(await invoicingApi.duplicateInvoice(inv.value!.id));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The document could not be duplicated';
  } finally {
    busy.value = false;
  }
}

async function deleteDocument() {
  busy.value = true;
  actionError.value = null;
  try {
    await invoicingApi.deleteInvoice(inv.value!.id);
    deleteOpen.value = false;
    const listPath = meta.value!.listPath;
    tabBack(() => router.push(listPath));
  } catch (err) {
    deleteOpen.value = false;
    actionError.value = err instanceof Error ? err.message : 'The draft could not be deleted';
  } finally {
    busy.value = false;
  }
}

async function resetToDraft() {
  await run(() => invoicingApi.resetInvoiceToDraft(inv.value!.id, inv.value!.version));
  resetOpen.value = false;
}

const BASIS_LABELS: Record<string, string> = {
  ORDERED: 'Ordered quantity',
  DELIVERED: 'Delivered quantity',
  RECEIVED: 'Received quantity',
  RECURRING: 'Recurring contract',
};

function openPdf() {
  window.open(invoicingApi.invoicePdfUrl(inv.value!.id), '_blank', 'noopener');
}

const payments = computed(() => (inv.value?.allocations ?? []).filter((a) => a.paymentId));
const canApplyCredits = computed(() => auth.hasPermission('invoicing.payments.register'));
const removeTarget = ref<AllocationDto | null>(null);
async function removeCredit() {
  const target = removeTarget.value;
  if (!target) return;
  if (await run(() => invoicingApi.removeCredit(inv.value!.id, target.id))) removeTarget.value = null;
}
const credits = computed(() => (inv.value?.allocations ?? []).filter((a) => a.creditNoteId));
const canPay = computed(() => inv.value?.status === 'POSTED' && Number(inv.value.amountDue) > 0 && auth.hasPermission('invoicing.payments.register'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  const d = inv.value;
  if (!d) return [];
  const items: SmartButtonItem[] = [];
  if (d.salesOrderId) {
    items.push({ id: `so-${d.salesOrderId}`, icon: 'mdi-cart-outline', label: 'Sales Order', count: d.originDocumentNumber, to: `/sales/orders/${d.salesOrderId}`, module: 'sales', permission: 'sales.read' });
  }
  if (d.purchaseOrderId) {
    items.push({ id: `po-${d.purchaseOrderId}`, icon: 'mdi-shopping-outline', label: 'Purchase Order', count: d.originDocumentNumber, to: `/purchase/orders/${d.purchaseOrderId}`, module: 'purchase', permission: 'purchase.read' });
  }
  items.push(...receipts.buttons.value, ...billMatch.buttons.value, ...landedCosts.buttons.value);
  if (d.reversedInvoice) {
    const r = d.reversedInvoice;
    items.push({ id: `orig-${r.id}`, icon: 'mdi-file-document-outline', label: 'Origin Document', count: r.documentNumber, onClick: () => nav.openInvoice(r) });
  }
  const activePayments = payments.value.filter((a) => a.status === 'ACTIVE');
  items.push({
    id: `payments-${d.id}`,
    icon: 'mdi-cash-multiple',
    label: 'Payments',
    count: activePayments.length,
    permission: 'invoicing.payments.read',
    onClick: () =>
      activePayments.length === 1
        ? nav.openPayment({ id: activePayments[0]!.paymentId!, paymentNumber: activePayments[0]!.paymentNumber! })
        : nav.open(`/invoicing/payments?invoiceId=${d.id}`, `Payments ${d.documentNumber ?? ''}`.trim(), 'mdi-cash-multiple', 'payments', `invoiceId=${d.id}`),
  });
  if (!isCredit.value) {
    items.push({
      id: `credit-${d.id}`,
      icon: 'mdi-file-undo-outline',
      label: 'Credit Notes',
      count: d.creditNotes.length,
      onClick: () =>
        d.creditNotes.length === 1
          ? nav.openInvoice(d.creditNotes[0]!)
          : nav.open(`/invoicing/credit-notes?originInvoiceId=${d.id}`, `Credit notes ${d.documentNumber ?? ''}`.trim(), 'mdi-file-undo-outline', 'credit-notes', `originInvoiceId=${d.id}`),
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
const hasTax = computed(() => Boolean(inv.value?.lines.some((l) => l.taxCodeId)));
const hasWithholding = computed(() => Boolean(inv.value?.lines.some((l) => l.withholdingTaxCodeId || Number(l.withholdingTaxAmount) > 0)));
// e-Faktur applies to posted customer invoices that carry PPN (Phase 17.3)
const showEfaktur = computed(() => inv.value?.documentType === 'CUSTOMER_INVOICE' && inv.value.status === 'POSTED' && Number(inv.value.taxTotal) > 0);
function openEfakturList() {
  nav.open('/invoicing/efaktur', 'e-Faktur', 'mdi-file-certificate-outline', 'efaktur');
}
function openBuktiPotongList() {
  nav.open('/invoicing/bukti-potong', 'Bukti Potong (PPh)', 'mdi-file-percent-outline', 'bukti-potong');
}

/** Paid / partially paid / not paid once posted (overdue shown in the error colour); cancelled documents get the cancelled tone. */
const statusTone = computed(() => {
  const d = inv.value;
  if (!d) return null;
  if (d.status === 'CANCELLED') return CANCELLED_TONE;
  if (d.status !== 'POSTED') return null;
  const tone = PAYMENT_STATE_META[d.paymentState];
  if (isOverdue(d.dueDate, d.amountDue)) return { label: `${tone.label}, overdue`, color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
  return tone;
});

/** The next step is the filled button: post a draft, register a payment on a posted document with an amount due. */
const actions = computed<RecordAction[]>(() => {
  const d = inv.value;
  if (!d) return [];
  const list: RecordAction[] = [];
  if (d.status === 'DRAFT') {
    if (auth.hasPermission('invoicing.post')) list.push({ id: 'post', label: 'Post', icon: 'mdi-check-decagram-outline', primary: true, disabled: busy.value, onClick: () => (postOpen.value = true) });
    if (auth.hasPermission('invoicing.update')) list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', disabled: busy.value, onClick: () => nav.editInvoice(d) });
  }
  if (canPay.value) list.push({ id: 'pay', label: 'Register payment', icon: 'mdi-cash-plus', primary: true, disabled: busy.value, onClick: () => (payOpen.value = true) });
  if (d.status === 'POSTED' && !isCredit.value && auth.hasPermission('invoicing.create')) {
    list.push({ id: 'credit-note', label: 'Create credit note', icon: 'mdi-file-undo-outline', loading: busy.value, onClick: createCreditNote });
  }
  // Backend only reopens documents cancelled from draft; posted-then-cancelled ones are duplicated instead.
  if (d.status === 'CANCELLED' && !d.postedAt && !d.documentNumber && !d.taxInvoiceNumber && !d.efakturExportedAt && auth.hasPermission('invoicing.cancel')) {
    list.push({ id: 'reset-draft', label: 'Reset to draft', icon: 'mdi-restore', primary: true, disabled: busy.value, onClick: () => (resetOpen.value = true) });
  }
  if (landedCosts.action.value && d.status !== 'CANCELLED') list.push(landedCosts.action.value);
  if (auth.hasPermission('invoicing.create')) {
    list.push({ id: 'duplicate', label: 'Duplicate', icon: 'mdi-content-copy', secondary: true, disabled: busy.value, onClick: duplicateDocument });
  }
  list.push({ id: 'pdf', label: 'PDF', icon: 'mdi-printer-outline', secondary: true, onClick: openPdf });
  if (d.status === 'DRAFT' && auth.hasPermission('invoicing.update')) {
    list.push({ id: 'delete', label: 'Delete', icon: 'mdi-delete-outline', danger: true, disabled: busy.value, onClick: () => (deleteOpen.value = true) });
  }
  if (d.status !== 'CANCELLED' && auth.hasPermission('invoicing.cancel')) {
    list.push({ id: 'cancel', label: 'Cancel', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
  }
  return list;
});
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !inv" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !inv" icon="mdi-alert-circle-outline" title="The document could not be loaded" :description="loadError" />

    <template v-else-if="inv && meta">
      <RecordHeader
        :title="inv.documentNumber ?? `Draft ${title.toLowerCase()}`"
        :subtitle="title"
        :status="statusTone"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="inv.status === 'CANCELLED' ? [] : steps"
        :current-step="inv.status"
      />

      <v-alert v-if="inv.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">
        This document was cancelled{{ inv.postedAt ? ' and its journal entry reversed' : '' }}{{ inv.cancelReason ? `: ${inv.cancelReason}` : '.' }}
      </v-alert>
      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="landedCosts.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ landedCosts.error.value }}</v-alert>

      <section class="card mb-4">
        <dl class="facts">
          <div>
            <dt>{{ meta.side === 'VENDOR' ? 'Vendor' : 'Customer' }}</dt>
            <dd>
              <button
                v-if="inv.partnerId"
                type="button"
                class="link-btn"
                @click="openContact(inv.partnerId, inv.partnerName)"
              >
                {{ inv.partnerName }}
              </button>
              <template v-else>{{ inv.partnerName }}</template>
            </dd>
          </div>
          <div v-if="inv.partnerAddressSnapshot"><dt>Address</dt><dd>{{ inv.partnerAddressSnapshot }}</dd></div>
          <div v-if="inv.vendorReference"><dt>Vendor reference</dt><dd>{{ inv.vendorReference }}</dd></div>
          <div><dt>Date</dt><dd>{{ formatDate(inv.invoiceDate) }}</dd></div>
          <div><dt>Due date</dt><dd :class="{ overdue: isOverdue(inv.dueDate, inv.amountDue) }">{{ formatDate(inv.dueDate) }}</dd></div>
          <div v-if="inv.invoicingBasis"><dt>Invoicing basis</dt><dd>{{ BASIS_LABELS[inv.invoicingBasis] ?? inv.invoicingBasis }}</dd></div>
          <div v-if="inv.paymentTerm"><dt>Payment term</dt><dd>{{ inv.paymentTerm.name }}</dd></div>
          <div><dt>Created by</dt><dd>{{ inv.createdByName || 'System' }}</dd></div>
          <div v-if="inv.postedAt"><dt>Posted</dt><dd>{{ formatDate(inv.postedAt) }}</dd></div>
        </dl>
        <p v-if="inv.notes" class="notes">{{ inv.notes }}</p>
      </section>

      <section class="card mb-4">
        <h2 class="section-title">Lines</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr>
                <th>Description</th>
                <th class="num">Quantity</th>
                <th class="num">Unit price</th>
                <th class="num">Discount</th>
                <th v-if="hasTax">Tax (PPN)</th>
                <th v-if="hasWithholding">Withholding (PPh)</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in inv.lines" :key="l.id" :class="{ deduction: l.lineKind === 'DOWN_PAYMENT_DEDUCTION' }">
                <td>
                  <div class="d-flex align-center gap-1">
                    <button
                      v-if="l.productId"
                      type="button"
                      class="link-btn strong"
                      @click="openProduct(l.productId, l.productNameSnapshot)"
                    >
                      {{ l.productNameSnapshot }}
                    </button>
                    <span v-else class="strong">{{ l.productNameSnapshot }}</span>
                    <v-tooltip v-if="l.productId" text="Open master product" location="top">
                      <template #activator="{ props: tip }">
                        <v-btn
                          v-bind="tip"
                          icon="mdi-arrow-top-right"
                          variant="text"
                          size="x-small"
                          color="primary"
                          class="product-link-btn"
                          aria-label="Open master product"
                          @click="openProduct(l.productId, l.productNameSnapshot)"
                        />
                      </template>
                    </v-tooltip>
                  </div>
                  <span v-if="l.productSkuSnapshot" class="muted">, {{ l.productSkuSnapshot }}</span>
                  <div v-if="l.description && l.description !== l.productNameSnapshot" class="muted">{{ l.description }}</div>
                </td>
                <td class="num">{{ Number(l.quantity).toLocaleString('id-ID') }} <span class="muted">{{ l.uomNameSnapshot ?? '' }}</span></td>
                <td class="num">{{ formatIdr(l.unitPrice) }}</td>
                <td class="num">{{ Number(l.discountPercent) ? `${Number(l.discountPercent)}%` : '—' }}</td>
                <td v-if="hasTax">
                  <template v-if="l.taxCodeId">
                    {{ l.taxName }}
                    <div class="muted num">DPP {{ formatIdr(l.taxBase) }}, PPN {{ formatIdr(l.taxAmount) }}</div>
                  </template>
                  <span v-else class="muted">—</span>
                </td>
                <td v-if="hasWithholding">
                  <template v-if="l.withholdingTaxCodeId || Number(l.withholdingTaxAmount) > 0">
                    {{ l.withholdingTaxName ?? l.withholdingTaxType }}
                    <div class="muted num">− {{ formatIdr(l.withholdingTaxAmount) }} ({{ Number(l.withholdingTaxRate) }}%)</div>
                  </template>
                  <span v-else class="muted">—</span>
                </td>
                <td class="num strong">{{ formatIdr(l.totalAmount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <dl class="totals">
          <div><dt>Subtotal</dt><dd>{{ formatIdr(inv.subtotal) }}</dd></div>
          <div v-if="Number(inv.discountTotal)"><dt>Discount</dt><dd>− {{ formatIdr(inv.discountTotal) }}</dd></div>
          <div v-if="Number(inv.taxTotal) || Number(inv.withholdingTaxTotal)"><dt>Untaxed amount</dt><dd>{{ formatIdr(inv.untaxedTotal) }}</dd></div>
          <div v-if="Number(inv.taxTotal)"><dt>VAT (PPN)</dt><dd>{{ formatIdr(inv.taxTotal) }}</dd></div>
          <div v-if="Number(inv.withholdingTaxTotal)"><dt>Withholding Tax (PPh)</dt><dd>− {{ formatIdr(inv.withholdingTaxTotal) }}</dd></div>
          <div class="grand"><dt>Total</dt><dd>{{ formatIdr(inv.totalAmount) }}</dd></div>
          <template v-if="inv.status === 'POSTED'">
            <div><dt>Paid / credited</dt><dd>{{ formatIdr(inv.amountPaid) }}</dd></div>
            <div class="grand"><dt>Amount due</dt><dd>{{ formatIdr(inv.amountDue) }}</dd></div>
          </template>
        </dl>
      </section>

      <section v-if="inv.withholdingCertificates?.length" class="card mb-4">
        <div class="d-flex align-center justify-space-between mb-3">
          <h2 class="section-title mb-0">Bukti Potong (PPh)</h2>
          <v-btn size="small" variant="text" color="primary" class="text-none" append-icon="mdi-arrow-right" @click="openBuktiPotongList">
            Open Bukti Potong register
          </v-btn>
        </div>
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr>
                <th>Bukti Potong No.</th>
                <th>Pasal PPh</th>
                <th>Kode Objek Pajak</th>
                <th class="num">Penghasilan Bruto</th>
                <th class="num">PPh Dipotong</th>
                <th>NTPN</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in inv.withholdingCertificates" :key="c.id">
                <td class="strong num">{{ c.certificateNumber }}</td>
                <td>{{ WITHHOLDING_TYPE_LABELS[c.taxType] ?? c.taxType }}</td>
                <td class="num">{{ c.taxObjectCode }} — {{ c.taxNameSnapshot }}</td>
                <td class="num">{{ formatIdr(c.grossAmount) }}</td>
                <td class="num strong">{{ formatIdr(c.taxAmount) }} ({{ Number(c.taxRate) }}%)</td>
                <td class="num">{{ c.ntpn ?? '—' }}</td>
                <td>
                  <span class="status-chip" :style="{ color: WITHHOLDING_STATUS_META[c.status].color, backgroundColor: WITHHOLDING_STATUS_META[c.status].bg }">
                    {{ WITHHOLDING_STATUS_META[c.status].label }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <OutstandingCreditsPanel v-if="canApplyCredits" :invoice="inv" @updated="set" />

      <section v-if="payments.length || credits.length || inv.appliedTo.length" class="card mb-4">
        <h2 class="section-title">Settlements</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead>
              <tr><th>Document</th><th>Type</th><th>Date</th><th class="num">Amount</th><th>Status</th><th v-if="canApplyCredits && inv.status === 'POSTED'" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in [...payments, ...credits, ...inv.appliedTo]" :key="a.id" class="clickable" tabindex="0" @click="openAllocation(a)" @keydown.enter="openAllocation(a)">
                <td class="strong">{{ a.paymentNumber ?? (a.creditNoteId === inv.id ? a.invoiceNumber : a.creditNoteNumber) }}</td>
                <td>{{ a.paymentId ? 'Payment' : a.creditNoteId === inv.id ? 'Applied to document' : 'Credit note' }}</td>
                <td>{{ formatDate(a.createdAt) }}</td>
                <td class="num">{{ formatIdr(a.amount) }}</td>
                <td><span :class="a.status === 'ACTIVE' ? 'ok' : 'muted'">{{ a.status === 'ACTIVE' ? 'Active' : 'Cancelled' }}</span></td>
                <td v-if="canApplyCredits && inv.status === 'POSTED'">
                  <v-btn v-if="a.status === 'ACTIVE' && a.invoiceId === inv.id" size="small" variant="text" class="text-none" prepend-icon="mdi-link-variant-off" :disabled="busy" @click.stop="removeTarget = a" @keydown.enter.stop>
                    Remove
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <EfakturPanel v-if="showEfaktur" :invoice="inv" :can-edit="auth.hasPermission('invoicing.post')" @updated="load" @open-list="openEfakturList" />

      <JournalEntriesPanel :entries="inv.journalEntries" />

      <RecordChatter
        :document-type="inv.documentType === 'CUSTOMER_INVOICE' || inv.documentType === 'CUSTOMER_CREDIT_NOTE' ? 'INVOICE' : 'VENDOR_BILL'"
        :document-id="inv.id"
        :document-number="inv.documentNumber ?? undefined"
        class="mt-4 mb-4"
      />

      <ConfirmDialog
        :model-value="removeTarget !== null"
        title="Remove this payment from the document?"
        :message="removeTarget ? `${formatIdr(removeTarget.amount)} of ${removeTarget.paymentNumber ?? removeTarget.creditNoteNumber ?? 'the payment'} is taken off this document. The payment or credit note stays recorded and its amount is open again, to apply to this or another document.` : ''"
        confirm-text="Remove"
        icon="mdi-link-variant-off"
        :loading="busy"
        @update:model-value="(v: boolean) => !v && (removeTarget = null)"
        @confirm="removeCredit"
      />
      <ConfirmDialog
        v-model="postOpen"
        :title="`Post ${title.toLowerCase()}?`"
        :message="`A balanced journal entry of ${formatIdr(inv.totalAmount)} will be created and the document can no longer be edited. Later corrections go through a credit note or a cancellation with a reversing entry.`"
        confirm-text="Post"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="postDocument"
      />
      <ConfirmDialog
        v-model="cancelOpen"
        title="Cancel document?"
        :message="inv.status === 'POSTED' ? 'A reversing journal entry will be posted. Active payments on this document must be cancelled first.' : 'The draft will be cancelled without any journal impact.'"
        confirm-text="Cancel document"
        cancel-text="Back"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelDocument"
      >
        <v-textarea v-model="cancelReason" label="Cancellation reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="cancelReason.trim().length < 3 ? 'At least 3 characters' : ''" persistent-hint />
      </ConfirmDialog>
      <ConfirmDialog
        v-model="deleteOpen"
        title="Delete this draft?"
        message="The draft is removed permanently. This cannot be undone."
        confirm-text="Delete"
        cancel-text="Back"
        color="error"
        icon="mdi-delete-outline"
        :loading="busy"
        @confirm="deleteDocument"
      />
      <ConfirmDialog
        v-model="resetOpen"
        title="Reset to draft?"
        message="The cancelled document becomes an editable draft again. It is posted again with a new journal entry."
        confirm-text="Reset to draft"
        cancel-text="Back"
        icon="mdi-restore"
        :loading="busy"
        @confirm="resetToDraft"
      />
      <RegisterPaymentDialog v-model="payOpen" :document="inv" @registered="load" />
    </template>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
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

.status-chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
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
