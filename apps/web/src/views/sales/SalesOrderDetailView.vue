<script setup lang="ts">
import { useAnalyticAccounts } from '@/composables/useAnalyticAccounts';
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import CancelOrderModal from './CancelOrderModal.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { garmentApi } from '@/features/garment/garment.service';
import { salesApiService } from '@/features/sales/api/sales.service';
import CreateOrderInvoiceDialog from '@/features/invoicing/components/CreateOrderInvoiceDialog.vue';
import RecordChatter from '@/components/common/RecordChatter.vue';

const route = useRoute();
const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => salesStore.currentOrder);

// Active Tab
const activeTab = ref<'lines' | 'other' | 'notes'>('lines');

// Delivery Smart Button (inert when Inventory is not installed)
const stock = useOrderStockButtons(
  'sales',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);

// Invoices / Down Payments Smart Buttons (inert when Invoicing is not installed)
const billing = useOrderInvoiceButtons(
  'sales',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);
const invoiceDialogOpen = ref(false);
// Garment production for this order (inert when Garment is not installed)
const garment = useRelatedButtons('garment', 'garment.read', computed(() => order.value?.id), (id) => garmentApi.forSalesOrder(id), (d, id) => [
  { id: `so-wo-${id}`, icon: 'mdi-factory', label: 'Work Orders', count: d?.workOrderCount ?? null, to: { path: '/garment/work-orders', query: { salesOrderId: id } } },
  ...(d?.model ? [{ id: `so-model-${id}`, icon: 'mdi-tshirt-crew-outline', label: 'Garment Model', count: d.model.name, to: `/garment/models/${d.model.id}` }] : []),
]);
// Related documents; a button appears only when the document exists (no delivery before the order is confirmed)
const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [...stock.buttons.value, ...billing.buttons.value, ...garment.value];
  if (o.opportunityId) {
    items.push({ id: `so-opp-${o.opportunityId}`, icon: 'mdi-handshake-outline', label: 'Opportunity', module: 'crm', permission: 'crm.read', onClick: openOpportunity });
  }
  return items;
});

// Dialogs
const isConfirmDialogOpen = ref(false);
const isCancelModalOpen = ref(false);
const isEmailDialogOpen = ref(false);
const isWhatsAppDialogOpen = ref(false);
const isSetToQuotationDialogOpen = ref(false);

// Outbound Email state
const emailRecipient = ref('');
const emailRecipientName = ref('');
const emailSubject = ref('');
const emailBody = ref('');
const emailAttachPdf = ref(true);
const isSendingEmail = ref(false);
const emailError = ref<string | null>(null);

// WhatsApp state
const waRecipientPhone = ref('');
const waMessage = ref('');
const waShareUrl = ref('');
const isLoadingWhatsApp = ref(false);
const isCopiedWhatsApp = ref(false);

// Set to quotation state
const isSettingToQuotation = ref(false);

// Permissions
const canUpdate = computed(() => authStore.hasPermission('sales.update'));
const canConfirm = computed(() => authStore.hasPermission('sales.confirm'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));
const canManage = computed(() => authStore.hasPermission('sales.manage'));

const analytic = useAnalyticAccounts();

onMounted(async () => {
  analytic.load();
  await loadOrder();
});

async function loadOrder() {
  if (orderId.value) {
    const res = await salesStore.fetchOrderById(orderId.value);
    if (res) workspaceStore.updateTabTitle(`sales:order-detail:${res.id}`, res.documentNumber);
  }
}

