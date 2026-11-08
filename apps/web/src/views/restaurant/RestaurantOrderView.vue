<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CalculateRewardsResultDto, ContactListItemDto, PosCheckoutPaymentPayload, PosPaymentMethodDto, ProductListItemDto, RestaurantOrderDetailDto, RestaurantOrderListItemDto, RestaurantTableDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { contactsApiService } from '@/features/contacts/contacts.service';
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
const openTabPath = useTabNavigation('restaurant');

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
  if (await run(() => restaurantApi.pay(order.value!.id, { version: order.value!.version, sessionId: sessionId.value!, payments, ...(memberId.value ? { customerId: memberId.value } : {}), ...(rewards.value?.appliedCoupon ? { couponCode: rewards.value.appliedCoupon.code } : {}), ...(redeemPoints.value > 0 && rewards.value?.pointsToRedeem ? { loyaltyPointsSpent: rewards.value.pointsToRedeem } : {}) }))) payOpen.value = false;
  else payProblem.value = error.value;
}

const cancelOpen = ref(false);
const reason = ref('');
async function cancel() {
  if (reason.value.trim().length < 3) return;
  if (await run(() => restaurantApi.cancel(order.value!.id, order.value!.version, reason.value.trim()))) cancelOpen.value = false;
}

// Transfer table: move the whole order to a free table at once
const transferOpen = ref(false);
const freeTables = ref<RestaurantTableDto[]>([]);
const targetTableId = ref<string | null>(null);
async function openTransfer() {
  if (dirty.value && !(await saveLines())) return;
  targetTableId.value = null;
  try {
    freeTables.value = (await restaurantApi.getTables()).filter((t) => t.isActive && !t.activeOrder && t.id !== order.value!.tableId);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The tables could not be loaded';
    return;
  }
  transferOpen.value = true;
}
async function transfer() {
  if (!targetTableId.value) return;
  if (await run(() => restaurantApi.transferTable(order.value!.id, order.value!.version, targetTableId.value!))) transferOpen.value = false;
}
const tableOptions = computed(() => freeTables.value.map((t) => ({ value: t.id, title: `${t.name} (${t.areaName}, ${t.capacity} seats)` })));

// Split bill: equal parts, or pick the quantities that go to a new bill
const splitOpen = ref(false);
const splitMode = ref<'EQUAL' | 'LINES'>('EQUAL');
const splitParts = ref(2);
const splitQty = ref<Record<string, number>>({});
const splitResult = ref<Array<{ id: string; orderNumber: string }>>([]);
async function openSplit() {
  if (dirty.value && !(await saveLines())) return;
  splitMode.value = 'EQUAL';
  splitParts.value = 2;
  splitQty.value = {};
  splitResult.value = [];
  splitOpen.value = true;
}
const splitLines = computed(() => Object.entries(splitQty.value).filter(([, q]) => q > 0).map(([lineId, quantity]) => ({ lineId, quantity })));
const splitInvalid = computed(() => {
  if (splitMode.value === 'EQUAL') return splitParts.value < 2 || splitParts.value > 10;
  const o = order.value;
  if (!o || splitLines.value.length === 0) return true;
  // The first bill must keep at least one item
  return o.lines.every((l) => Number(splitQty.value[l.id] ?? 0) >= Number(l.quantity));
});
async function split() {
  busy.value = true;
  error.value = null;
  try {
    const res = await restaurantApi.split(order.value!.id, {
      version: order.value!.version,
      mode: splitMode.value,
      ...(splitMode.value === 'EQUAL' ? { parts: splitParts.value } : { lines: splitLines.value }),
    });
    set(res.order);
    splitResult.value = res.created;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The bill could not be split';
  } finally {
    busy.value = false;
  }
}
const openSplitOrder = (o: { id: string; orderNumber: string }) => {
  splitOpen.value = false;
  openTabPath(`/restaurant/orders/${o.id}`, o.orderNumber, 'mdi-receipt-text-outline', 'order', o.id);
};

