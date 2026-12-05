<script setup lang="ts">
import { ApiError } from '@/lib/api-client';
import { lotsFefoApi } from '@/features/inventory/api/lots-fefo.service';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { LinkedOperationRef, StockOperationDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ReturnPickingModal from './ReturnPickingModal.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { ADJUSTMENT_REASON_LABELS, OPERATION_TYPE_META, STATUS_META, formatDate, formatQty } from '@/features/inventory/inventory.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();
const { openContact, openProduct } = useMasterDataNavigation();

const op = ref<StockOperationDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const done = ref<Record<string, number | null>>({});
const lineLots = ref<Record<string, string>>({});
const lineExpDates = ref<Record<string, string>>({});
const createBackorder = ref(true);
const validateOpen = ref(false);
const expiredOpen = ref(false);
const expiredMessage = ref('');
const notice = ref<string | null>(null);
const cancelOpen = ref(false);
const cancelReason = ref('');
const deleteOpen = ref(false);
const isReturnModalOpen = ref(false);
const scrapOpen = ref(false);
const scrapLoading = ref(false);
const scrapError = ref<string | null>(null);
const scrapForm = ref({ lineId: '', quantity: 1, reason: 'Damaged during handling / transit' });

function onReturned(newOp: StockOperationDetailDto) {
  load();
  nav.openOperation(newOp);
}
const lastBackorder = ref<LinkedOperationRef | null>(null);

const meta = computed(() => (op.value ? OPERATION_TYPE_META[op.value.type] : null));
const isOpen = computed(() => op.value?.status === 'DRAFT' || op.value?.status === 'READY');
const isAdjustment = computed(() => op.value?.type === 'ADJUSTMENT');
const isOutgoing = computed(() => op.value?.type === 'DELIVERY' || op.value?.type === 'INTERNAL_TRANSFER');
/** A waiting draft reserves again by itself when stock arrives; these are the products it still lacks stock for. */
const shortProducts = computed(() => {
  const o = op.value;
  if (!o?.isWaiting) return [] as string[];
  const names = o.lines.filter((l) => Number(l.reservedQuantity) < Number(l.plannedQuantity)).map((l) => l.productName);
  return Array.from(new Set(names));
});
const canEdit = computed(() => Boolean(meta.value && auth.hasPermission(meta.value.createPermission)));
const canValidate = computed(() => Boolean(meta.value && auth.hasPermission(meta.value.validatePermission)));
const canCancel = computed(() => auth.hasPermission('inventory.manage'));
const canScrap = computed(() => auth.hasPermission('inventory.adjustments.manage'));
const editableDone = computed(() => isOpen.value && !isAdjustment.value && canValidate.value);
const showExpiryColumn = computed(() => editableDone.value && op.value?.type === 'RECEIPT' && (op.value?.lines ?? []).some((l) => l.useExpirationDate || (l.trackingMethod && l.trackingMethod !== 'NONE')));
const hasReturnableLines = computed(() => (op.value?.lines ?? []).some((l) => Number(l.doneQuantity) > Number(l.returnedQuantity ?? 0)));
const canReturnOperation = computed(() => {
  const o = op.value;
  if (!o || o.status !== 'DONE' || o.type === 'ADJUSTMENT' || !canValidate.value) return false;
  if (o.returnOfId) return false;
  if (o.type === 'INTERNAL_TRANSFER' && (o.salesOrderId || o.purchaseOrderId)) return false;
  return hasReturnableLines.value;
});
const backorderPolicy = computed(() => op.value?.backorderPolicy ?? 'ASK');

const steps: RecordStep[] = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'READY', label: 'Ready' },
  { key: 'DONE', label: 'Done' },
];

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const res = await inventoryApi.getOperation(route.params.id as string);
    setOperation(res);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Could not load the stock operation';
  } finally {
    loading.value = false;
  }
}

