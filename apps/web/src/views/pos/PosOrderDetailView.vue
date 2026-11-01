<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosOrderDetailDto, PosPaymentDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import PosReceipt from '@/features/pos/components/PosReceipt.vue';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { ORDER_STATUS_META, VERIFICATION_META, formatDateTime, formatIdr, formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = usePosNavigation();
const { openContact, openProduct } = useMasterDataNavigation();

const order = ref<PosOrderDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const receipt = ref<InstanceType<typeof PosReceipt> | null>(null);

function set(o: PosOrderDetailDto) {
  order.value = o;
  workspace.updateTabTitle(`pos:order:${o.id}`, o.orderNumber ?? 'Pending order');
}

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await posApi.getOrder(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'The order could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'pos-order-detail' && load(), { immediate: true });

async function run(action: () => Promise<PosOrderDetailDto>) {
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

// Manual confirmation of a pending transfer/QRIS payment
const verifying = ref<PosPaymentDto | null>(null);
const reference = ref('');
function startVerify(p: PosPaymentDto) {
  verifying.value = p;
  reference.value = p.reference ?? '';
}
async function confirmVerify() {
  if (!verifying.value || reference.value.trim().length < 3) return;
  const p = verifying.value;
  if (await run(() => posApi.verifyPayment(order.value!.id, p.id, order.value!.version, reference.value.trim()))) verifying.value = null;
}

const cancelOpen = ref(false);
const cancelReason = ref('');
async function cancelOrder() {
  if (cancelReason.value.trim().length < 3) return;
  if (await run(() => posApi.cancelOrder(order.value!.id, order.value!.version, cancelReason.value.trim()))) {
    cancelOpen.value = false;
    cancelReason.value = '';
  }
}

// Restaurant order behind this sale (inert when Restaurant is not installed)
const restaurant = useRelatedButtons('restaurant', 'restaurant.read', computed(() => order.value?.id), (id) => restaurantApi.forPosOrder(id), (d, id) =>
  d?.orderId ? [
    { id: `pos-rst-${id}`, icon: 'mdi-silverware-fork-knife', label: 'Restaurant Order', count: d.orderNumber, to: `/restaurant/orders/${d.orderId}` },
    { id: `pos-kot-${id}`, icon: 'mdi-chef-hat', label: 'Kitchen Tickets', count: d.ticketCount, to: `/restaurant/orders/${d.orderId}` },
  ] : [],
);

const canRefund = computed(() => (order.value?.status === 'COMPLETED' || order.value?.status === 'PARTIALLY_REFUNDED') && auth.hasPermission('pos.orders.refund'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [
    { id: `pos-session-${o.sessionId}`, icon: 'mdi-account-clock-outline', label: 'Session', count: o.sessionNumber, onClick: () => nav.openSession({ id: o.sessionId, sessionNumber: o.sessionNumber }) },
  ];
  if (o.customerId) {
    items.push({ id: `pos-customer-${o.customerId}`, icon: 'mdi-account-outline', label: 'Customer', count: o.customerName, to: `/contacts/${o.customerId}`, module: 'contacts', permission: 'contacts.read' });
  }
  const operations = [
    ...(o.stockOperationId ? [{ id: o.stockOperationId, number: o.stockOperationNumber }] : []),
    ...o.refunds.filter((r) => r.stockOperationId).map((r) => ({ id: r.stockOperationId!, number: r.stockOperationNumber })),
  ];
  if (operations.length) {
    items.push({
      id: `pos-stock-${o.id}`,
      icon: 'mdi-swap-horizontal',
      label: 'Stock Moves',
      count: operations.length === 1 ? operations[0]!.number : operations.length,
      to: operations.length === 1 ? `/inventory/operations/${operations[0]!.id}` : { path: '/inventory/movements', query: { operationId: operations[0]!.id } },
      module: 'inventory',
      permission: 'inventory.read',
    });
  }
  items.push(...restaurant.value);
  // Refunds are part of this record (no page of their own): the button jumps to the section
  items.push({
    id: `pos-refunds-${o.id}`,
    icon: 'mdi-undo-variant',
    label: 'Refunds',
    count: o.refunds.length,
    onClick: () => document.getElementById('pos-refunds')?.scrollIntoView({ behavior: 'smooth' }),
  });
  return items;
});

function openPdf() {
  window.open(posApi.receiptPdfUrl(order.value!.id), '_blank', 'noopener');
}
const hasTax = computed(() => Boolean(order.value?.lines.some((l) => l.taxCodeId)));

/** Refund is the next step of a completed order; printing goes to "More", cancelling a pending order is destructive. */
const actions = computed<RecordAction[]>(() => {
  const o = order.value;
  if (!o) return [];
  const list: RecordAction[] = [];
  if (canRefund.value) list.push({ id: 'refund', label: 'Refund', icon: 'mdi-undo-variant', primary: true, onClick: () => nav.openRefund(o) });
  if (o.orderNumber) {
    list.push({ id: 'print', label: 'Print receipt', icon: 'mdi-printer-outline', secondary: true, onClick: () => receipt.value?.print(80) });
    list.push({ id: 'print-58', label: 'Print receipt (58 mm)', icon: 'mdi-printer-outline', secondary: true, onClick: () => receipt.value?.print(58) });
    list.push({ id: 'pdf', label: 'PDF', icon: 'mdi-file-pdf-box', secondary: true, onClick: openPdf });
  }
  if (o.status === 'DRAFT' && auth.hasPermission('pos.sell')) {
    list.push({ id: 'cancel', label: 'Cancel order', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
  }
  return list;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !order" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !order" icon="mdi-alert-circle-outline" title="The order could not be loaded" :description="loadError" />

    <template v-else-if="order">
      <RecordHeader
        :title="order.orderNumber ?? 'Order awaiting payment confirmation'"
        :subtitle="`${order.registerName}, ${formatDateTime(order.completedAt ?? order.createdAt)}`"
        :status="ORDER_STATUS_META[order.status]"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="order.status === 'DRAFT'" type="warning" variant="tonal" density="compact" class="mb-4">
        The non-cash payment is not confirmed yet. Stock has not been reduced and the sale has not been posted. Confirm it once the money is visible in the bank account or the QRIS merchant dashboard.
      </v-alert>
      <v-alert v-if="order.status === 'CANCELLED'" type="info" variant="tonal" density="compact" class="mb-4">Cancelled {{ formatDateTime(order.cancelledAt) }}: {{ order.cancelReason }}. No effect on stock or journal entries.</v-alert>

      <section class="wp-card mb-4">
        <dl class="wp-facts">
          <div><dt>Cashier</dt><dd>{{ order.cashierName ?? '—' }}</dd></div>
          <div>
            <dt>Customer</dt>
            <dd>
              <button
                v-if="order.customerId && order.customerName"
                type="button"
                class="link-btn"
                @click="openContact(order.customerId, order.customerName)"
              >
                {{ order.customerName }}
              </button>
              <template v-else>{{ order.customerName ?? 'Walk-in customer' }}</template>
            </dd>
          </div>
          <div><dt>Total</dt><dd>{{ formatIdr(order.totalAmount) }}</dd></div>
          <div v-if="Number(order.taxTotal)"><dt>VAT (PPN)</dt><dd>{{ formatIdr(order.taxTotal) }}</dd></div>
          <div v-if="Number(order.roundingAmount)"><dt>Cash rounding</dt><dd>{{ formatIdr(order.roundingAmount) }}, paid {{ formatIdr(order.paidAmount) }}</dd></div>
          <div v-if="Number(order.changeAmount)"><dt>Change</dt><dd>{{ formatIdr(order.changeAmount) }}</dd></div>
          <div v-if="Number(order.refundedAmount)"><dt>Refunded</dt><dd>{{ formatIdr(order.refundedAmount) }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Items</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Product</th><th class="wp-num">Quantity</th><th class="wp-num">Price</th><th class="wp-num">Discount</th><th v-if="hasTax">Tax</th><th class="wp-num">Amount</th><th class="wp-num">Refunded</th></tr>
            </thead>
            <tbody>
              <tr v-for="l in order.lines" :key="l.id">
                <td>
                  <div class="d-flex align-center gap-1">
                    <button
                      v-if="l.productId"
                      type="button"
                      class="link-btn wp-strong"
                      @click="openProduct(l.productId, l.productName)"
                    >
                      {{ l.productName }}
                    </button>
                    <span v-else class="wp-strong">{{ l.productName }}</span>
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
                          @click="openProduct(l.productId, l.productName)"
                        />
                      </template>
                    </v-tooltip>
                  </div>
                  <span v-if="l.productSku" class="wp-muted">, {{ l.productSku }}</span>
                  <span v-if="l.productType === 'SERVICE'" class="wp-muted">, service</span>
                </td>
                <td class="wp-num">{{ formatQty(l.quantity) }} <span class="wp-muted">{{ l.uomName }}</span></td>
                <td class="wp-num">{{ formatIdr(l.unitPrice) }}</td>
                <td class="wp-num">{{ Number(l.discountPercent) ? `${Number(l.discountPercent)}% (−${formatIdr(l.discountAmount)})` : '—' }}</td>
                <td v-if="hasTax">
                  <template v-if="l.taxCodeId">{{ l.taxName }}<div class="wp-muted wp-num">PPN {{ formatIdr(l.taxAmount) }}</div></template>
                  <span v-else class="wp-muted">—</span>
                </td>
                <td class="wp-num wp-strong">{{ formatIdr(l.totalAmount) }}</td>
                <td class="wp-num">{{ Number(l.refundedQuantity) ? formatQty(l.refundedQuantity) : '—' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td :colspan="hasTax ? 5 : 4">
                  Subtotal {{ formatIdr(order.subtotal) }}, Discount {{ formatIdr(order.discountTotal) }}<template v-if="hasTax">, untaxed {{ formatIdr(order.untaxedTotal) }}, PPN {{ formatIdr(order.taxTotal) }}</template>
                </td>
                <td class="wp-num">{{ formatIdr(order.totalAmount) }}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Payments</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Method</th><th class="wp-num">Amount</th><th class="wp-num">Tendered / change</th><th>Reference</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              <tr v-for="p in order.payments" :key="p.id">
                <td>{{ p.methodName }}</td>
                <td class="wp-num">{{ formatIdr(p.amount) }}</td>
                <td class="wp-num">{{ p.tenderedAmount ? `${formatIdr(p.tenderedAmount)} / ${formatIdr(p.changeAmount)}` : '—' }}</td>
                <td class="wp-muted">{{ p.reference ?? '—' }}</td>
                <td>
                  <ToneChip :tone="VERIFICATION_META[p.verificationStatus]" />
                  <div v-if="p.verifiedAt && p.methodType !== 'CASH'" class="wp-muted">{{ p.verifiedByName }}, {{ formatDateTime(p.verifiedAt) }}, manual</div>
                </td>
                <td>
                  <v-btn
                    v-if="p.verificationStatus === 'PENDING' && order.status === 'DRAFT' && auth.hasPermission('pos.payments.verify')"
                    size="small"
                    color="primary"
                    variant="flat"
                    class="text-none"
                    @click="startVerify(p)"
                  >
                    Confirm payment received
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="order.refunds.length" id="pos-refunds" class="wp-card mb-4">
        <h2 class="wp-section-title">Refunds</h2>
        <div v-for="r in order.refunds" :key="r.id" class="refund">
          <div class="refund-head">
            <span class="wp-code">{{ r.refundNumber }}</span>
            <span class="wp-muted">{{ formatDateTime(r.createdAt) }}, {{ r.createdByName ?? '—' }}, {{ r.methodName }}{{ r.reference ? `, ${r.reference}` : '' }}</span>
            <span class="wp-num wp-strong">−{{ formatIdr(r.amount) }}</span>
          </div>
          <p class="wp-hint">Reason: {{ r.reason }}</p>
          <ul class="refund-lines">
            <li v-for="l in r.lines" :key="l.orderLineId">{{ formatQty(l.quantity) }} × {{ l.productName }} — {{ formatIdr(l.amount) }}, {{ l.restock ? 'returned to stock' : 'not returned to stock' }}</li>
          </ul>
        </div>
      </section>

      <JournalEntriesPanel :entries="[...order.journalEntries, ...order.refunds.flatMap((r) => r.journalEntries)]" />

      <!-- Hidden thermal receipt used for printing -->
      <div class="print-source"><PosReceipt ref="receipt" :order="order" /></div>

      <ConfirmDialog
        :model-value="verifying !== null"
        title="Confirm the payment was received?"
        :message="verifying ? `${verifying.methodName} ${formatIdr(verifying.amount)}. Confirm only after the money is visible in the bank account or merchant dashboard. If this is the last pending payment, stock is reduced and the sale is posted.` : ''"
        confirm-text="Yes, payment received"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @update:model-value="(v: boolean) => !v && (verifying = null)"
        @confirm="confirmVerify"
      >
        <v-text-field v-model="reference" label="Reference number / transaction ID *" density="compact" variant="outlined" class="mt-3" maxlength="120" :hint="reference.trim().length < 3 ? 'At least 3 characters' : ''" persistent-hint />
      </ConfirmDialog>
      <ConfirmDialog
        v-model="cancelOpen"
        title="Cancel this order?"
        message="An order that is not completed is cancelled without any effect on stock or journal entries."
        confirm-text="Cancel order"
        cancel-text="Back"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelOrder"
      >
        <v-textarea v-model="cancelReason" label="Reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="cancelReason.trim().length < 3 ? 'At least 3 characters' : ''" persistent-hint />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.refund {
  padding: 10px 0;
  border-top: 1px solid var(--erp-divider);
}

.refund:first-of-type {
  border-top: none;
}

.refund-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}

.refund-head .wp-num {
  margin-left: auto;
}

.refund-lines {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.print-source {
  position: absolute;
  left: -10000px;
  top: 0;
}
</style>