const readonlyLines = computed<EditableOrderLine[]>(() => {
  if (!order.value?.lines) return [];
  return order.value.lines.map((l) => ({
    id: l.id,
    lineType: l.lineType || 'PRODUCT',
    isOptional: Boolean(l.isOptional),
    productId: l.productId,
    productNameSnapshot: l.productNameSnapshot,
    productSkuSnapshot: l.productSkuSnapshot,
    description: l.description || '',
    quantity: Number(l.quantity),
    uomId: l.uomId || '',
    uomNameSnapshot: l.uomNameSnapshot,
    unitPrice: Number(l.unitPrice),
    discountPercent: Number(l.discountPercent),
    costPrice: l.costPrice !== undefined && l.costPrice !== null ? Number(l.costPrice) : undefined,
    margin: l.margin !== undefined && l.margin !== null ? Number(l.margin) : undefined,
    marginPercent: l.marginPercent !== undefined && l.marginPercent !== null ? Number(l.marginPercent) : undefined,
    taxCodeId: l.taxCodeId,
    taxName: l.taxName,
    taxAmount: l.taxAmount,
    analyticDistribution: l.analyticDistribution ?? null,
  }));
});

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatDateTime(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const openSales = useTabNavigation('sales');
const openContacts = useTabNavigation('contacts');
const openCrm = useTabNavigation('crm');

function navigateToEdit() {
  if (!order.value) return;
  openSales(`/sales/orders/${order.value.id}/edit`, `Edit ${order.value.documentNumber}`, 'mdi-file-edit-outline', 'order-edit', order.value.id);
}

function openCustomerContact() {
  if (!order.value?.customerId) return;
  openContacts(`/contacts/${order.value.customerId}`, order.value.customerName, 'mdi-card-account-phone-outline', 'contact-detail', order.value.customerId);
}

function openOpportunity() {
  if (!order.value?.opportunityId) return;
  const title = order.value.opportunityTitle || order.value.opportunity?.title || 'Opportunity';
  openCrm(`/crm/opportunities/${order.value.opportunityId}`, title, 'mdi-handshake-outline', 'opportunity-detail', order.value.opportunityId);
}

async function handleMarkAsSent() {
  if (!order.value) return;
  await salesStore.markAsSent(order.value.id);
  await loadOrder();
}

function promptConfirmOrder() {
  isConfirmDialogOpen.value = true;
}

async function executeConfirmOrder() {
  if (!order.value) return;
  await salesStore.confirmOrder(order.value.id);
  isConfirmDialogOpen.value = false;
  await loadOrder();
}

function promptCancelOrder() {
  isCancelModalOpen.value = true;
}

async function executeCancelOrder(reason: string) {
  if (!order.value) return;
  await salesStore.cancelOrder(order.value.id, reason);
  isCancelModalOpen.value = false;
  await loadOrder();
}

function openSendEmailDialog() {
  if (!order.value) return;
  emailRecipient.value = order.value.customerEmailSnapshot || '';
  emailRecipientName.value = order.value.customerName || '';
  emailSubject.value = `${isQuotation.value ? 'Quotation' : 'Sales Order'} - ${order.value.documentNumber}`;
  emailBody.value = `Kepada Yth. Bapak/Ibu ${order.value.customerName},\n\nTerlampir kami sampaikan dokumen ${isQuotation.value ? 'penawaran harga' : 'pesanan penjualan'} nomor ${order.value.documentNumber}.\n\nSilakan tinjau rincian dokumen terlampir. Jika ada pertanyaan, jangan ragu untuk menghubungi kami.\n\nTerima kasih atas kerja sama Anda.\n\nSalam hormat,\nTim Penjualan`;
  emailAttachPdf.value = true;
  emailError.value = null;
  isEmailDialogOpen.value = true;
}

async function executeSendEmail() {
  if (!order.value) return;
  if (!emailRecipient.value.trim()) {
    emailError.value = 'Recipient email address is required.';
    return;
  }
  isSendingEmail.value = true;
  emailError.value = null;
  try {
    await salesApiService.sendOrderEmail(order.value.id, {
      recipientEmail: emailRecipient.value.trim(),
      recipientName: emailRecipientName.value.trim() || undefined,
      subject: emailSubject.value.trim(),
      bodyText: emailBody.value,
      attachPdf: emailAttachPdf.value,
    });
    isEmailDialogOpen.value = false;
    await loadOrder();
  } catch (err: any) {
    emailError.value = err.message || 'Failed to send email.';
  } finally {
    isSendingEmail.value = false;
  }
}

async function openWhatsAppDialog() {
  if (!order.value) return;
  isLoadingWhatsApp.value = true;
  isCopiedWhatsApp.value = false;
  isWhatsAppDialogOpen.value = true;
  try {
    const res = await salesApiService.getWhatsAppShare(order.value.id);
    waRecipientPhone.value = res.recipientPhone || order.value.customerPhoneSnapshot || '';
    waMessage.value = res.message;
    waShareUrl.value = res.shareUrl;
  } catch (err: any) {
    console.error('Failed to get WhatsApp share data:', err);
  } finally {
    isLoadingWhatsApp.value = false;
  }
}

function openWhatsAppShareUrl() {
  if (waShareUrl.value) {
    window.open(waShareUrl.value, '_blank', 'noopener');
  }
}

function copyWhatsAppMessage() {
  if (waMessage.value) {
    navigator.clipboard.writeText(waMessage.value);
    isCopiedWhatsApp.value = true;
    setTimeout(() => {
      isCopiedWhatsApp.value = false;
    }, 2000);
  }
}

function printDocumentPdf() {
  if (!order.value) return;
  const url = salesApiService.getPdfDownloadUrl(
    order.value.id,
    isQuotation.value ? 'quotation' : 'order',
  );
  window.open(url, '_blank', 'noopener');
}

async function executeLockOrder() {
  if (!order.value) return;
  salesStore.error = null;
  try {
    await salesApiService.lockOrder(order.value.id);
    await loadOrder();
  } catch (err: any) {
    salesStore.error = err?.message || 'Failed to lock order.';
  }
}

async function executeUnlockOrder() {
  if (!order.value) return;
  salesStore.error = null;
  try {
    await salesApiService.unlockOrder(order.value.id);
    await loadOrder();
  } catch (err: any) {
    salesStore.error = err?.message || 'Failed to unlock order.';
  }
}

function promptSetToQuotation() {
  isSetToQuotationDialogOpen.value = true;
}

async function executeSetToQuotation() {
  if (!order.value) return;
  isSettingToQuotation.value = true;
  try {
    await salesApiService.setToQuotation(order.value.id);
    isSetToQuotationDialogOpen.value = false;
    await loadOrder();
  } catch (err: any) {
    console.error('Failed to set order to quotation:', err);
    salesStore.error = err.message || 'Failed to revert order to quotation';
  } finally {
    isSettingToQuotation.value = false;
  }
}


// Subscription Actions (Phase 18.6)
const isSubConfirmOpen = ref(false);
const subConfirmTitle = ref('');
const subConfirmMessage = ref('');
const subConfirmAction = ref<() => Promise<void>>(() => Promise.resolve());
const isSubCloseDialogOpen = ref(false);
const subCloseReasonId = ref('');
const subCloseReasonDetail = ref('');
const subCloseReasons = ref<any[]>([]);

function handleGenerateSubInvoice() {
  if (!order.value) return;
  subConfirmTitle.value = 'Generate Next Cycle Invoice';
  subConfirmMessage.value = 'Generate customer draft invoice for contract ' + order.value.documentNumber + ' and advance next invoice date?';
  subConfirmAction.value = async () => {
    await salesApiService.generateSubscriptionInvoice(order.value!.id);
    await loadOrder();
  };
  isSubConfirmOpen.value = true;
}

function handlePauseSub() {
  if (!order.value) return;
  subConfirmTitle.value = 'Pause Subscription';
  subConfirmMessage.value = 'Pause recurring contract ' + order.value.documentNumber + '? Automated invoicing will be stopped.';
  subConfirmAction.value = async () => {
    await salesApiService.pauseSubscription(order.value!.id);
    await loadOrder();
  };
  isSubConfirmOpen.value = true;
}

function handleResumeSub() {
  if (!order.value) return;
  subConfirmTitle.value = 'Resume Subscription';
  subConfirmMessage.value = 'Resume subscription ' + order.value.documentNumber + '? Recurring billing will reactivate.';
  subConfirmAction.value = async () => {
    await salesApiService.resumeSubscription(order.value!.id);
    await loadOrder();
  };
  isSubConfirmOpen.value = true;
}

async function handleCloseSub() {
  if (!order.value) return;
  const reasons = await salesApiService.getSubscriptionCloseReasons();
  subCloseReasons.value = reasons.filter((r) => r.isActive);
  if (subCloseReasons.value.length > 0) {
    subCloseReasonId.value = subCloseReasons.value[0].id;
  }
  subCloseReasonDetail.value = '';
  isSubCloseDialogOpen.value = true;
}

async function executeSubClose() {
  if (!order.value || !subCloseReasonId.value) return;
  await salesApiService.closeSubscription(order.value.id, {
    closeReasonId: subCloseReasonId.value,
    closeReasonDetail: subCloseReasonDetail.value.trim() || undefined,
  });
  isSubCloseDialogOpen.value = false;
  await loadOrder();
}

function handleRenewSub() {
  if (!order.value) return;
  subConfirmTitle.value = 'Renew Subscription';
  subConfirmMessage.value = 'Create renewal quotation from parent contract ' + order.value.documentNumber + '?';
  subConfirmAction.value = async () => {
    const res = await salesApiService.renewSubscription(order.value!.id);
    if (res?.id) {
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'sales-order-detail',
        recordId: res.id,
        title: res.documentNumber,
        path: '/sales/orders/' + res.id,
      });
      router.push('/sales/orders/' + res.id);
    }
  };
  isSubConfirmOpen.value = true;
}

