<script setup lang="ts">
import { useAnalyticAccounts } from '@/composables/useAnalyticAccounts';
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import type { PurchaseSettingsDto } from '@nusa-erp/core-manifest';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import PurchaseOrderLines, { type EditablePurchaseOrderLine } from './PurchaseOrderLines.vue';
import CancelPurchaseOrderModal from './CancelPurchaseOrderModal.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import RecordChatter from '@/components/common/RecordChatter.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { usePurchaseOrderMatchButtons } from '@/features/accounting/composables/useAccountingSmartButtons';
import CreateOrderInvoiceDialog from '@/features/invoicing/components/CreateOrderInvoiceDialog.vue';

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => purchaseStore.currentOrder);
const purchaseSettings = ref<PurchaseSettingsDto | null>(null);

// Receipt Smart Button (inert when Inventory is not installed)
const stock = useOrderStockButtons(
  'purchase',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);

// Vendor Bills Smart Button (inert when Invoicing is not installed)
const billing = useOrderInvoiceButtons(
  'purchase',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);
const billDialogOpen = ref(false);

// Three-way matching status from the Accounting module (inert when not installed)
const matching = usePurchaseOrderMatchButtons(
  computed(() => order.value?.id),
  computed(() => billing.summary.value),
);

// Number of non-cancelled RFQs in this document's alternative group (null while unknown)
const groupRfqCount = ref<number | null>(null);
watch(
  () => order.value?.alternativeGroupId,
  async (groupId) => {
    groupRfqCount.value = null;
    if (!groupId) return;
    try {
      groupRfqCount.value = (await purchaseApiService.getPriceComparison(groupId)).totalRfqs;
    } catch {
      groupRfqCount.value = null;
    }
  },
  { immediate: true },
);

// Dialogs
const isConfirmDialogOpen = ref(false);
const cancelAlternativesOnConfirm = ref(false);
const isCancelModalOpen = ref(false);
const isDeleteDialogOpen = ref(false);
const isAlternativeDialogOpen = ref(false);
const targetVendorId = ref('');
const alternativeNotes = ref('');

// Permissions
const canUpdate = computed(() => authStore.hasPermission('purchase.update'));
const canConfirm = computed(() => authStore.hasPermission('purchase.confirm'));
const canCancel = computed(() => authStore.hasPermission('purchase.cancel'));
const canApprove = computed(() => authStore.hasPermission('purchase.approve'));
const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canManage = computed(() => authStore.hasPermission('purchase.manage'));

const RECEIPT_LABEL: Record<string, string> = { PENDING: 'Waiting for the goods', PARTIAL: 'Partially received', FULL: 'Received in full' };
const BILLING_LABEL: Record<string, string> = { TO_INVOICE: 'To bill', INVOICED: 'Billed' };

const PO_STEPS = computed(() => [
  { key: 'DRAFT', label: 'RFQ' },
  { key: 'RFQ_SENT', label: 'RFQ sent' },
  // The approval step appears only for orders that needed (or got) approval
  ...(order.value?.status === 'TO_APPROVE' || order.value?.approvedAt ? [{ key: 'TO_APPROVE', label: 'To approve' }] : []),
  { key: 'CONFIRMED', label: 'Purchase order' },
]);
const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

const analytic = useAnalyticAccounts();

onMounted(async () => {
  analytic.load();
  purchaseApiService.getSettings().then((s) => (purchaseSettings.value = s)).catch(() => undefined);
  await loadOrder();
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  }
});

watch(orderId, async (next, prev) => {
  if (next && next !== prev) await loadOrder();
});

async function loadOrder() {
  if (orderId.value) {
    try {
      const res = await purchaseStore.fetchOrderById(orderId.value);
      if (res) {
        workspaceStore.updateTabTitle(`purchase:order-detail:${res.id}`, res.documentNumber);
      }
    } catch {
      // Error surfaced via purchaseStore.error
    }
  }
}

const isRfq = computed(() => {
  return order.value?.status === 'DRAFT' || order.value?.status === 'RFQ_SENT' || order.value?.status === 'TO_APPROVE';
});

const willRequireApproval = computed(() => {
  const o = order.value;
  const s = purchaseSettings.value;
  if (!o || !s || !s.doubleValidation || canApprove.value) return false;
  return Number(o.totalAmount) >= Number(s.doubleValidationAmount);
});