/** Codes of the locations a putaway rule stored goods at (loaded when a line names one) */
const locationCodes = ref<Record<string, string>>({});
async function loadLocationCodes(res: StockOperationDetailDto) {
  if (!res.lines.some((l) => l.destinationLocationId) || Object.keys(locationCodes.value).length > 0) return;
  try {
    locationCodes.value = Object.fromEntries((await inventoryApi.getLocations({ includeInactive: true })).map((l) => [l.id, l.code]));
  } catch {
    // The caption then shows nothing: the movement itself is unaffected
  }
}

function setOperation(res: StockOperationDetailDto) {
  op.value = res;
  void loadLocationCodes(res);
  // Odoo fills the done quantity itself: what is reserved for a delivery or transfer, what was planned for a receipt
  const open = res.status === 'DRAFT' || res.status === 'READY';
  const outgoing = res.type === 'DELIVERY' || res.type === 'INTERNAL_TRANSFER';
  done.value = Object.fromEntries(
    res.lines.map((l) => {
      const typed = Number(l.doneQuantity);
      if (typed > 0 || !open || res.type === 'ADJUSTMENT') return [l.id, typed];
      return [l.id, outgoing ? Number(l.reservedQuantity) : Number(l.plannedQuantity)];
    }),
  );
  lineLots.value = Object.fromEntries(res.lines.map((l) => [l.id, l.lotNumberSnapshot || '']));
  lineExpDates.value = Object.fromEntries(res.lines.map((l) => [l.id, '']));
  createBackorder.value = (res.backorderPolicy ?? 'ASK') !== 'NEVER';
  workspace.updateTabTitle(`inventory:operation:${res.id}`, res.documentNumber);
}

watch(() => route.params.id, (id) => id && route.name === 'inventory-operation-detail' && load(), { immediate: true });

const remainingLines = computed(() =>
  (op.value?.lines ?? []).filter((l) => (done.value[l.id] ?? 0) < Number(l.plannedQuantity)).length,
);
const hasDone = computed(() => Object.values(done.value).some((v) => (v ?? 0) > 0));

function fillPlanned() {
  if (!op.value) return;
  done.value = Object.fromEntries(op.value.lines.map((l) => [l.id, Number(l.plannedQuantity)]));
}

function onDoneInput(lineId: string, raw: string) {
  const value = raw === '' ? null : Number(raw);
  done.value = { ...done.value, [lineId]: value === null || Number.isNaN(value) ? null : value };
}

async function run(action: () => Promise<StockOperationDetailDto>) {
  busy.value = true;
  actionError.value = null;
  try {
    setOperation(await action());
    return true;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The action could not be completed';
    return false;
  } finally {
    busy.value = false;
  }
}

const markReady = () => run(() => inventoryApi.markReady(op.value!.id, op.value!.version));
const unreserve = () => run(() => inventoryApi.unreserve(op.value!.id, op.value!.version));

async function validate(confirmExpired = false) {
  const current = op.value!;
  let expiredWarning: string | null = null;
  const ok = await run(async () => {
    let res;
    try {
      res = await inventoryApi.validate(current.id, {
        version: current.version,
        ...(confirmExpired ? { confirmExpired: true } : {}),
      lines: isAdjustment.value
        ? undefined
        : current.lines.map((l) => ({
            lineId: l.id,
            doneQuantity: done.value[l.id] ?? 0,
            lotNumber: lineLots.value[l.id]?.trim() || undefined,
            expirationDate: lineExpDates.value[l.id] || undefined,
          })),
      createBackorder: createBackorder.value,
      });
    } catch (err) {
      // Odoo's expiry confirmation: expired lots need an explicit yes before they are delivered
      if (err instanceof ApiError && err.code === 'EXPIRED_LOTS') expiredWarning = err.message;
      throw err;
    }
    lastBackorder.value = res.backorder;
    return res.operation;
  });
  if (!ok && expiredWarning) {
    actionError.value = null;
    validateOpen.value = false;
    expiredMessage.value = expiredWarning;
    expiredOpen.value = true;
  }
  if (ok) {
    validateOpen.value = false;
    expiredOpen.value = false;
  }
}