// Member, voucher and points: the preview comes from the server, which recomputes the reward when the bill is charged
const members = ref<ContactListItemDto[]>([]);
const memberId = ref<string | null>(null);
const promoInput = ref('');
const appliedCode = ref<string | null>(null);
const redeemPoints = ref(0);
const rewards = ref<CalculateRewardsResultDto | null>(null);
const rewardNote = ref<string | null>(null);
let rewardTimer: ReturnType<typeof setTimeout> | undefined;
contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }).then((c) => (members.value = c.data)).catch(() => (members.value = []));
function refreshRewards() {
  clearTimeout(rewardTimer);
  const total = Number(order.value?.estimatedTotal ?? 0);
  if (!order.value || order.value.status !== 'OPEN' || total <= 0) {
    rewards.value = null;
    return;
  }
  rewardTimer = setTimeout(async () => {
    try {
      rewards.value = await posApi.calculateRewards({ subtotal: total, customerId: memberId.value, promoCode: appliedCode.value, pointsToRedeem: memberId.value ? redeemPoints.value : 0 });
      rewardNote.value = null;
      if (appliedCode.value && !rewards.value.appliedCoupon) {
        rewardNote.value = rewards.value.couponMessage ?? 'The voucher could not be applied';
        appliedCode.value = null;
      }
    } catch {
      rewards.value = null;
    }
  }, 250);
}
watch([() => order.value?.estimatedTotal, memberId, appliedCode, redeemPoints], refreshRewards);
watch(memberId, () => (redeemPoints.value = 0));
function applyVoucher() {
  const code = promoInput.value.trim().toUpperCase();
  if (!code) return;
  rewardNote.value = null;
  appliedCode.value = code;
  promoInput.value = '';
}
const memberOptions = computed(() => members.value.map((c) => ({ value: c.id, title: c.name })));
const rewardCents = computed(() => Math.round((rewards.value?.totalDiscount ?? 0) * 100));

// Merge bills: the items and kitchen tickets of another open order of the same register move into this one
const mergeOpen = ref(false);
const mergeCandidates = ref<RestaurantOrderListItemDto[]>([]);
const mergeSourceId = ref<string | null>(null);
async function openMerge() {
  if (dirty.value && !(await saveLines())) return;
  mergeSourceId.value = null;
  try {
    const page = await restaurantApi.getOrders({ status: 'OPEN', limit: 100 });
    mergeCandidates.value = page.items.filter((o) => o.id !== order.value!.id && o.registerName === order.value!.registerName);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The orders could not be loaded';
    return;
  }
  mergeOpen.value = true;
}
async function merge() {
  if (!mergeSourceId.value) return;
  if (await run(() => restaurantApi.merge(order.value!.id, order.value!.version, mergeSourceId.value!))) mergeOpen.value = false;
}
const mergeOptions = computed(() => mergeCandidates.value.map((o) => ({ value: o.id, title: `${o.orderNumber}, ${o.type === 'DINE_IN' ? `table ${o.tableName}` : 'takeaway'}, ${formatIdr(o.estimatedTotal)}` })));

