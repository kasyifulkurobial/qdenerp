<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PaymentDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import RefundPaymentDialog from '@/features/invoicing/components/RefundPaymentDialog.vue';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { METHOD_LABELS, formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();
const { openContact } = useMasterDataNavigation();

const p = ref<PaymentDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref(false);
const cancelOpen = ref(false);
const reason = ref('');

async function load() {
  loading.value = true;
  error.value = null;
  try {
    p.value = await invoicingApi.getPayment(route.params.id as string);
    workspace.updateTabTitle(`invoicing:payment:${p.value.id}`, p.value.paymentNumber);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The payment could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'invoicing-payment-detail' && load(), { immediate: true });

const refundOpen = ref(false);
function onRefunded(refund: PaymentDetailDto) {
  nav.openPayment(refund);
  load();
}
const canRefund = computed(() => p.value?.status === 'POSTED' && Number(p.value.unallocatedAmount) > 0 && !p.value.refundOfId && auth.hasPermission('invoicing.payments.register'));
const canCancel = computed(() => p.value?.status === 'POSTED' && auth.hasPermission('invoicing.cancel') && auth.hasPermission('invoicing.payments.register'));

async function cancel() {
  if (reason.value.trim().length < 3 || !p.value) return;
  busy.value = true;
  error.value = null;
  try {
    p.value = await invoicingApi.cancelPayment(p.value.id, { version: p.value.version, reason: reason.value.trim() });
    cancelOpen.value = false;
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The payment could not be cancelled';
  } finally {
    busy.value = false;
  }
}

function openPdf() {
  if (p.value) window.open(invoicingApi.paymentPdfUrl(p.value.id), '_blank', 'noopener');
}

/** The paid document, when the payment settles exactly one (several are listed in the allocation table). */
const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!p.value || p.value.allocations.length !== 1) return [];
  const a = p.value.allocations[0]!;
  const documentType = p.value.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL';
  return [
    {
      id: `pay-doc-${p.value.id}`,
      icon: 'mdi-receipt-text-outline',
      label: p.value.partnerType === 'CUSTOMER' ? 'Invoice' : 'Vendor Bill',
      count: a.invoiceNumber,
      onClick: () => nav.openInvoice({ id: a.invoiceId, documentNumber: a.invoiceNumber, documentType }),
    },
  ];
});

const RECORDED_TONE = { label: 'Recorded', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

const actions = computed<RecordAction[]>(() => {
  if (!p.value) return [];
  const list: RecordAction[] = [
    { id: 'pdf', label: p.value.direction === 'INBOUND' ? 'Payment receipt' : 'Payment voucher', icon: 'mdi-printer-outline', secondary: true, onClick: openPdf },
  ];
  if (canRefund.value) list.push({ id: 'refund', label: 'Refund open credit', icon: 'mdi-cash-refund', primary: true, onClick: () => (refundOpen.value = true) });
  if (canCancel.value) list.push({ id: 'cancel', label: 'Cancel', icon: 'mdi-cancel', danger: true, onClick: () => (cancelOpen.value = true) });
  return list;
});
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !p" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !p" icon="mdi-alert-circle-outline" title="The payment could not be loaded" :description="error" />
    <template v-else-if="p">
      <RecordHeader
        :title="p.paymentNumber"
        :subtitle="p.direction === 'INBOUND' ? 'Incoming payment' : 'Outgoing payment'"
        :status="p.status === 'CANCELLED' ? CANCELLED_TONE : RECORDED_TONE"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="p.status === 'CANCELLED'" type="warning" variant="tonal" density="compact" class="mb-4">
        Cancelled on {{ formatDate(p.cancelledAt) }}: {{ p.cancelReason }}. A reversing journal entry was posted and the amounts due were restored.
      </v-alert>
      <v-alert v-else type="info" variant="tonal" density="compact" class="mb-4">
        Recorded in the system. There is no bank reconciliation yet, so this record does not prove that the money was received or sent.
      </v-alert>

      <section class="card mb-4">
        <dl class="facts">
          <div>
            <dt>{{ p.partnerType === 'CUSTOMER' ? 'Customer' : 'Vendor' }}</dt>
            <dd>
              <button
                v-if="p.partnerId"
                type="button"
                class="link-btn"
                @click="openContact(p.partnerId, p.partnerName)"
              >
                {{ p.partnerName }}
              </button>
              <template v-else>{{ p.partnerName }}</template>
            </dd>
          </div>
          <div><dt>Amount</dt><dd class="amount">{{ formatIdr(p.amount) }}</dd></div>
          <div v-if="p.refundOfId">
            <dt>Refund of</dt>
            <dd>
              <button type="button" class="link-btn" @click="nav.openPayment({ id: p.refundOfId, paymentNumber: p.refundOfNumber ?? '' })">{{ p.refundOfNumber }}</button>
            </dd>
          </div>
          <div v-if="Number(p.refundedAmount) > 0"><dt>Refunded</dt><dd>{{ formatIdr(p.refundedAmount) }}</dd></div>
          <div v-if="p.status === 'POSTED' && Number(p.unallocatedAmount) > 0">
            <dt>Open credit</dt>
            <dd class="amount">{{ formatIdr(p.unallocatedAmount) }} <span class="muted">not applied to a document</span></dd>
          </div>
          <div><dt>Date</dt><dd>{{ formatDate(p.paymentDate) }}</dd></div>
          <div><dt>Journal</dt><dd>{{ p.journalCode }} — {{ p.journalName }}</dd></div>
          <div><dt>Method</dt><dd>{{ METHOD_LABELS[p.method] }}</dd></div>
          <div><dt>Reference</dt><dd>{{ p.reference || '—' }}</dd></div>
          <div><dt>Recorded by</dt><dd>{{ p.createdByName || 'System' }}</dd></div>
        </dl>
      </section>

      <section class="card mb-4">
        <h2 class="section-title">Allocations</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead><tr><th>Document</th><th class="num">Amount</th><th>Status</th></tr></thead>
            <tbody>
              <tr
                v-for="a in p.allocations"
                :key="a.id"
                class="clickable"
                tabindex="0"
                @click="nav.openInvoice({ id: a.invoiceId, documentNumber: a.invoiceNumber, documentType: p.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL' })"
                @keydown.enter="nav.openInvoice({ id: a.invoiceId, documentNumber: a.invoiceNumber, documentType: p.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL' })"
              >
                <td class="strong">{{ a.invoiceNumber }}</td>
                <td class="num">{{ formatIdr(a.amount) }}</td>
                <td>{{ a.status === 'ACTIVE' ? 'Active' : 'Cancelled' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <JournalEntriesPanel :entries="p.journalEntries" />

      <RefundPaymentDialog v-model="refundOpen" :payment="p" @refunded="onRefunded" />
      <ConfirmDialog
        v-model="cancelOpen"
        title="Cancel payment?"
        message="A reversing journal entry will be posted and the amounts due on the related documents are restored."
        confirm-text="Cancel payment"
        cancel-text="Back"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancel"
      >
        <v-textarea v-model="reason" label="Cancellation reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 3 ? 'At least 3 characters' : ''" persistent-hint />
      </ConfirmDialog>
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

.amount {
  font-size: 18px !important;
  font-weight: 700 !important;
  font-variant-numeric: tabular-nums;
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
  padding: 10px 12px;
  border-top: 1px solid var(--erp-divider);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.strong {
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
</style>