/** FEFO: one line per lot, earliest removal date first, expired lots left out */
async function assignLots() {
  busy.value = true;
  actionError.value = null;
  notice.value = null;
  try {
    const res = await lotsFefoApi.assign(op.value!.id);
    await load();
    const short = res.lines.filter((l) => Number(l.shortage) > 0);
    notice.value = res.assignedLines === 0 && res.lines.length === 0
      ? 'No line needs lots: every tracked line already has one.'
      : `Lots assigned to ${res.assignedLines} line(s), earliest removal date first.${short.length ? ` No lot covers ${short.map((l) => `${l.shortage} of ${l.productName}`).join(', ')}.` : ''}`;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The lots could not be assigned';
  } finally {
    busy.value = false;
  }
}

async function cancelOperation() {
  const ok = await run(() => inventoryApi.cancel(op.value!.id, { version: op.value!.version, reason: cancelReason.value.trim() }));
  if (ok) {
    cancelOpen.value = false;
    cancelReason.value = '';
  }
}

async function deleteOperation() {
  if (!op.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    const listPath = meta.value?.listPath ?? '/inventory/operations';
    await inventoryApi.deleteOperation(op.value.id);
    deleteOpen.value = false;
    router.push(listPath);
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The operation could not be deleted';
  } finally {
    busy.value = false;
  }
}

function openPdf(format: 'delivery' | 'picking') {
  if (!op.value) return;
  window.open(inventoryApi.getOperationPdfUrl(op.value.id, format), '_blank', 'noopener');
}

function openScrapModal() {
  if (!op.value || op.value.lines.length === 0) return;
  const first = op.value.lines[0]!;
  scrapForm.value = {
    lineId: first.id,
    quantity: Math.max(1, Number(first.doneQuantity || first.plannedQuantity || 1)),
    reason: 'Damaged during handling / transit',
  };
  scrapError.value = null;
  scrapOpen.value = true;
}

async function submitQuickScrap() {
  if (!op.value) return;
  const line = op.value.lines.find((l) => l.id === scrapForm.value.lineId);
  if (!line) {
    scrapError.value = 'Select a product line to scrap.';
    return;
  }
  if (!scrapForm.value.quantity || scrapForm.value.quantity <= 0) {
    scrapError.value = 'Quantity must be greater than zero.';
    return;
  }
  scrapLoading.value = true;
  scrapError.value = null;
  try {
    const sourceLocationId = op.value.type === 'RECEIPT' ? op.value.destinationLocationId : op.value.sourceLocationId;
    const created = await inventoryApi.createScrap({
      productId: line.productId,
      lotId: line.lotId || undefined,
      sourceLocationId,
      quantity: scrapForm.value.quantity,
      uomId: line.uomId,
      reason: scrapForm.value.reason.trim() || undefined,
      origin: op.value.documentNumber,
      autoValidate: true,
    });
    scrapOpen.value = false;
    notice.value = `Scrap order ${created.scrapNumber} posted for ${line.productName}.`;
  } catch (err) {
    scrapError.value = err instanceof Error ? err.message : 'Could not post scrap order.';
  } finally {
    scrapLoading.value = false;
  }
}

const validateMessage = computed(() => {
  if (!op.value) return '';
  if (isAdjustment.value) {
    return 'The counted quantities are compared with the current stock at the location and the difference is posted. Posted stock moves cannot be changed.';
  }
  return remainingLines.value > 0
    ? `${remainingLines.value} ${remainingLines.value === 1 ? 'line is' : 'lines are'} not fully processed. Only the entered quantities are posted to stock.`
    : 'All quantities are posted to stock. Posted stock moves cannot be changed.';
});