const totalCents = computed(() => Math.max(0, Math.round(Number(order.value?.estimatedTotal ?? 0) * 100) - rewardCents.value));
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
    if (o.type === 'DINE_IN') list.push({ id: 'transfer', label: 'Transfer table', icon: 'mdi-swap-horizontal', disabled: busy.value, onClick: openTransfer });
    list.push({ id: 'merge', label: 'Merge bill', icon: 'mdi-call-merge', disabled: busy.value, onClick: openMerge });
    list.push({ id: 'split', label: 'Split bill', icon: 'mdi-call-split', disabled: busy.value || lines.value.length === 0, onClick: openSplit });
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
          <div v-if="editable" class="loyalty-box mt-4" aria-label="Member and voucher">
            <h3 class="wp-section-title">Member and voucher</h3>
            <div class="wp-form-grid">
              <v-autocomplete v-model="memberId" :items="memberOptions" label="Member (optional)" clearable density="compact" variant="outlined" hide-details />
              <v-text-field v-if="memberId" v-model.number="redeemPoints" type="number" min="0" :max="rewards?.customerPoints ?? 0" :label="`Redeem points (has ${rewards?.customerPoints ?? 0})`" density="compact" variant="outlined" hide-details />
            </div>
            <form class="voucher-row mt-3" @submit.prevent="applyVoucher">
              <v-text-field v-model="promoInput" label="Voucher code" density="compact" variant="outlined" hide-details autocomplete="off" />
              <v-btn variant="outlined" color="primary" class="text-none" type="submit" :disabled="!promoInput.trim()">Apply</v-btn>
            </form>
            <p v-if="rewardNote" class="wp-hint mt-2">{{ rewardNote }}</p>
            <div v-if="rewards?.appliedPromo || rewards?.appliedCoupon" class="mt-3 chips">
              <v-chip v-if="rewards?.appliedPromo" size="small" variant="tonal" color="primary">{{ rewards.appliedPromo.programName }} −{{ formatIdr(rewards.appliedPromo.discountAmount) }}</v-chip>
              <v-chip v-if="rewards?.appliedCoupon" size="small" variant="tonal" color="primary" closable @click:close="appliedCode = null">{{ rewards.appliedCoupon.code }} {{ rewards.appliedCoupon.bonusPoints ? `+${rewards.appliedCoupon.bonusPoints} pts` : `−${formatIdr(rewards.appliedCoupon.discountAmount)}` }}</v-chip>
            </div>
            <p v-if="rewardCents > 0" class="wp-strong mt-3">To pay {{ formatIdr(totalCents / 100) }} after rewards</p>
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
      <v-dialog v-model="mergeOpen" max-width="460">
        <v-card rounded="lg">
          <v-card-title class="pt-5 px-6">Merge another bill into this one</v-card-title>
          <v-card-text>
            <p class="wp-hint mb-3">Its items and kitchen tickets move here and the other order is closed. Only unpaid orders of this register are listed.</p>
            <v-select v-model="mergeSourceId" :items="mergeOptions" label="Order to merge *" density="compact" variant="outlined" hide-details="auto" no-data-text="No other open order" />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="mergeOpen = false">Back</v-btn>
            <v-btn color="primary" variant="flat" class="text-none" :loading="busy" :disabled="!mergeSourceId" @click="merge">Merge</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <v-dialog v-model="transferOpen" max-width="460">
        <v-card rounded="lg">
          <v-card-title class="pt-5 px-6">Transfer to another table</v-card-title>
          <v-card-text>
            <p class="wp-hint mb-3">The whole order, its kitchen tickets and its bill move to the table you choose. Only free tables are listed.</p>
            <v-select v-model="targetTableId" :items="tableOptions" label="New table *" density="compact" variant="outlined" hide-details="auto" :no-data-text="'No free table'" />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="transferOpen = false">Back</v-btn>
            <v-btn color="primary" variant="flat" class="text-none" :loading="busy" :disabled="!targetTableId" @click="transfer">Transfer</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <v-dialog v-model="splitOpen" max-width="600">
        <v-card rounded="lg">
          <v-card-title class="pt-5 px-6">Split bill</v-card-title>
          <v-card-text v-if="splitResult.length === 0">
            <v-btn-toggle v-model="splitMode" mandatory density="comfortable" variant="outlined" divided color="primary" class="mb-4 split-toggle" aria-label="Split method">
              <v-btn value="EQUAL" class="text-none">Equal parts</v-btn>
              <v-btn value="LINES" class="text-none">By item</v-btn>
            </v-btn-toggle>
            <template v-if="splitMode === 'EQUAL'">
              <p class="wp-hint mb-3">Every item is divided into equal parts. The order keeps the first part; each other part becomes a new bill at the same table.</p>
              <v-text-field v-model.number="splitParts" type="number" min="2" max="10" step="1" label="Number of bills" density="compact" variant="outlined" hide-details="auto" style="max-width: 200px" />
            </template>
            <template v-else>
              <p class="wp-hint mb-3">Enter how many of each item move to the new bill. The rest stays on this order.</p>
              <div class="wp-table-scroll">
              <table class="wp-table split-table">
                <thead><tr><th>Menu</th><th>Ordered</th><th style="width: 110px">Move</th></tr></thead>
                <tbody>
                  <tr v-for="l in order.lines" :key="l.id">
                    <td class="wp-strong">{{ l.productName }}</td>
                    <td>{{ formatQty(l.quantity) }}</td>
                    <td><input v-model.number="splitQty[l.id]" class="qty" type="number" min="0" :max="Number(l.quantity)" step="1" :aria-label="`Quantity to move ${l.productName}`" /></td>
                  </tr>
                </tbody>
              </table>
              </div>
            </template>
          </v-card-text>
          <v-card-text v-else>
            <p class="mb-3">The bill was split. Each new bill is charged on its own and prints its own receipt.</p>
            <div v-for="c in splitResult" :key="c.id" class="ticket">
              <span class="wp-code">{{ c.orderNumber }}</span>
              <v-btn size="small" variant="text" color="primary" class="text-none" @click="openSplitOrder(c)">Open</v-btn>
            </div>
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="splitOpen = false">{{ splitResult.length ? 'Close' : 'Back' }}</v-btn>
            <v-btn v-if="splitResult.length === 0" color="primary" variant="flat" class="text-none" :loading="busy" :disabled="splitInvalid" @click="split">Split</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <ConfirmDialog v-model="cancelOpen" title="Cancel this order?" message="Kitchen tickets that are not served yet are cancelled too and the table is freed." confirm-text="Cancel order" cancel-text="Back" color="error" icon="mdi-cancel" :loading="busy" @confirm="cancel">
        <v-textarea v-model="reason" label="Reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.loyalty-box {
  padding-top: 12px;
  border-top: 1px solid var(--erp-divider);
}

.voucher-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.split-table {
  min-width: 0;
}

.split-toggle :deep(.v-btn--active) {
  background-color: var(--erp-action);
  color: #fff;
  font-weight: 600;
}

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