const hasOpenAlternatives = computed(() => Boolean(order.value?.alternativeGroupId) && (groupRfqCount.value ?? 0) > 1);

const headerSubtitle = computed(() =>
  order.value
    ? `${isRfq.value ? 'Request for quotation' : 'Purchase order'} to ${order.value.vendorNameSnapshot}, dated ${formatDate(order.value.orderDate)}`
    : '',
);

const readonlyLines = computed<EditablePurchaseOrderLine[]>(() => {
  if (!order.value?.lines) return [];
  return order.value.lines.map((l) => ({
    id: l.id,
    productId: l.productId,
    productNameSnapshot: l.productNameSnapshot,
    productSkuSnapshot: l.productSkuSnapshot,
    description: l.description || '',
    quantity: Number(l.quantity),
    uomId: l.uomId,
    uomNameSnapshot: l.uomNameSnapshot,
    unitPrice: Number(l.unitPrice),
    discountPercent: Number(l.discountPercent),
    taxCodeId: l.taxCodeId,
    taxName: l.taxName,
    taxAmount: l.taxAmount,
    withholdingTaxCodeId: l.withholdingTaxCodeId ?? null,
    withholdingTaxName: l.withholdingTaxName ?? null,
    withholdingTaxAmount: l.withholdingTaxAmount,
    analyticDistribution: l.analyticDistribution ?? null,
    leadTimeDays: l.leadTimeDays ? Number(l.leadTimeDays) : undefined,
    receivedQuantity: !isRfq.value && l.receivedQuantity !== undefined ? Number(l.receivedQuantity) : undefined,
    billedQuantity: !isRfq.value && l.billedQuantity !== undefined ? Number(l.billedQuantity) : undefined,
    purchasePolicy: l.purchasePolicy,
  }));
});

// Subcontracted lines of this order (inert when Manufacturing is not installed)
const subcontract = useRelatedButtons('manufacturing', 'manufacturing.read', computed(() => (order.value && order.value.status !== 'DRAFT' ? order.value.id : undefined)), (id) => manufacturingApi.getSubcontractRequirements(id), (d, id) =>
  d?.lines.length ? [{ id: `po-subcontract-${id}`, icon: 'mdi-truck-delivery-outline', label: 'Subcontracting', count: d.lines.length, to: `/manufacturing/subcontracting?po=${id}` }] : [],
);

// Related documents; a counted button appears only when there is something behind it (no receipt before confirmation)
const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [
    { id: `po-vendor-${o.vendorId}`, label: 'Vendor', icon: 'mdi-domain', module: 'contacts', permission: 'contacts.read', onClick: openVendorContact },
  ];
  if (o.alternativeGroupId) {
    items.push({
      id: `po-alternatives-${o.alternativeGroupId}`,
      label: 'Alternatives',
      icon: 'mdi-compare-horizontal',
      count: groupRfqCount.value === null ? null : Math.max(groupRfqCount.value - 1, 0),
      onClick: navigateToComparison,
    });
  }
  items.push(...stock.buttons.value, ...subcontract.value, ...billing.buttons.value, ...matching.value);
  return items;
});

const vendorOptions = computed(() => {
  return contactsStore.contacts
    .filter((c) => c.isVendor && c.id !== order.value?.vendorId)
    .map((c) => ({
      id: c.id,
      name: c.name,
      displayName: c.email ? `${c.name} (${c.email})` : c.name,
    }));
});

function formatMoney(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  const curr = (order.value?.currencyCode || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: curr,
      maximumFractionDigits: curr === 'IDR' ? 0 : 2,
    }).format(num);
  } catch {
    return `${curr} ${num.toLocaleString('id-ID')}`;
  }
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

const openPurchase = useTabNavigation('purchase');
const openContacts = useTabNavigation('contacts');

function navigateToEdit() {
  if (!order.value) return;
  openPurchase(`/purchase/orders/${order.value.id}/edit`, `Edit ${order.value.documentNumber}`, 'mdi-pencil', 'order-edit', order.value.id);
}

function openVendorContact() {
  if (!order.value?.vendorId) return;
  openContacts(`/contacts/${order.value.vendorId}`, order.value.vendorNameSnapshot, 'mdi-card-account-phone-outline', 'contact-detail', order.value.vendorId);
}