// Receipt → vendor bills of the same purchase order (Invoicing; inert when not installed)
const bills = useOrderInvoiceButtons(
  'purchase',
  computed(() => (op.value?.type === 'RECEIPT' ? op.value.purchaseOrderId ?? undefined : undefined)),
  computed(() => op.value?.status),
);

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!op.value) return [];
  const items: SmartButtonItem[] = [];
  const posted = op.value.lines.filter((l) => l.postedBaseQuantity !== null).length;
  if (op.value.status === 'DONE') {
    items.push({
      id: `movements-${op.value.id}`,
      icon: 'mdi-history',
      label: 'Stock Moves',
      count: posted,
      to: { path: '/inventory/movements', query: { operationId: op.value.id } },
      module: 'inventory',
    });
    if (op.value.type !== 'INTERNAL_TRANSFER' && op.value.totalValuation && Number(op.value.totalValuation) > 0) {
      items.push({
        id: `valuation-${op.value.id}`,
        icon: 'mdi-calculator-variant-outline',
        label: 'Valuation',
        count: formatIdr(op.value.totalValuation),
        to: { path: '/inventory/valuation', query: { operationId: op.value.id, tab: 'layers' } },
        module: 'inventory',
        permission: 'inventory.reports.read',
      });
    }
    if (op.value.journalEntryId) {
      items.push({
        id: `je-${op.value.journalEntryId}`,
        icon: 'mdi-book-open-variant',
        label: 'Journal Entry',
        count: op.value.journalEntryNumber ?? 'STK',
        to: `/accounting/entries/${op.value.journalEntryId}`,
        module: 'accounting',
        permission: 'accounting.read',
      });
    }
  }
  if (op.value.salesOrderId) {
    items.push({
      id: `so-${op.value.salesOrderId}`,
      icon: 'mdi-cart-outline',
      label: 'Sales Order',
      count: op.value.originDocumentNumber,
      to: `/sales/orders/${op.value.salesOrderId}`,
      module: 'sales',
      permission: 'sales.read',
    });
  }
  if (op.value.purchaseOrderId) {
    items.push({
      id: `po-${op.value.purchaseOrderId}`,
      icon: 'mdi-shopping-outline',
      label: 'Purchase Order',
      count: op.value.originDocumentNumber,
      to: `/purchase/orders/${op.value.purchaseOrderId}`,
      module: 'purchase',
      permission: 'purchase.read',
    });
  }
  if (op.value.backorderOf) {
    const ref = op.value.backorderOf;
    items.push({ id: `bo-of-${ref.id}`, icon: 'mdi-file-undo-outline', label: 'Source Document', count: ref.documentNumber, onClick: () => nav.openOperation(ref) });
  }
  if (op.value.backorders.length > 0) {
    const first = op.value.backorders[0]!;
    items.push({
      id: `bo-${op.value.id}`,
      icon: 'mdi-file-clock-outline',
      label: 'Backorder',
      count: op.value.backorders.length === 1 ? first.documentNumber : op.value.backorders.length,
      onClick: () => nav.openOperation(first),
    });
  }
  if (op.value.returns && op.value.returns.length > 0) {
    const returnsList = op.value.returns;
    const firstReturn = returnsList[0];
    if (firstReturn) {
      items.push({
        id: `returns-${op.value.id}`,
        icon: 'mdi-keyboard-return',
        label: 'Returns',
        count: returnsList.length === 1 ? firstReturn.documentNumber : returnsList.length,
        onClick: () => {
          if (returnsList.length === 1) {
            nav.openOperation(firstReturn);
          } else if (op.value) {
            nav.open(`/inventory/operations?returnOfId=${op.value.id}`, 'Returns', 'mdi-keyboard-return', 'operations');
          }
        },
      });
    }
  }
  if (op.value.returnOf) {
    items.push({
      id: `return-of-${op.value.returnOf.id}`,
      icon: 'mdi-arrow-u-left-top',
      label: 'Original Transfer',
      count: op.value.returnOf.documentNumber,
      onClick: () => nav.openOperation(op.value!.returnOf!),
    });
  }
  items.push(...bills.buttons.value);
  return items;
});