const isQuotation = computed(() => order.value?.status === 'DRAFT' || order.value?.status === 'SENT');
const headerSubtitle = computed(() =>
  order.value ? `${isQuotation.value ? 'Quotation' : 'Sales order'} for ${order.value.customerName}` : '',
);

const SO_STEPS = [
  { key: 'DRAFT', label: 'Quotation' },
  { key: 'SENT', label: 'Quotation sent' },
  { key: 'CONFIRMED', label: 'Sales order' },
];
const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

/** The next step of the workflow is the filled button: send a draft, confirm a sent quotation, invoice an order. */
const actions = computed<RecordAction[]>(() => {
  const o = order.value;
  if (!o) return [];
  const list: RecordAction[] = [];

  // Outbound Email (Phase 18.2)
  if (o.status !== 'CANCELLED') {
    list.push({
      id: 'email',
      label: 'Send by email',
      icon: 'mdi-email-outline',
      onClick: openSendEmailDialog,
    });
  }

  // WhatsApp Share (Phase 18.2)
  if (o.status !== 'CANCELLED') {
    list.push({
      id: 'whatsapp',
      label: 'Share via WhatsApp',
      icon: 'mdi-whatsapp',
      onClick: openWhatsAppDialog,
    });
  }

  if (canUpdate.value && o.status === 'DRAFT') {
    list.push({ id: 'sent', label: 'Mark as sent', icon: 'mdi-send-outline', primary: true, loading: salesStore.isLoading, onClick: handleMarkAsSent });
  }
  if (canConfirm.value && isQuotation.value) {
    list.push({ id: 'confirm', label: 'Confirm', icon: 'mdi-check-decagram-outline', primary: o.status === 'SENT', onClick: promptConfirmOrder });
  }
  if (billing.canInvoice.value) list.push({ id: 'invoice', label: 'Create invoice', icon: 'mdi-receipt-text-plus-outline', primary: true, onClick: () => (invoiceDialogOpen.value = true) });
  if (stock.canGenerate.value) {
    list.push({ id: 'delivery', label: 'Create delivery', icon: 'mdi-truck-delivery-outline', loading: stock.generating.value, onClick: stock.generate });
  }

  // Print PDF (Odoo 19 Print -> Quotation / Order)
  list.push({
    id: 'pdf',
    label: isQuotation.value ? 'Print quotation (PDF)' : 'Print order (PDF)',
    icon: 'mdi-printer-outline',
    secondary: true,
    onClick: printDocumentPdf,
  });

  // Lock / Unlock (Odoo 19: Lock uses sales.update, Unlock requires sales.manage)
  if (o.status === 'CONFIRMED') {
    if (o.isLocked && canManage.value) {
      list.push({ id: 'unlock', label: 'Unlock', icon: 'mdi-lock-open-variant-outline', secondary: true, onClick: executeUnlockOrder });
    } else if (!o.isLocked && canUpdate.value) {
      list.push({ id: 'lock', label: 'Lock', icon: 'mdi-lock-outline', secondary: true, onClick: executeLockOrder });
    }
  }

  // Set to Quotation (Phase 18.2) - Moved to More dropdown
  if (canUpdate.value && (o.status === 'CONFIRMED' || o.status === 'CANCELLED')) {
    list.push({ id: 'set-to-quotation', label: 'Set to quotation', icon: 'mdi-undo-variant', secondary: true, onClick: promptSetToQuotation });
  }

  // Edit (only when not locked); a confirmed order can still change its lines, a subscription cannot
  if (canUpdate.value && (isQuotation.value || (o.status === 'CONFIRMED' && !o.isSubscription)) && !o.isLocked) {
    list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: navigateToEdit });
  }

  if (canCancel.value && o.status !== 'CANCELLED' && !o.isLocked) {
    list.push({ id: 'cancel', label: 'Cancel order', icon: 'mdi-cancel', danger: true, onClick: promptCancelOrder });
  }
  return list;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="salesStore.isLoading && !order" :rows="5" :columns="4" />
    <EmptyState
      v-else-if="!order && salesStore.error"
      icon="mdi-alert-circle-outline"
      title="The document could not be loaded"
      :description="salesStore.error"
    />

    <template v-else-if="order">
      <RecordHeader
        :title="order.documentNumber"
        :subtitle="headerSubtitle"
        :status="order.status === 'CANCELLED' ? CANCELLED_TONE : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="order.status === 'CANCELLED' ? [] : SO_STEPS"
        :current-step="order.status"
      />

      <v-alert v-if="order.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">
        This document was cancelled{{ order.cancelReason ? `: ${order.cancelReason}` : '.' }}
      </v-alert>
      <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>
      <v-alert v-if="stock.error.value" type="warning" variant="tonal" density="compact" class="mb-4">{{ stock.error.value }}</v-alert>


      <!-- Subscription Banner (Phase 18.6) -->
      <div v-if="order.isSubscription" class="subscription-banner mb-4">
        <div class="sub-banner-left">
          <v-icon icon="mdi-autorenew" color="primary" class="mr-3" size="28" />
          <div>
            <div class="sub-banner-title">
              Recurring Subscription Contract
              <span class="sub-plan-badge ml-2">{{ order.subscriptionPlan?.name || order.subscriptionPlanName || 'Plan' }}</span>
              <span class="sub-state-badge ml-1" :class="'sub-state-' + (order.subscriptionState || 'draft').toLowerCase()">
                {{ order.subscriptionState || 'DRAFT' }}
              </span>
            </div>
            <div class="sub-banner-meta">
              <span>MRR: <strong class="wp-num">{{ formatIdr(order.recurringMonthly) }}</strong></span>
              <span class="dot-sep">•</span>
              <span>Next Invoice: <strong class="wp-num">{{ formatDate(order.nextInvoiceDate) }}</strong></span>
              <template v-if="order.subscriptionParentId">
                <span class="dot-sep">•</span>
                <span>Renewed contract</span>
              </template>
              <template v-if="order.closeReasonName">
                <span class="dot-sep">•</span>
                <span>Close Reason: <strong>{{ order.closeReasonName }}</strong></span>
              </template>
            </div>
          </div>
        </div>
        <div class="sub-banner-actions">
          <v-btn
            v-if="order.subscriptionState === 'IN_PROGRESS'"
            size="small"
            color="primary"
            variant="flat"
            class="text-none mr-2"
            prepend-icon="mdi-receipt-text-plus-outline"
            @click="handleGenerateSubInvoice"
          >
            Invoice Now
          </v-btn>
          <v-btn
            v-if="order.subscriptionState === 'IN_PROGRESS'"
            size="small"
            variant="outlined"
            class="text-none mr-2"
            prepend-icon="mdi-pause"
            @click="handlePauseSub"
          >
            Pause
          </v-btn>
          <v-btn
            v-if="order.subscriptionState === 'PAUSED'"
            size="small"
            color="primary"
            variant="flat"
            class="text-none mr-2"
            prepend-icon="mdi-play"
            @click="handleResumeSub"
          >
            Resume
          </v-btn>
          <v-btn
            v-if="order.subscriptionState === 'IN_PROGRESS' || order.subscriptionState === 'PAUSED'"
            size="small"
            color="error"
            variant="outlined"
            class="text-none mr-2"
            prepend-icon="mdi-close-circle-outline"
            @click="handleCloseSub"
          >
            Close Contract
          </v-btn>
          <v-btn
            v-if="order.subscriptionState === 'CLOSED'"
            size="small"
            color="primary"
            variant="flat"
            class="text-none"
            prepend-icon="mdi-autorenew"
            @click="handleRenewSub"
          >
            Renew Contract
          </v-btn>
        </div>
      </div>
      <div class="wp-card">
        <!-- Top Facts Section -->
        <section class="wp-doc-section" aria-label="Document information">
          <dl class="wp-facts">
            <div>
              <dt>Customer</dt>
              <dd>
                <button v-if="order.customerId" type="button" class="link link-btn" @click="openCustomerContact">{{ order.customerName }}</button>
                <template v-else>{{ order.customerName }}</template>
              </dd>
            </div>
            <div><dt>Email</dt><dd>{{ order.customerEmailSnapshot || '—' }}</dd></div>
            <div><dt>Phone</dt><dd>{{ order.customerPhoneSnapshot || '—' }}</dd></div>
            <div v-if="order.opportunityId">
              <dt>Opportunity</dt>
              <dd>
                <button type="button" class="link link-btn" @click="openOpportunity">{{ order.opportunityTitle || order.opportunity?.title || 'Opportunity' }}</button>
              </dd>
            </div>
            <div><dt>Quotation date</dt><dd>{{ formatDate(order.quotationDate) }}</dd></div>
            <div><dt>Expiration</dt><dd>{{ formatDate(order.expirationDate) }}</dd></div>
            <div v-if="order.priceListName || order.priceList?.name">
              <dt>Pricelist</dt>
              <dd>{{ order.priceList?.name || order.priceListName }}</dd>
            </div>
            <div><dt>Currency</dt><dd>{{ order.currencyCode }}</dd></div>
            <div v-if="order.confirmedAt"><dt>Confirmed</dt><dd>{{ formatDateTime(order.confirmedAt) }}</dd></div>
            <div v-if="order.cancelledAt"><dt>Cancelled</dt><dd>{{ formatDateTime(order.cancelledAt) }}</dd></div>
            <div>
              <dt>Invoice status</dt>
              <dd>
                <v-chip v-if="order.invoiceStatus === 'TO_INVOICE'" size="small" color="warning" variant="flat" prepend-icon="mdi-receipt-text-outline">
                  To Invoice
                </v-chip>
                <v-chip v-else-if="order.invoiceStatus === 'INVOICED'" size="small" color="success" variant="flat" prepend-icon="mdi-check-circle-outline">
                  Invoiced
                </v-chip>
                <v-chip v-else-if="order.invoiceStatus === 'UPSELLING'" size="small" color="info" variant="flat">
                  Upselling
                </v-chip>
                <span v-else class="text-caption text-muted">Nothing to invoice</span>
              </dd>
            </div>
            <div v-if="order.isLocked">
              <dt>Order lock</dt>
              <dd>
                <v-chip size="small" color="grey-darken-1" variant="flat" prepend-icon="mdi-lock">
                  Locked {{ order.lockedBy ? `by ${order.lockedBy.fullName}` : '' }}
                </v-chip>
              </dd>
            </div>
            <div v-if="order.template || (order as any).templateId">
              <dt>Quotation template</dt>
              <dd>{{ order.template?.name || 'Applied template' }}</dd>
            </div>
          </dl>
        </section>

        <!-- Tab Navigation -->
        <div class="px-4 pt-2">
          <v-tabs v-model="activeTab" density="compact" color="primary">
            <v-tab value="lines" prepend-icon="mdi-format-list-bulleted">
              Order Lines ({{ readonlyLines.length }})
            </v-tab>
            <v-tab value="other" prepend-icon="mdi-information-outline">
              Other Info
            </v-tab>
            <v-tab value="notes" prepend-icon="mdi-text-box-outline">
              Notes & Terms
            </v-tab>
          </v-tabs>
        </div>

        <v-divider />

        <v-window v-model="activeTab">
          <!-- Tab 1: Order Lines -->
          <v-window-item value="lines">
            <section class="wp-doc-section" aria-labelledby="so-lines">
              <SalesOrderLines :model-value="readonlyLines" :analytic-accounts="analytic.accounts.value" readonly />
              <dl class="doc-totals">
                <div><dt>Subtotal</dt><dd>{{ formatIdr(order.subtotal) }}</dd></div>
                <div v-if="Number(order.discountTotal)"><dt>Discount</dt><dd>− {{ formatIdr(order.discountTotal) }}</dd></div>
                <template v-if="Number(order.taxTotal)">
                  <div><dt>Untaxed amount</dt><dd>{{ formatIdr(order.untaxedTotal) }}</dd></div>
                  <div><dt>VAT</dt><dd>{{ formatIdr(order.taxTotal) }}</dd></div>
                </template>
                <div class="grand"><dt>Total</dt><dd>{{ formatIdr(order.totalAmount) }}</dd></div>
                <div v-if="order.margin !== undefined" class="border-t pt-2 mt-2">
                  <dt>Gross Margin</dt>
                  <dd>
                    <v-chip
                      v-if="Number(order.margin) < 0"
                      size="x-small"
                      color="error"
                      variant="flat"
                      prepend-icon="mdi-alert-circle"
                    >
                      {{ formatIdr(order.margin) }} ({{ Number(order.marginPercent).toFixed(1) }}%)
                    </v-chip>
                    <span
                      v-else
                      class="wp-num font-weight-medium"
                      :class="Number(order.margin) > 0 ? 'text-success' : 'wp-muted'"
                    >
                      {{ formatIdr(order.margin) }}
                      <span v-if="Number(order.margin) > 0" class="text-caption wp-muted">
                        ({{ Number(order.marginPercent).toFixed(1) }}%)
                      </span>
                    </span>
                  </dd>
                </div>
              </dl>
            </section>
          </v-window-item>

          <!-- Tab 2: Other Info -->
          <v-window-item value="other">
            <div class="pa-4">
              <!-- Sales Information -->
              <section class="wp-doc-section mb-6">
                <h2 class="wp-doc-section-title">Sales Information</h2>
                <dl class="wp-facts">
                  <div>
                    <dt>Salesperson</dt>
                    <dd>{{ order.salesperson?.fullName || order.salespersonName || order.creatorName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Sales Team</dt>
                    <dd>{{ order.team?.name || order.teamName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Customer Reference</dt>
                    <dd>{{ order.customerReference || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Tags</dt>
                    <dd>
                      <div v-if="order.tags && order.tags.length > 0" class="d-flex flex-wrap gap-1">
                        <v-chip
                          v-for="t in order.tags"
                          :key="t.id"
                          size="small"
                          :style="t.colorHex ? { backgroundColor: t.colorHex + '22', color: t.colorHex, borderColor: t.colorHex } : undefined"
                        >
                          {{ t.name }}
                        </v-chip>
                      </div>
                      <span v-else>—</span>
                    </dd>
                  </div>
                </dl>
              </section>

              <!-- Invoicing & Delivery -->
              <section class="wp-doc-section mb-6">
                <h2 class="wp-doc-section-title">Invoicing & Delivery</h2>
                <dl class="wp-facts">
                  <div>
                    <dt>Payment Terms</dt>
                    <dd>{{ order.paymentTerm?.name || order.paymentTermName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Pricelist</dt>
                    <dd>{{ order.priceList?.name || order.priceListName || 'Standard catalog' }}</dd>
                  </div>
                  <div>
                    <dt>Warehouse</dt>
                    <dd>{{ order.warehouse?.name || order.warehouseName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Expected Delivery Date</dt>
                    <dd>{{ formatDate(order.deliveryDate) }}</dd>
                  </div>
                  <div class="span-2">
                    <dt>Invoice Address</dt>
                    <dd class="pre">{{ order.invoiceAddressSnapshot || order.customerAddressSnapshot || '—' }}</dd>
                  </div>
                  <div class="span-2">
                    <dt>Delivery Address</dt>
                    <dd class="pre">{{ order.deliveryAddressSnapshot || order.customerAddressSnapshot || '—' }}</dd>
                  </div>
                </dl>
              </section>

              <!-- Tracking & UTM -->
              <section class="wp-doc-section">
                <h2 class="wp-doc-section-title">Tracking & UTM</h2>
                <dl class="wp-facts">
                  <div>
                    <dt>Source Document</dt>
                    <dd>{{ order.sourceDocument || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Campaign</dt>
                    <dd>{{ order.utmCampaign?.name || order.utmCampaignName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Medium</dt>
                    <dd>{{ order.utmMedium?.name || order.utmMediumName || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Source</dt>
                    <dd>{{ order.utmSource?.name || order.utmSourceName || '—' }}</dd>
                  </div>
                </dl>
              </section>
            </div>
          </v-window-item>

          <!-- Tab 3: Notes & Terms -->
          <v-window-item value="notes">
            <section class="wp-doc-section" aria-labelledby="so-notes">
              <h2 id="so-notes" class="wp-doc-section-title">Notes and terms</h2>
              <div class="notes-grid">
                <div class="info-group">
                  <span class="info-label">Notes</span>
                  <p class="info-value pre mb-0">{{ order.notes || '—' }}</p>
                </div>
                <div class="info-group">
                  <span class="info-label">Terms and conditions</span>
                  <p class="info-value pre mb-0">{{ order.termsAndConditions || '—' }}</p>
                </div>
              </div>
            </section>
          </v-window-item>
        </v-window>

      </div>

      <!-- Universal Collaboration: Activities & Chatter -->
      <RecordChatter
        document-type="SALES_ORDER"
        :document-id="order.id"
        :document-number="order.documentNumber"
        class="mt-4"
      />

      <CreateOrderInvoiceDialog
        v-model="invoiceDialogOpen"
        kind="sales"
        :order-id="order.id"
        :order-total="String(order.totalAmount)"
        @created="billing.refresh"
      />

      <ConfirmDialog
        v-model="isConfirmDialogOpen"
        title="Confirm this quotation?"
        :message="`${order.documentNumber} becomes a confirmed sales order and can generate deliveries and invoices.`"
        confirm-text="Confirm"
        icon="mdi-check-decagram-outline"
        :loading="salesStore.isLoading"
        @confirm="executeConfirmOrder"
      />

      <CancelOrderModal
        v-model="isCancelModalOpen"
        :document-number="order.documentNumber"
        :loading="salesStore.isLoading"
        @confirm="executeCancelOrder"
      />

      <!-- Send by Email Dialog -->
      <v-dialog v-model="isEmailDialogOpen" max-width="640">
        <v-card class="pa-4">
          <v-card-title class="d-flex align-center gap-2">
            <v-icon icon="mdi-email-outline" color="primary" />
            <span>Send {{ isQuotation ? 'Quotation' : 'Sales Order' }} by Email</span>
          </v-card-title>
          <v-card-subtitle class="text-wrap">
            Send an official email to the customer with the document details and optional attached PDF.
          </v-card-subtitle>

          <v-alert v-if="emailError" type="error" variant="tonal" density="compact" class="my-3">
            {{ emailError }}
          </v-alert>

          <v-card-text class="pt-2">
            <div class="mb-3">
              <label class="wp-label required">Recipient Email</label>
              <v-text-field
                v-model="emailRecipient"
                placeholder="customer@example.com"
                variant="outlined"
                density="compact"
                hide-details="auto"
              />
            </div>
            <div class="mb-3">
              <label class="wp-label">Recipient Name</label>
              <v-text-field
                v-model="emailRecipientName"
                placeholder="Customer Name"
                variant="outlined"
                density="compact"
                hide-details="auto"
              />
            </div>
            <div class="mb-3">
              <label class="wp-label required">Subject</label>
              <v-text-field
                v-model="emailSubject"
                placeholder="Email Subject"
                variant="outlined"
                density="compact"
                hide-details="auto"
              />
            </div>
            <div class="mb-3">
              <label class="wp-label">Message Body</label>
              <v-textarea
                v-model="emailBody"
                rows="6"
                variant="outlined"
                density="compact"
                hide-details="auto"
              />
            </div>
            <div class="d-flex align-center">
              <v-checkbox
                v-model="emailAttachPdf"
                label="Attach PDF Document"
                color="primary"
                hide-details
                density="compact"
              />
            </div>
          </v-card-text>

          <v-card-actions class="d-flex justify-end gap-2 pt-2">
            <v-btn
              variant="text"
              class="text-none"
              :disabled="isSendingEmail"
              @click="isEmailDialogOpen = false"
            >
              Cancel
            </v-btn>
            <v-btn
              color="primary"
              elevation="0"
              class="text-none"
              prepend-icon="mdi-send"
              :loading="isSendingEmail"
              @click="executeSendEmail"
            >
              Send Email
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!-- WhatsApp Share Dialog -->
      <v-dialog v-model="isWhatsAppDialogOpen" max-width="580">
        <v-card class="pa-4">
          <v-card-title class="d-flex align-center gap-2">
            <v-icon icon="mdi-whatsapp" color="success" />
            <span>Share via WhatsApp</span>
          </v-card-title>
          <v-card-subtitle class="text-wrap">
            Generate a polite Indonesian message summary with direct wa.me link for mobile or web chat.
          </v-card-subtitle>

          <v-card-text class="pt-3">
            <div class="mb-3">
              <label class="wp-label">Customer Phone</label>
              <v-text-field
                v-model="waRecipientPhone"
                placeholder="e.g. 08123456789"
                variant="outlined"
                density="compact"
                hide-details="auto"
                prepend-inner-icon="mdi-phone"
              />
            </div>

            <div class="mb-3">
              <label class="wp-label">Message Preview</label>
              <v-textarea
                v-model="waMessage"
                rows="7"
                variant="outlined"
                density="compact"
                hide-details="auto"
                readonly
              />
            </div>
          </v-card-text>

          <v-card-actions class="d-flex justify-between gap-2 pt-2">
            <v-btn
              variant="tonal"
              color="grey-darken-1"
              class="text-none"
              :prepend-icon="isCopiedWhatsApp ? 'mdi-check' : 'mdi-content-copy'"
              @click="copyWhatsAppMessage"
            >
              {{ isCopiedWhatsApp ? 'Copied!' : 'Copy Text' }}
            </v-btn>
            <div class="d-flex gap-2">
              <v-btn
                variant="text"
                class="text-none"
                @click="isWhatsAppDialogOpen = false"
              >
                Close
              </v-btn>
              <v-btn
                color="success"
                elevation="0"
                class="text-none"
                prepend-icon="mdi-whatsapp"
                @click="openWhatsAppShareUrl"
              >
                Open WhatsApp
              </v-btn>
            </div>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <!-- Set to Quotation Confirm Dialog -->
      <ConfirmDialog
        v-model="isSetToQuotationDialogOpen"
        title="Revert to Quotation?"
        :message="`Are you sure you want to revert order ${order.documentNumber} back to a Draft quotation? Any draft or pending delivery operations will be cancelled, and the order will become editable again.`"
        confirm-text="Revert to Quotation"
        confirm-color="warning"
        icon="mdi-undo-variant"
        :loading="isSettingToQuotation"
        @confirm="executeSetToQuotation"
      />
    </template>

    <!-- Subscription Dialogs -->
    <v-dialog v-model="isSubCloseDialogOpen" max-width="480px">
      <v-card class="close-dialog-card">
        <v-card-title class="dialog-title">Close Subscription (Churn)</v-card-title>
        <v-card-text class="dialog-body">
          <p class="dialog-desc">
            Closing this subscription marks the contract as ended and cancels future automated cycle invoices.
          </p>
          <v-select
            v-model="subCloseReasonId"
            label="Close Reason *"
            :items="subCloseReasons"
            item-title="name"
            item-value="id"
            variant="outlined"
            density="compact"
            class="mb-3"
          />
          <v-textarea
            v-model="subCloseReasonDetail"
            label="Notes / Detailed Reason (Optional)"
            variant="outlined"
            density="compact"
            rows="3"
            placeholder="Add context or notes about why the customer is closing this contract..."
          />
        </v-card-text>
        <v-card-actions class="dialog-actions">
          <v-btn variant="text" class="text-none" @click="isSubCloseDialogOpen = false">Cancel</v-btn>
          <v-btn color="error" variant="flat" class="text-none" :disabled="!subCloseReasonId" @click="executeSubClose">Confirm Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="isSubConfirmOpen"
      :title="subConfirmTitle"
      :message="subConfirmMessage"
      confirm-text="Proceed"
      cancel-text="Cancel"
      @confirm="subConfirmAction"
    />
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

.link-btn {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  text-decoration: underline;
}

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.notes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 24px;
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

.wp-label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--v-theme-on-surface);
  margin-bottom: 6px;
}

.wp-label.required::after {
  content: ' *';
  color: rgb(var(--v-theme-error));
}

.gap-2 {
  gap: 8px;
}

.justify-between {
  justify-content: space-between;
}

/* Subscription Banner (Phase 18.6) */
.subscription-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  background-color: var(--erp-surface, #ffffff);
  border: 1px solid var(--erp-border, #e2e8f0);
  border-radius: var(--erp-radius-md, 8px);
  gap: 16px;
  flex-wrap: wrap;
}

.sub-banner-left {
  display: flex;
  align-items: center;
}

.sub-banner-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary, #0f172a);
  display: flex;
  align-items: center;
}

.sub-plan-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  background: var(--erp-surface-secondary, #f1f5f9);
  color: var(--erp-text-primary, #0f172a);
  border-radius: 4px;
}

.sub-state-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.sub-state-in_progress {
  background-color: #ecfdf5;
  color: #065f46;
  border: 1px solid #a7f3d0;
}

.sub-state-paused {
  background-color: #fffbeb;
  color: #92400e;
  border: 1px solid #fde68a;
}

.sub-state-closed {
  background-color: #f8fafc;
  color: #475569;
  border: 1px solid #cbd5e1;
}

.sub-state-draft {
  background-color: #f1f5f9;
  color: #334155;
  border: 1px solid #cbd5e1;
}

.sub-banner-meta {
  font-size: 13px;
  color: var(--erp-text-secondary, #64748b);
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.dot-sep {
  color: var(--erp-border, #cbd5e1);
}

.sub-banner-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

</style>
