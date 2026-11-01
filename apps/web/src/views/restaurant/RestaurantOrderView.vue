<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosCheckoutPaymentPayload, PosPaymentMethodDto, ProductListItemDto, RestaurantOrderDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { productsApiService } from '@/features/products/products.service';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { TICKET_STATUS } from '@/features/restaurant/restaurant.meta';
import PosPaymentDialog from '@/features/pos/components/PosPaymentDialog.vue';
import { posApi } from '@/features/pos/api/pos.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatDateTime, formatQty } from '@/features/pos/pos.meta';

interface DraftLine {
  id?: string;
  productId: string;
  productName: string;
  quantity: number;
  sent: number;
  note: string;
}

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();

const order = ref<RestaurantOrderDetailDto | null>(null);
const lines = ref<DraftLine[]>([]);
const dirty = ref(false);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref(false);
const menu = ref<ProductListItemDto[]>([]);
const search = ref('');
const canManage = computed(() => auth.hasPermission('restaurant.orders.manage'));
const editable = computed(() => order.value?.status === 'OPEN' && !order.value.posOrderId && canManage.value);

function set(o: RestaurantOrderDetailDto) {
  order.value = o;
  lines.value = o.lines.map((l) => ({ id: l.id, productId: l.productId, productName: l.productName, quantity: Number(l.quantity), sent: Number(l.sentQuantity), note: l.note ?? '' }));
  dirty.value = false;
  workspace.updateTabTitle(`restaurant:order:${o.id}`, o.orderNumber);
}

async function load() {
  loading.value = true;
  try {
    set(await restaurantApi.getOrder(route.params.id as string));
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The order could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'restaurant-order' && load(), { immediate: true });

async function searchMenu() {
  const res = await productsApiService.getProducts({ isActive: true, search: search.value.trim() || undefined, limit: 30 }).catch(() => ({ data: [] as ProductListItemDto[] }));
  menu.value = res.data;
}
watch(search, searchMenu, { immediate: true });

function add(p: ProductListItemDto) {
  if (!editable.value) return;
  const unsent = lines.value.find((l) => l.productId === p.id && !l.note);
  if (unsent) unsent.quantity += 1;
  else lines.value.push({ productId: p.id, productName: p.name, quantity: 1, sent: 0, note: '' });
  dirty.value = true;
}

async function run(action: () => Promise<RestaurantOrderDetailDto>) {
  busy.value = true;
  error.value = null;
  try {
    set(await action());
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The action could not be completed';
    return false;
  } finally {
    busy.value = false;
  }
}

const saveLines = () =>
  run(() => restaurantApi.setLines(order.value!.id, { version: order.value!.version, lines: lines.value.filter((l) => l.quantity > 0).map((l) => ({ id: l.id, productId: l.productId, quantity: l.quantity, note: l.note.trim() || null })) }));

// One key per "send" click; a retry after a lost response reuses it and cannot print a second ticket
let sendKey: string | null = null;
async function sendToKitchen() {
  if (dirty.value && !(await saveLines())) return;
  sendKey ??= crypto.randomUUID();
  if (await run(() => restaurantApi.send(order.value!.id, order.value!.version, sendKey!))) sendKey = null;
}
const unsentCount = computed(() => lines.value.reduce((s, l) => s + Math.max(0, l.quantity - l.sent), 0));

// Payment through the POS register of the order
const payOpen = ref(false);
const methods = ref<PosPaymentMethodDto[]>([]);
const sessionId = ref<string | null>(null);
/** The register's cash rounding (Phase 17.2c), applied by the POS checkout to all-cash payments */
const cashRoundingStep = ref(0);
const payProblem = ref<string | null>(null);
async function openPay() {
  if (dirty.value && !(await saveLines())) return;
  payProblem.value = null;
  try {
    const [register, m] = await Promise.all([posApi.getRegister(order.value!.registerId), posApi.getPaymentMethods()]);
    methods.value = m;
    cashRoundingStep.value = register.cashRoundingStep;
    sessionId.value = register.activeSession?.status === 'OPEN' ? register.activeSession.id : null;
    if (!sessionId.value) payProblem.value = `Register ${register.name} has no open session. Open a session in Point of Sale first.`;
  } catch (err) {
    payProblem.value = err instanceof Error ? err.message : 'The register could not be loaded';
  }
  payOpen.value = true;
}
async function pay(payments: PosCheckoutPaymentPayload[]) {
  if (await run(() => restaurantApi.pay(order.value!.id, { version: order.value!.version, sessionId: sessionId.value!, payments }))) payOpen.value = false;
  else payProblem.value = error.value;
}

const cancelOpen = ref(false);
const reason = ref('');
async function cancel() {
  if (reason.value.trim().length < 3) return;
  if (await run(() => restaurantApi.cancel(order.value!.id, order.value!.version, reason.value.trim()))) cancelOpen.value = false;
}

const totalCents = computed(() => Math.round(Number(order.value?.estimatedTotal ?? 0) * 100));
const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [
    { id: `rst-tickets-${o.id}`, icon: 'mdi-chef-hat', label: 'Kitchen Tickets', count: o.tickets.length, to: '/restaurant/kitchen', module: 'restaurant', permission: 'restaurant.read' },
  ];
  // The POS order exists only once the order has been charged
  if (o.posOrderId) {
    items.push({ id: `rst-pos-${o.id}`, icon: 'mdi-cash-register', label: 'POS Order', count: o.posOrderNumber ?? 'pending', to: `/pos/orders/${o.posOrderId}`, module: 'pos', permission: 'pos.read' });
  }
  return items;
});