/** Draft → Ready → Done: reserving (or marking ready) is the next step of a draft, validating that of a ready operation. */
const actions = computed<RecordAction[]>(() => {
  const o = op.value;
  if (!o) return [];
  const list: RecordAction[] = [];
  const draftEditable = o.status === 'DRAFT' && canEdit.value;
  if (draftEditable) {
    list.push({
      id: 'ready',
      label: isOutgoing.value ? (o.isWaiting ? 'Check availability' : 'Reserve stock') : 'Mark as ready',
      icon: isOutgoing.value ? 'mdi-lock-outline' : 'mdi-package-variant',
      primary: true,
      loading: busy.value,
      onClick: markReady,
    });
  }
  if (draftEditable && isOutgoing.value && !o.isReserved) {
    list.push({ id: 'fefo', label: 'Assign lots (FEFO)', icon: 'mdi-sort-calendar-ascending', loading: busy.value, onClick: assignLots });
  }
  if ((o.status === 'READY' || (o.status === 'DRAFT' && (o.isReserved || o.isWaiting))) && canEdit.value) {
    list.push({
      id: 'unreserve',
      label: o.isReserved ? 'Unreserve' : o.status === 'READY' ? 'Back to draft' : 'Stop waiting',
      icon: 'mdi-lock-open-variant-outline',
      loading: busy.value,
      onClick: unreserve,
    });
  }
  if (isOpen.value && canValidate.value) {
    list.push({
      id: 'validate',
      label: 'Validate',
      icon: 'mdi-check-decagram-outline',
      primary: o.status === 'READY' || !draftEditable,
      disabled: busy.value || (!isAdjustment.value && !hasDone.value),
      onClick: () => (validateOpen.value = true),
    });
  }
  if (canReturnOperation.value) {
    list.push({
      id: 'return',
      label: 'Return',
      icon: 'mdi-keyboard-return',
      onClick: () => (isReturnModalOpen.value = true),
    });
  }
  if ((o.status === 'READY' || o.status === 'DONE') && o.type !== 'ADJUSTMENT' && canScrap.value && o.lines.length > 0) {
    list.push({
      id: 'scrap',
      label: 'Scrap',
      icon: 'mdi-delete-alert-outline',
      disabled: busy.value,
      onClick: openScrapModal,
    });
  }
  if (o.status !== 'CANCELLED') {
    list.push({
      id: 'print-slip',
      label: o.type === 'DELIVERY' ? 'Print Delivery Slip' : o.type === 'RECEIPT' ? 'Print Receipt Slip' : 'Print Picking',
      icon: 'mdi-printer-outline',
      onClick: () => openPdf(o.type === 'INTERNAL_TRANSFER' ? 'picking' : 'delivery'),
    });
  }
  if (draftEditable) {
    list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', disabled: busy.value, onClick: () => nav.editOperation(o) });
  }
  if (isOpen.value && canCancel.value) {
    list.push({ id: 'cancel', label: 'Cancel', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
  }
  if ((o.status === 'DRAFT' || o.status === 'CANCELLED') && canEdit.value) {
    list.push({ id: 'delete', label: 'Delete', icon: 'mdi-delete-outline', danger: true, disabled: busy.value, onClick: () => (deleteOpen.value = true) });
  }
  return list;
});
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !op" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !op" icon="mdi-alert-circle-outline" title="The operation could not be loaded" :description="loadError" />

    <template v-else-if="op && meta">
      <RecordHeader
        :title="op.documentNumber"
        :subtitle="op.origin ? `${meta.singular} · ${op.origin}` : meta.singular"
        :status="op.status === 'CANCELLED' ? STATUS_META.CANCELLED : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="op.status === 'CANCELLED' ? [] : steps"
        :current-step="op.status"
      />

      <v-alert v-if="op.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">
        This stock operation was cancelled{{ op.cancelReason ? `: ${op.cancelReason}` : '.' }}
      </v-alert>
      <v-alert v-if="op.isWaiting" type="warning" variant="tonal" density="compact" class="mb-4">
        Waiting for stock: not everything could be reserved{{ shortProducts.length ? ` (${shortProducts.join(', ')})` : '' }}.
        What is available stays reserved, and the rest is reserved automatically when stock arrives.
      </v-alert>
      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
        {{ actionError }}
      </v-alert>
      <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
      <v-alert v-if="lastBackorder" type="info" variant="tonal" density="compact" class="mb-4">
        The remaining quantities were moved to backorder
        <button type="button" class="inline-link" @click="nav.openOperation(lastBackorder)">{{ lastBackorder.documentNumber }}</button>.
      </v-alert>

      <section class="doc-card mb-4">
        <dl class="facts">
          <div><dt>{{ isAdjustment ? 'Counted location' : 'Source' }}</dt><dd>{{ isAdjustment ? op.destinationLocationCode : op.sourceLocationCode }}</dd></div>
          <div v-if="!isAdjustment"><dt>Destination</dt><dd>{{ op.destinationLocationCode }}</dd></div>
          <div v-if="op.partnerName">
            <dt>{{ op.type === 'RECEIPT' ? 'Vendor' : 'Customer' }}</dt>
            <dd>
              <div class="d-flex align-center gap-1">
                <button
                  v-if="op.partnerId"
                  type="button"
                  class="link-btn"
                  @click="openContact(op.partnerId, op.partnerName)"
                >
                  {{ op.partnerName }}
                </button>
                <template v-else>{{ op.partnerName }}</template>
                <v-tooltip v-if="op.partnerId" :text="op.type === 'RECEIPT' ? 'Open master vendor' : 'Open master customer'" location="top">
                  <template #activator="{ props: tip }">
                    <v-btn
                      v-bind="tip"
                      icon="mdi-arrow-top-right"
                      variant="text"
                      size="x-small"
                      color="primary"
                      class="product-link-btn"
                      :aria-label="op.type === 'RECEIPT' ? 'Open master vendor' : 'Open master customer'"
                      @click="openContact(op.partnerId, op.partnerName)"
                    />
                  </template>
                </v-tooltip>
              </div>
            </dd>
          </div>
          <div v-if="op.adjustmentReason"><dt>Reason</dt><dd>{{ ADJUSTMENT_REASON_LABELS[op.adjustmentReason] }}</dd></div>
          <div><dt>Scheduled</dt><dd>{{ formatDate(op.scheduledDate) }}</dd></div>
          <div><dt>Created by</dt><dd>{{ op.createdByName || 'System' }}</dd></div>
          <div v-if="op.validatedAt"><dt>Validated</dt><dd>{{ formatDate(op.validatedAt, true) }}, {{ op.validatedByName || '—' }}</dd></div>
          <div v-if="op.cancelledAt"><dt>Cancelled</dt><dd>{{ formatDate(op.cancelledAt, true) }}</dd></div>
        </dl>
        <p v-if="op.notes" class="notes">{{ op.notes }}</p>
      </section>

      <section class="doc-card">
        <div class="lines-header">
          <h2 class="section-title">Products</h2>
          <v-btn v-if="editableDone" variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-check-all" @click="fillPlanned">
            Set done to planned
          </v-btn>
        </div>
        <div class="table-scroll">
          <table class="lines-table">
            <thead>
              <tr>
                <th>Product</th>
                <template v-if="isAdjustment">
                  <th class="num">Counted</th>
                  <th class="num">Posted difference</th>
                </template>
                <template v-else>
                  <th class="num">Planned</th>
                  <th v-if="op.isReserved" class="num">Reserved</th>
                  <th class="num">Done</th>
                  <th>Lot / Serial</th>
                  <th v-if="showExpiryColumn">Expiration Date</th>
                </template>
                <template v-if="op.status === 'DONE' && op.type !== 'INTERNAL_TRANSFER'">
                  <th class="num">Unit cost</th>
                  <th class="num">Valuation</th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="line in op.lines" :key="line.id">
                <td>
                  <div class="d-flex align-center gap-1">
                    <button
                      v-if="line.productId"
                      type="button"
                      class="link-btn product-name"
                      @click="openProduct(line.productId, line.productName)"
                    >
                      {{ line.productName }}
                    </button>
                    <span v-else class="product-name">{{ line.productName }}</span>
                    <v-tooltip v-if="line.productId" text="Open master product" location="top">
                      <template #activator="{ props: tip }">
                        <v-btn
                          v-bind="tip"
                          icon="mdi-arrow-top-right"
                          variant="text"
                          size="x-small"
                          color="primary"
                          class="product-link-btn"
                          aria-label="Open master product"
                          @click="openProduct(line.productId, line.productName)"
                        />
                      </template>
                    </v-tooltip>
                  </div>
                  <span v-if="line.productSku" class="sku">{{ line.productSku }}</span>
                </td>
                <template v-if="isAdjustment">
                  <td class="num">{{ formatQty(line.countedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td class="num" :class="{ positive: Number(line.postedBaseQuantity) > 0, negative: Number(line.postedBaseQuantity) < 0 }">
                    <template v-if="op.status === 'DONE'">
                      {{ Number(line.postedBaseQuantity ?? 0) > 0 ? '+' : '' }}{{ formatQty(line.postedBaseQuantity ?? '0') }}
                      <span class="uom">{{ line.baseUomSymbol }}</span>
                    </template>
                    <span v-else class="muted">Calculated on validation</span>
                  </td>
                </template>
                <template v-else>
                  <td class="num">{{ formatQty(line.plannedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td v-if="op.isReserved" class="num">{{ formatQty(line.reservedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td class="num done-cell">
                    <v-text-field
                      v-if="editableDone"
                      :model-value="done[line.id] ?? ''"
                      type="number"
                      min="0"
                      step="any"
                      density="compact"
                      variant="outlined"
                      hide-details
                      class="qty-input"
                      :suffix="line.uomSymbol"
                      :aria-label="`Done quantity for ${line.productName}`"
                      @update:model-value="(v: string) => onDoneInput(line.id, v)"
                    />
                    <template v-else>{{ formatQty(line.doneQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></template>
                    <div v-if="line.destinationLocationId && locationCodes[line.destinationLocationId]" class="muted">Stored at {{ locationCodes[line.destinationLocationId] }}</div>
                  </td>
                  <td>
                    <v-text-field
                      v-if="editableDone"
                      v-model="lineLots[line.id]"
                      density="compact"
                      variant="outlined"
                      hide-details
                      placeholder="Lot/Serial #"
                      class="qty-input"
                      style="min-width: 140px;"
                    />
                    <template v-else>
                      <v-chip v-if="line.lotNumberSnapshot" size="small" variant="tonal" color="primary">
                        {{ line.lotNumberSnapshot }}
                      </v-chip>
                      <span v-else class="text-medium-emphasis">—</span>
                    </template>
                  </td>
                  <td v-if="showExpiryColumn">
                    <v-text-field
                      v-if="line.useExpirationDate || (line.trackingMethod && line.trackingMethod !== 'NONE')"
                      v-model="lineExpDates[line.id]"
                      type="date"
                      density="compact"
                      variant="outlined"
                      hide-details
                      style="min-width: 145px;"
                      :aria-label="`Expiration date for ${line.productName}`"
                    />
                    <span v-else class="text-medium-emphasis">—</span>
                  </td>
                </template>
                <template v-if="op.status === 'DONE' && op.type !== 'INTERNAL_TRANSFER'">
                  <td class="num">{{ line.unitCost ? formatIdr(line.unitCost) : '—' }}</td>
                  <td class="num">{{ line.totalValue ? formatIdr(line.totalValue) : '—' }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        v-model="expiredOpen"
        title="Deliver expired products?"
        :message="expiredMessage"
        confirm-text="Deliver anyway"
        cancel-text="Back"
        color="warning"
        icon="mdi-calendar-alert"
        :loading="busy"
        @confirm="validate(true)"
      />
      <ConfirmDialog
        v-model="validateOpen"
        :title="isAdjustment ? 'Post the inventory adjustment?' : `Validate this ${meta.singular.toLowerCase()}?`"
        :message="validateMessage"
        :confirm-text="isAdjustment ? 'Post adjustment' : 'Validate and post stock'"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="validate(false)"
      >
        <v-checkbox
          v-if="!isAdjustment && remainingLines > 0 && backorderPolicy === 'ASK'"
          v-model="createBackorder"
          label="Create a backorder for the remaining quantities"
          density="compact"
          hide-details
          class="mt-3"
        />
        <p v-else-if="!isAdjustment && remainingLines > 0 && backorderPolicy === 'ALWAYS'" class="text-caption text-medium-emphasis mt-3 mb-0">
          Backorder policy is set to Always: a backorder will automatically be created for remaining quantities.
        </p>
        <p v-else-if="!isAdjustment && remainingLines > 0 && backorderPolicy === 'NEVER'" class="text-caption text-medium-emphasis mt-3 mb-0">
          Backorder policy is set to Never: remaining quantities will not generate a backorder.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        v-model="deleteOpen"
        title="Delete this stock operation?"
        message="This unposted stock operation will be permanently deleted."
        confirm-text="Delete"
        cancel-text="Back"
        color="error"
        icon="mdi-delete-outline"
        :loading="busy"
        @confirm="deleteOperation"
      />

      <v-dialog v-model="scrapOpen" max-width="520" persistent>
        <v-card class="pa-2">
          <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
            <span class="text-h6">Scrap from {{ op.documentNumber }}</span>
            <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="scrapOpen = false" />
          </v-card-title>
          <v-card-text class="px-4 py-2">
            <v-alert v-if="scrapError" type="error" variant="tonal" density="compact" class="mb-3">{{ scrapError }}</v-alert>
            <v-select
              v-model="scrapForm.lineId"
              :items="op.lines.map((l) => ({ value: l.id, title: `${l.productName}${l.lotNumberSnapshot ? ` (${l.lotNumberSnapshot})` : ''}` }))"
              label="Product Line *"
              variant="outlined"
              density="comfortable"
              class="mb-3"
            />
            <v-text-field
              v-model.number="scrapForm.quantity"
              type="number"
              min="0.0001"
              step="any"
              label="Quantity to Scrap *"
              variant="outlined"
              density="comfortable"
              class="mb-3"
            />
            <v-text-field
              v-model="scrapForm.reason"
              label="Reason"
              variant="outlined"
              density="comfortable"
            />
          </v-card-text>
          <v-card-actions class="px-4 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" :disabled="scrapLoading" @click="scrapOpen = false">Cancel</v-btn>
            <v-btn color="error" variant="flat" class="text-none" :loading="scrapLoading" @click="submitQuickScrap">
              Validate Scrap
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <ReturnPickingModal
        v-model="isReturnModalOpen"
        :operation="op"
        @returned="onReturned"
      />

      <ConfirmDialog
        v-model="cancelOpen"
        title="Cancel this stock operation?"
        message="Reservations are released. A cancelled operation cannot be validated."
        confirm-text="Cancel operation"
        cancel-text="Back"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelReason.trim().length >= 3 && cancelOperation()"
      >
        <v-textarea
          v-model="cancelReason"
          label="Cancellation reason *"
          rows="2"
          auto-grow
          density="compact"
          variant="outlined"
          class="mt-3"
          :hint="cancelReason.trim().length < 3 ? 'At least 3 characters' : ''"
          persistent-hint
        />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.doc-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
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
  margin-bottom: 2px;
}

.facts dd {
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-primary);
  margin: 0;
  font-variant-numeric: tabular-nums;
}

.notes {
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
  color: var(--erp-text-secondary);
  white-space: pre-line;
}

.lines-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 560px;
}

.lines-table th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines-table td {
  padding: 10px 12px;
  border-top: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.done-cell {
  width: 190px;
}

.product-name {
  font-weight: 500;
}

.sku {
  margin-left: 8px;
  font-size: 12px;
  color: var(--erp-text-muted);
}

.uom {
  font-size: 12px;
  color: var(--erp-text-muted);
}

.positive {
  color: var(--erp-status-success);
}

.negative {
  color: var(--erp-status-error);
}

.muted {
  color: var(--erp-text-muted);
  font-size: 12px;
}

.qty-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.inline-link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.inline-link {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  font-weight: 600;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
</style>