async function handleMarkAsSent() {
  if (!order.value) return;
  try {
    await purchaseStore.markAsSent(order.value.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

async function handleApproveOrder() {
  if (!order.value) return;
  try {
    await purchaseStore.approveOrder(order.value.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

function openConfirmDialog() {
  cancelAlternativesOnConfirm.value = false;
  isConfirmDialogOpen.value = true;
}

async function handleConfirmOrder() {
  if (!order.value) return;
  try {
    await purchaseStore.confirmOrder(order.value.id, {
      cancelAlternatives: hasOpenAlternatives.value && cancelAlternativesOnConfirm.value,
    });
    isConfirmDialogOpen.value = false;
    if (order.value?.alternativeGroupId) {
      purchaseApiService
        .getPriceComparison(order.value.alternativeGroupId)
        .then((g) => (groupRfqCount.value = g.totalRfqs))
        .catch(() => undefined);
    }
  } catch {
    isConfirmDialogOpen.value = false;
  }
}

async function handleLockOrder() {
  if (!order.value) return;
  try {
    await purchaseStore.lockOrder(order.value.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

async function handleUnlockOrder() {
  if (!order.value) return;
  try {
    await purchaseStore.unlockOrder(order.value.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

async function handleResetToDraft() {
  if (!order.value) return;
  try {
    await purchaseStore.resetToDraft(order.value.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

async function handleDuplicateOrder() {
  if (!order.value) return;
  try {
    const copy = await purchaseStore.duplicateOrder(order.value.id);
    openPurchase(`/purchase/orders/${copy.id}`, copy.documentNumber, 'mdi-file-document-outline', 'order-detail', copy.id);
  } catch {
    // Error displayed in purchaseStore.error
  }
}

async function handleDeleteOrder() {
  if (!order.value) return;
  try {
    await purchaseStore.deleteOrder(order.value.id);
    isDeleteDialogOpen.value = false;
    router.push('/purchase/rfqs');
  } catch {
    isDeleteDialogOpen.value = false;
  }
}

function handleOpenCancel() {
  isCancelModalOpen.value = true;
}

async function handleConfirmCancel(reason: string) {
  if (!order.value) return;
  try {
    await purchaseStore.cancelOrder(order.value.id, reason);
    isCancelModalOpen.value = false;
  } catch {
    isCancelModalOpen.value = false;
  }
}

function handleOpenAlternative() {
  targetVendorId.value = '';
  alternativeNotes.value = '';
  isAlternativeDialogOpen.value = true;
}

async function handleCreateAlternative() {
  if (!order.value || !targetVendorId.value) return;
  try {
    const newAlt = await purchaseStore.createAlternative({
      sourceRfqId: order.value.id,
      targetVendorId: targetVendorId.value,
      notes: alternativeNotes.value.trim() || undefined,
    });
    isAlternativeDialogOpen.value = false;
    openPurchase(`/purchase/orders/${newAlt.id}`, newAlt.documentNumber, 'mdi-file-document-outline', 'order-detail', newAlt.id);
  } catch {
    // Handled in store
  }
}

function navigateToComparison() {
  const groupId = order.value?.alternativeGroupId;
  if (!groupId) return;
  openPurchase(`/purchase/comparison/${groupId}`, 'Compare Vendor Prices', 'mdi-compare-horizontal', 'comparison', groupId);
}

function printDocumentPdf() {
  if (!order.value) return;
  const url = purchaseApiService.getPdfDownloadUrl(
    order.value.id,
    isRfq.value ? 'rfq' : 'po',
  );
  window.open(url, '_blank', 'noopener');
}

/** The next step of the workflow is the filled button: send a draft, confirm a sent RFQ, bill a confirmed order. */
const actions = computed<RecordAction[]>(() => {
  const o = order.value;
  if (!o) return [];
  const list: RecordAction[] = [];
  if (canUpdate.value && o.status === 'DRAFT') {
    list.push({ id: 'sent', label: 'Mark as sent', icon: 'mdi-send-outline', primary: true, loading: purchaseStore.isLoading, onClick: handleMarkAsSent });
  }
  if (canApprove.value && o.status === 'TO_APPROVE') {
    list.push({ id: 'approve', label: 'Approve order', icon: 'mdi-shield-check-outline', primary: true, loading: purchaseStore.isLoading, onClick: handleApproveOrder });
  }
  if (canConfirm.value && (o.status === 'DRAFT' || o.status === 'RFQ_SENT')) {
    list.push({ id: 'confirm', label: 'Confirm order', icon: 'mdi-check-decagram-outline', primary: o.status === 'RFQ_SENT', onClick: openConfirmDialog });
  }
  if (billing.canInvoice.value) {
    list.push({ id: 'bill', label: 'Create bill', icon: 'mdi-file-document-plus-outline', primary: true, onClick: () => (billDialogOpen.value = true) });
  }
  if (stock.canGenerate.value) {
    list.push({ id: 'receipt', label: 'Create receipt', icon: 'mdi-tray-arrow-down', loading: stock.generating.value, onClick: stock.generate });
  }
  if (canUpdate.value && o.status === 'CANCELLED') {
    list.push({ id: 'reset-draft', label: 'Set to draft', icon: 'mdi-restore', primary: true, loading: purchaseStore.isLoading, onClick: handleResetToDraft });
  }
  if (canCreate.value && isRfq.value) {
    list.push({ id: 'alternative', label: 'Create alternative', icon: 'mdi-compare-horizontal', onClick: handleOpenAlternative });
  }
  if (canUpdate.value && !o.isLocked && (o.status === 'DRAFT' || o.status === 'RFQ_SENT' || o.status === 'CONFIRMED')) {
    list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: navigateToEdit });
  }
  if (canUpdate.value && o.status === 'CONFIRMED' && !o.isLocked) {
    list.push({ id: 'lock', label: 'Lock', icon: 'mdi-lock-outline', secondary: true, loading: purchaseStore.isLoading, onClick: handleLockOrder });
  }
  if (canManage.value && o.status === 'CONFIRMED' && o.isLocked) {
    list.push({ id: 'unlock', label: 'Unlock', icon: 'mdi-lock-open-outline', secondary: true, loading: purchaseStore.isLoading, onClick: handleUnlockOrder });
  }
  if (canCreate.value) {
    list.push({ id: 'duplicate', label: 'Duplicate', icon: 'mdi-content-copy', secondary: true, loading: purchaseStore.isLoading, onClick: handleDuplicateOrder });
  }
  list.push({ id: 'pdf', label: isRfq.value ? 'Print RFQ (PDF)' : 'Print order (PDF)', icon: 'mdi-printer-outline', secondary: true, onClick: printDocumentPdf });
  if (canCancel.value && o.status !== 'CANCELLED' && !o.isLocked) {
    list.push({ id: 'cancel', label: 'Cancel', icon: 'mdi-cancel', danger: true, onClick: handleOpenCancel });
  }
  if (canCancel.value && (o.status === 'DRAFT' || o.status === 'CANCELLED')) {
    list.push({ id: 'delete', label: 'Delete', icon: 'mdi-delete-outline', secondary: true, danger: true, onClick: () => (isDeleteDialogOpen.value = true) });
  }
  return list;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="purchaseStore.isLoading && !order" :rows="5" :columns="4" />
    <EmptyState
      v-else-if="!order && purchaseStore.error"
      icon="mdi-alert-circle-outline"
      title="The document could not be loaded"
      :description="purchaseStore.error"
    />

    <template v-else-if="order">
      <RecordHeader
        :title="order.documentNumber"
        :subtitle="headerSubtitle"
        :status="order.status === 'CANCELLED' ? CANCELLED_TONE : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="order.status === 'CANCELLED' ? [] : PO_STEPS"
        :current-step="order.status"
      />

      <v-alert v-if="order.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">
        This purchase document was cancelled{{ order.cancelReason ? `: ${order.cancelReason}` : '.' }}
      </v-alert>
      <v-alert v-if="order.isLocked" type="info" variant="tonal" density="compact" icon="mdi-lock-outline" class="mb-4">
        This purchase order is locked. Editing and cancellation are disabled until a purchase manager unlocks it.
      </v-alert>
      <v-alert v-if="order.status === 'TO_APPROVE'" type="warning" variant="tonal" density="compact" class="mb-4">
        This order is above the approval limit and waits for a purchase approver{{ canApprove ? '. You can approve it.' : '.' }}
      </v-alert>
      <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>
      <v-alert v-if="stock.error.value" type="warning" variant="tonal" density="compact" class="mb-4">{{ stock.error.value }}</v-alert>

      <div class="wp-card">
        <section class="wp-doc-section" aria-label="Document information">
          <dl class="wp-facts">
            <div>
              <dt>Vendor</dt>
              <dd>
                <button v-if="order.vendorId" type="button" class="link-btn" @click="openVendorContact">{{ order.vendorNameSnapshot }}</button>
                <template v-else>{{ order.vendorNameSnapshot }}</template>
              </dd>
            </div>
            <div v-if="order.vendorAddressSnapshot" class="span-2"><dt>Address</dt><dd class="pre">{{ order.vendorAddressSnapshot }}</dd></div>
            <div v-if="order.vendorPhoneSnapshot"><dt>Phone</dt><dd>{{ order.vendorPhoneSnapshot }}</dd></div>
            <div v-if="order.vendorEmailSnapshot"><dt>Email</dt><dd>{{ order.vendorEmailSnapshot }}</dd></div>
            <div><dt>Vendor reference</dt><dd>{{ order.vendorReference || '—' }}</dd></div>
            <div><dt>Document date</dt><dd>{{ formatDate(order.orderDate) }}</dd></div>
            <div><dt>Expected arrival</dt><dd>{{ formatDate(order.expectedArrivalDate) }}</dd></div>
            <div v-if="order.warehouseName"><dt>Deliver to</dt><dd>{{ order.warehouseName }}</dd></div>
            <div v-if="order.paymentTermName"><dt>Payment terms</dt><dd>{{ order.paymentTermName }}</dd></div>
            <div v-if="order.status === 'CONFIRMED' && order.receiptStatus !== 'NOTHING'"><dt>Receipt</dt><dd>{{ RECEIPT_LABEL[order.receiptStatus] }}</dd></div>
            <div v-if="order.status === 'CONFIRMED' && order.invoiceStatus !== 'NOTHING'"><dt>Billing</dt><dd>{{ BILLING_LABEL[order.invoiceStatus] }}</dd></div>
            <div><dt>Currency</dt><dd>{{ order.currencyCode }}</dd></div>
            <div><dt>Created by</dt><dd>{{ order.creatorName || 'System' }}</dd></div>
            <div v-if="order.confirmedAt"><dt>Confirmed</dt><dd>{{ formatDate(order.confirmedAt) }}</dd></div>
            <div v-if="order.cancelledAt"><dt>Cancelled</dt><dd>{{ formatDate(order.cancelledAt) }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section" aria-labelledby="po-lines">
          <h2 id="po-lines" class="wp-doc-section-title">Products and services</h2>
          <PurchaseOrderLines
            :model-value="readonlyLines"
            :currency-code="order.currencyCode"
            :analytic-accounts="analytic.accounts.value"
            readonly
          />
          <dl class="doc-totals">
            <div><dt>Subtotal</dt><dd>{{ formatMoney(order.subtotal) }}</dd></div>
            <div v-if="Number(order.discountTotal) > 0"><dt>Discount</dt><dd>− {{ formatMoney(order.discountTotal) }}</dd></div>
            <template v-if="Number(order.taxTotal) || Number(order.withholdingTaxTotal)">
              <div><dt>Untaxed amount</dt><dd>{{ formatMoney(order.untaxedTotal) }}</dd></div>
            </template>
            <div v-if="Number(order.taxTotal)"><dt>Input VAT (PPN)</dt><dd>{{ formatMoney(order.taxTotal) }}</dd></div>
            <div v-if="Number(order.withholdingTaxTotal)"><dt>Withholding tax (PPh)</dt><dd>− {{ formatMoney(order.withholdingTaxTotal) }}</dd></div>
            <div class="grand"><dt>Total</dt><dd>{{ formatMoney(order.totalAmount) }}</dd></div>
          </dl>
        </section>

        <section v-if="order.notes || order.termsAndConditions" class="wp-doc-section" aria-labelledby="po-notes">
          <h2 id="po-notes" class="wp-doc-section-title">Notes and terms</h2>
          <div class="notes-grid">
            <div v-if="order.notes" class="info-group">
              <span class="info-label">Notes</span>
              <p class="info-value pre mb-0">{{ order.notes }}</p>
            </div>
            <div v-if="order.termsAndConditions" class="info-group">
              <span class="info-label">Terms and conditions</span>
              <p class="info-value pre mb-0">{{ order.termsAndConditions }}</p>
            </div>
          </div>
        </section>
      </div>

      <RecordChatter
        document-type="PURCHASE_ORDER"
        :document-id="order.id"
        :document-number="order.documentNumber"
        class="mt-4"
      />

      <CreateOrderInvoiceDialog
        v-model="billDialogOpen"
        kind="purchase"
        :order-id="order.id"
        :order-total="String(order.totalAmount)"
        @created="async () => { await billing.refresh(); await loadOrder(); }"
      />

      <v-dialog v-model="isConfirmDialogOpen" max-width="480" persistent>
        <v-card>
          <v-card-title class="dialog-title">
            {{ willRequireApproval ? 'Submit order for approval?' : 'Confirm this purchase order?' }}
          </v-card-title>
          <v-card-text>
            <p class="wp-hint mb-3">
              {{
                willRequireApproval
                  ? 'This order meets or exceeds the approval threshold and will be placed in "To approve" for a purchase approver.'
                  : 'This RFQ becomes a binding purchase order for the goods ordered from the vendor.'
              }}
            </p>
            <v-checkbox
              v-if="hasOpenAlternatives && !willRequireApproval"
              v-model="cancelAlternativesOnConfirm"
              label="Cancel the other open alternative RFQs in this group"
              density="compact"
              hide-details
            />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" :disabled="purchaseStore.isLoading" @click="isConfirmDialogOpen = false">Cancel</v-btn>
            <v-btn color="primary" variant="flat" class="text-none" :loading="purchaseStore.isLoading" @click="handleConfirmOrder">
              {{ willRequireApproval ? 'Submit for approval' : 'Confirm order' }}
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <ConfirmDialog
        v-model="isDeleteDialogOpen"
        title="Delete purchase document?"
        :message="`Document ${order.documentNumber} will be permanently deleted.`"
        confirm-text="Delete"
        color="error"
        icon="mdi-delete-outline"
        :loading="purchaseStore.isLoading"
        @confirm="handleDeleteOrder"
      />

      <CancelPurchaseOrderModal
        v-model="isCancelModalOpen"
        :document-number="order.documentNumber"
        :is-loading="purchaseStore.isLoading"
        @confirm="handleConfirmCancel"
      />

      <v-dialog v-model="isAlternativeDialogOpen" max-width="500" persistent>
        <v-card>
          <v-card-title class="dialog-title">Create alternative RFQ</v-card-title>
          <v-card-text>
            <p class="wp-hint mb-4">
              The lines of {{ order.documentNumber }} are copied to a new draft RFQ for another vendor, so the prices can be compared.
            </p>
            <v-autocomplete
              v-model="targetVendorId"
              :items="vendorOptions"
              item-title="displayName"
              item-value="id"
              label="Alternative vendor *"
              variant="outlined"
              density="comfortable"
              class="mb-2"
            />
            <v-textarea
              v-model="alternativeNotes"
              label="Notes"
              rows="2"
              auto-grow
              variant="outlined"
              density="comfortable"
              hide-details
            />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="isAlternativeDialogOpen = false">Discard</v-btn>
            <v-btn
              color="primary"
              variant="flat"
              class="text-none"
              :disabled="!targetVendorId"
              :loading="purchaseStore.isLoading"
              @click="handleCreateAlternative"
            >
              Create alternative draft
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
.span-2 {
  grid-column: span 2;
}

@media (max-width: 600px) {
  .span-2 {
    grid-column: auto;
  }
}

.pre {
  white-space: pre-line;
}

.notes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 24px;
}

.dialog-title {
  font-size: var(--erp-fs-section);
  font-weight: 600;
  padding: 20px 24px 8px;
}

.doc-totals {
  margin: 16px 0 0 auto;
  max-width: 360px;
}

.doc-totals div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.doc-totals dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.doc-totals .grand {
  border-top: 1px solid var(--erp-divider);
  padding-top: 8px;
  font-size: 14px;
  font-weight: 700;
}

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>