const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
const STEPS: RecordStep[] = [
  { key: 'OPEN', label: 'Open' },
  { key: 'PAID', label: 'Paid' },
];

/** Next step: send new items to the kitchen, then charge; once charged in POS, check the payment. */
const actions = computed<RecordAction[]>(() => {
  const o = order.value;
  if (!o || o.status !== 'OPEN' || !canManage.value) return [];
  const list: RecordAction[] = [
    { id: 'send', label: `Send to kitchen (${formatQty(unsentCount.value)})`, icon: 'mdi-chef-hat', primary: unsentCount.value > 0 && !o.posOrderId, loading: busy.value, disabled: unsentCount.value === 0 || Boolean(o.posOrderId), onClick: sendToKitchen },
  ];
  if (!o.posOrderId) {
    list.push({ id: 'charge', label: 'Charge', icon: 'mdi-cash-register', primary: unsentCount.value === 0, disabled: busy.value || lines.value.length === 0 || !auth.hasPermission('pos.sell'), onClick: openPay });
    list.push({ id: 'cancel', label: 'Cancel order', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
  } else {
    list.push({ id: 'settle', label: 'Check payment', icon: 'mdi-refresh', primary: true, loading: busy.value, onClick: () => run(() => restaurantApi.settle(o.id)) });
  }
  return list;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !order" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !order" icon="mdi-alert-circle-outline" title="The order could not be loaded" :description="error" />
    <template v-else-if="order">
      <RecordHeader
        :title="order.orderNumber"
        :subtitle="order.type === 'DINE_IN' ? `Table ${order.tableName}, ${order.guestCount} guests, ${order.registerName}` : `Takeaway${order.customerName ? `, ${order.customerName}` : ''}, ${order.registerName}`"
        :status="order.status === 'CANCELLED' ? CANCELLED_TONE : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="order.status === 'CANCELLED' ? [] : STEPS"
        :current-step="order.status"
      />
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert v-if="order.posOrderId && order.status === 'OPEN'" type="warning" variant="tonal" density="compact" class="mb-4">
        Charged in Point of Sale ({{ order.posOrderNumber ?? 'awaiting bank transfer/QRIS confirmation' }}). The order is done once the POS order is completed; click Check payment after the money is confirmed.
      </v-alert>
      <v-alert v-if="order.status === 'CANCELLED'" type="info" variant="tonal" density="compact" class="mb-4">Cancelled: {{ order.cancelReason }}</v-alert>

      <div class="workspace">
        <section v-if="editable" class="wp-card" aria-label="Menu">
          <h2 class="wp-section-title">Menu</h2>
          <SearchField v-model="search" placeholder="Search menu…" />
          <div class="menu mt-3">
            <button v-for="p in menu" :key="p.id" type="button" class="menu-item" @click="add(p)">
              <span class="wp-strong">{{ p.name }}</span>
              <span class="wp-muted">{{ formatIdr(p.salePrice) }}{{ p.productType === 'SERVICE' ? '' : ', goods' }}</span>
            </button>
          </div>
        </section>

        <section class="wp-card" aria-label="Order">
          <h2 class="wp-section-title">Order (estimate {{ formatIdr(order.estimatedTotal) }})</h2>
          <p v-if="lines.length === 0" class="wp-hint">Choose menu items to start.</p>
          <table v-else class="wp-table">
            <thead><tr><th>Menu</th><th class="wp-num" style="width: 120px">Quantity</th><th style="width: 30%">Note</th><th class="wp-num">Sent</th><th /></tr></thead>
            <tbody>
              <tr v-for="(l, i) in lines" :key="l.id ?? `new-${i}`">
                <td class="wp-strong">{{ l.productName }}</td>
                <td class="wp-num">
                  <input v-if="editable" v-model.number="l.quantity" class="qty" type="number" :min="l.sent || 0" step="1" :aria-label="`Quantity ${l.productName}`" @input="dirty = true" />
                  <span v-else>{{ formatQty(l.quantity) }}</span>
                </td>
                <td>
                  <input v-if="editable && l.sent === 0" v-model="l.note" class="note" maxlength="200" placeholder="e.g. not spicy" :aria-label="`Note ${l.productName}`" @input="dirty = true" />
                  <span v-else class="wp-muted">{{ l.note || '—' }}</span>
                </td>
                <td class="wp-num wp-muted">{{ formatQty(l.sent) }}</td>
                <td><v-btn v-if="editable && l.sent === 0" icon="mdi-close" size="small" variant="text" :aria-label="`Remove ${l.productName}`" @click="lines.splice(i, 1); dirty = true" /></td>
              </tr>
            </tbody>
          </table>
          <div v-if="editable && dirty" class="wp-toolbar mt-3">
            <span class="wp-muted">Unsaved changes</span>
            <v-spacer />
            <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="busy" @click="saveLines">Save order</v-btn>
          </div>
          <p class="wp-hint mt-2">Items already sent to the kitchen cannot be reduced; cancel their ticket from the kitchen screen if needed.</p>
        </section>
      </div>

      <section v-if="order.tickets.length" class="wp-card mt-4" aria-label="Kitchen tickets">
        <h2 class="wp-section-title">Kitchen tickets</h2>
        <div v-for="t in order.tickets" :key="t.id" class="ticket">
          <span class="wp-code">{{ t.ticketNumber }}</span>
          <ToneChip :tone="TICKET_STATUS[t.status]" />
          <span class="wp-muted">{{ formatDateTime(t.createdAt) }}, {{ t.lines.map((l) => `${formatQty(l.quantity)}× ${l.productName}`).join(', ') }}</span>
        </div>
      </section>

      <PosPaymentDialog
        v-model="payOpen"
        :total-cents="totalCents"
        :cash-rounding-step="cashRoundingStep"
        :methods="methods"
        :can-verify="auth.hasPermission('pos.payments.verify')"
        :busy="busy"
        :disabled="!sessionId"
        :disabled-reason="payProblem"
        @submit="pay"
      />
      <ConfirmDialog v-model="cancelOpen" title="Cancel this order?" message="Kitchen tickets that are not served yet are cancelled too and the table is freed." confirm-text="Cancel order" cancel-text="Back" color="error" icon="mdi-cancel" :loading="busy" @confirm="cancel">
        <v-textarea v-model="reason" label="Reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: minmax(260px, 1fr) minmax(360px, 2fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 960px) {
  .workspace {
    grid-template-columns: 1fr;
  }
}

.menu {
  display: grid;
  gap: 6px;
  max-height: 60vh;
  overflow-y: auto;
}

.menu-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 8px 10px;
  text-align: left;
  background: none;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  cursor: pointer;
}

.menu-item:hover {
  background-color: var(--erp-hover);
}

.menu-item:focus-visible,
.qty:focus-visible,
.note:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.qty {
  width: 72px;
  text-align: left;
  padding: 4px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
}

.note {
  width: 100%;
  padding: 4px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-size: 13px;
}

.ticket {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--erp-divider);
}
</style>
