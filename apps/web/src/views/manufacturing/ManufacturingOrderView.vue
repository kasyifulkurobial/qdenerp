<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { MrpBomListItemDto, MrpProductionDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { PRODUCTION_STATUS, PRODUCTION_STEPS, WORK_ORDER_STATUS } from '@/features/manufacturing/manufacturing.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatDateTime, formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();
const open = useTabNavigation('manufacturing');
const openStock = useTabNavigation('inventory');

const id = computed(() => (route.params.id as string | undefined) ?? null);
const isNew = computed(() => !id.value || id.value === 'new');
const canManage = computed(() => auth.hasPermission('manufacturing.orders.manage'));

const order = ref<MrpProductionDetailDto | null>(null);
const boms = ref<MrpBomListItemDto[]>([]);
const locations = ref<Array<{ value: string; title: string }>>([]);
const loading = ref(true);
const busy = ref(false);
const error = ref<string | null>(null);
const dirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(dirty, discardOpen);

const form = reactive({ productId: null as string | null, bomId: null as string | null, quantity: 1, componentLocationId: null as string | null, finishedLocationId: null as string | null, scheduledDate: new Date().toISOString().slice(0, 10), notes: '' });
const editable = computed(() => canManage.value && (isNew.value || order.value?.status === 'DRAFT'));

const products = computed(() => {
  const seen = new Map<string, string>();
  for (const b of boms.value) if (!seen.has(b.productId)) seen.set(b.productId, b.productSku ? `[${b.productSku}] ${b.productName}` : b.productName);
  return Array.from(seen, ([value, title]) => ({ value, title }));
});
const bomOptions = computed(() => boms.value.filter((b) => b.productId === form.productId).map((b) => ({ value: b.id, title: `${b.code} (${formatQty(b.quantity)} ${b.uomSymbol} per run)` })));
watch(() => form.productId, () => {
  if (!bomOptions.value.some((o) => o.value === form.bomId)) form.bomId = bomOptions.value[0]?.value ?? null;
});
const uomSymbol = computed(() => boms.value.find((b) => b.id === form.bomId)?.uomSymbol ?? order.value?.uomSymbol ?? '');

function fill(o: MrpProductionDetailDto) {
  order.value = o;
  Object.assign(form, { productId: o.productId, bomId: o.bomId, quantity: Number(o.quantity), componentLocationId: o.componentLocationId, finishedLocationId: o.finishedLocationId, scheduledDate: o.scheduledDate.slice(0, 10), notes: o.notes ?? '' });
  produced.value = Number(o.quantity);
  resetConsumption();
  dirty.value = false;
  workspace.updateTabTitle(`manufacturing:order:${o.id}`, o.number);
}

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const [b, l] = await Promise.all([manufacturingApi.getBoms(), inventoryApi.getLocations()]);
    boms.value = b;
    locations.value = l.filter((x) => x.type === 'INTERNAL').map((x) => ({ value: x.id, title: `${x.code} — ${x.name}` }));
    if (isNew.value) {
      form.componentLocationId = locations.value[0]?.value ?? null;
      form.finishedLocationId = locations.value[1]?.value ?? locations.value[0]?.value ?? null;
      order.value = null;
    } else {
      fill(await manufacturingApi.getOrder(id.value!));
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The order could not be loaded';
  } finally {
    loading.value = false;
    dirty.value = false;
  }
}
onMounted(load);
watch(() => route.params.id, (v, old) => v !== old && route.name === 'manufacturing-order' && load());

const touch = () => (dirty.value = true);

async function run(action: () => Promise<MrpProductionDetailDto>) {
  busy.value = true;
  error.value = null;
  try {
    fill(await action());
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The action could not be completed';
    return false;
  } finally {
    busy.value = false;
  }
}

const payload = () => ({ productId: form.productId!, bomId: form.bomId, quantity: Number(form.quantity), componentLocationId: form.componentLocationId!, finishedLocationId: form.finishedLocationId!, scheduledDate: form.scheduledDate ? new Date(form.scheduledDate).toISOString() : null, notes: form.notes.trim() || null });

async function save() {
  if (!form.productId || !form.componentLocationId || !form.finishedLocationId || !(Number(form.quantity) > 0)) {
    error.value = 'Choose the product, enter a quantity and pick both locations';
    return;
  }
  if (isNew.value) {
    busy.value = true;
    error.value = null;
    try {
      const created = await manufacturingApi.createOrder(payload());
      dirty.value = false;
      router.replace(`/manufacturing/orders/${created.id}`);
      open(`/manufacturing/orders/${created.id}`, created.number, 'mdi-clipboard-list-outline', 'order', created.id);
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'The order could not be created';
    } finally {
      busy.value = false;
    }
    return;
  }
  await run(() => manufacturingApi.updateOrder(order.value!.id, { ...payload(), version: order.value!.version }));
}

// Done: what was produced and what was really consumed (defaults to the plan scaled to the produced quantity)
const produced = ref(1);
const consumed = ref<Record<string, number>>({});
function resetConsumption() {
  const o = order.value;
  if (!o) return;
  const scale = Number(o.quantity) > 0 ? produced.value / Number(o.quantity) : 1;
  consumed.value = Object.fromEntries(o.components.map((c) => [c.id, Math.round(Number(c.plannedQuantity) * scale * 10000) / 10000]));
}
watch(produced, resetConsumption);
const doneOpen = ref(false);
const backorder = ref(true);

// Scrap a component while the order runs
const scrapOpen = ref(false);
const scrapForm = reactive({ productId: null as string | null, quantity: 1, reason: '', lotId: null as string | null });
const scrapLots = ref<Array<{ value: string; title: string }>>([]);
const scrapTracked = computed(() => (order.value?.components ?? []).find((c) => c.productId === scrapForm.productId)?.tracking ?? 'NONE');
watch(() => scrapForm.productId, async (id) => {
  scrapForm.lotId = null;
  scrapLots.value = [];
  if (!id || scrapTracked.value === 'NONE') return;
  const res = await inventoryApi.getLots({ productId: id, limit: 100 }).catch(() => null);
  scrapLots.value = (res?.items ?? []).filter((l) => Number(l.onHandQuantity) > 0).map((l) => ({ value: l.id, title: `${l.lotNumber} (${formatQty(l.onHandQuantity)} on hand${l.expirationDate ? `, exp. ${formatDateTime(l.expirationDate)}` : ''})` }));
});
const scrapOptions = computed(() => (order.value?.components ?? []).map((c) => ({ value: c.productId, title: c.productName })));
async function scrap() {
  if (!scrapForm.productId || !(Number(scrapForm.quantity) > 0) || (scrapTracked.value !== 'NONE' && !scrapForm.lotId)) return;
  if (await run(() => manufacturingApi.scrap(order.value!.id, { productId: scrapForm.productId!, quantity: Number(scrapForm.quantity), lotId: scrapForm.lotId, reason: scrapForm.reason.trim() || null }))) scrapOpen.value = false;
}

// Worker time: clock in and out of a work order
const myId = computed(() => auth.user?.id ?? null);
const clockedIn = (w: MrpProductionDetailDto['workOrders'][number]) => w.times.some((t) => !t.finishedAt && t.userId === myId.value);
const finishedLot = ref('');
const workable = computed(() => canManage.value && (order.value?.status === 'CONFIRMED' || order.value?.status === 'IN_PROGRESS'));
const pendingWorkOrders = computed(() => order.value?.workOrders.filter((w) => w.status !== 'DONE').length ?? 0);
const shortages = computed(() => (order.value?.components ?? []).filter((c) => Number(c.availableQuantity) < (consumed.value[c.id] ?? 0)));
const minutes = ref<Record<string, number | undefined>>({});

async function finishOrder() {
  const o = order.value!;
  const ok = await run(() => manufacturingApi.done(o.id, { version: o.version, producedQuantity: Number(produced.value), createBackorder: backorder.value && Number(produced.value) < Number(o.quantity), ...(finishedLot.value.trim() ? { finishedLotNumber: finishedLot.value.trim() } : {}), components: o.components.map((c) => ({ id: c.id, consumedQuantity: Number(consumed.value[c.id] ?? 0) })) }));
  if (ok) doneOpen.value = false;
}

const cancelOpen = ref(false);
const reason = ref('');
async function cancel() {
  if (reason.value.trim().length < 3) return;
  if (await run(() => manufacturingApi.cancel(order.value!.id, order.value!.version, reason.value.trim()))) cancelOpen.value = false;
}

const actions = computed<RecordAction[]>(() => {
  const o = order.value;
  if (!o || !canManage.value) return [];
  const list: RecordAction[] = [];
  if (o.status === 'DRAFT') list.push({ id: 'confirm', label: 'Confirm', icon: 'mdi-check', primary: !dirty.value, disabled: busy.value || dirty.value, onClick: () => run(() => manufacturingApi.confirm(o.id, o.version)) });
  if (o.status === 'CONFIRMED') list.push({ id: 'start', label: 'Start', icon: 'mdi-play-outline', disabled: busy.value, onClick: () => run(() => manufacturingApi.start(o.id, o.version)) });
  if ((o.status === 'CONFIRMED' || o.status === 'IN_PROGRESS') && o.components.some((c) => Number(c.reservedQuantity) < Number(c.plannedQuantity))) {
    list.push({ id: 'reserve', label: 'Check availability', icon: 'mdi-package-variant-closed-check', disabled: busy.value, onClick: () => run(() => manufacturingApi.reserve(o.id)) });
  }
  if (o.status === 'CONFIRMED' || o.status === 'IN_PROGRESS') {
    list.push({ id: 'done', label: 'Mark done', icon: 'mdi-check-all', primary: true, disabled: busy.value || pendingWorkOrders.value > 0, onClick: () => (doneOpen.value = true) });
  }
  if (o.status === 'CONFIRMED' || o.status === 'IN_PROGRESS') list.push({ id: 'scrap', label: 'Scrap a component', icon: 'mdi-delete-alert-outline', secondary: true, disabled: busy.value, onClick: () => { scrapForm.productId = o.components[0]?.productId ?? null; scrapForm.quantity = 1; scrapForm.reason = ''; scrapForm.lotId = null; scrapOpen.value = true; } });
  if (o.status !== 'DONE' && o.status !== 'CANCELLED') list.push({ id: 'cancel', label: 'Cancel order', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
  return list;
});

const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [];
  if (o.backorderOfId) items.push({ id: `mrp-parent-${o.id}`, icon: 'mdi-source-branch', label: 'Backorder of', count: o.backorderOfNumber, onClick: () => open(`/manufacturing/orders/${o.backorderOfId}`, o.backorderOfNumber ?? 'Order', 'mdi-clipboard-list-outline', 'order', o.backorderOfId!) });
  for (const b of o.backorders) items.push({ id: `mrp-backorder-${b.id}`, icon: 'mdi-source-branch', label: 'Backorder', count: b.number, onClick: () => open(`/manufacturing/orders/${b.id}`, b.number, 'mdi-clipboard-list-outline', 'order', b.id) });
  if (o.status !== 'DONE') return items;
  if (o.consumeOperationId) items.push({ id: `mrp-consume-${o.id}`, icon: 'mdi-package-down', label: 'Components used', count: o.consumeOperationNumber, onClick: () => openStock(`/inventory/operations/${o.consumeOperationId}`, o.consumeOperationNumber ?? 'Operation', 'mdi-swap-horizontal', 'operation', o.consumeOperationId!), module: 'inventory', permission: 'inventory.read' });
  if (o.produceOperationId) items.push({ id: `mrp-produce-${o.id}`, icon: 'mdi-package-up', label: 'Finished goods', count: o.produceOperationNumber, onClick: () => openStock(`/inventory/operations/${o.produceOperationId}`, o.produceOperationNumber ?? 'Operation', 'mdi-swap-horizontal', 'operation', o.produceOperationId!), module: 'inventory', permission: 'inventory.read' });
  return items;
});

const CANCELLED_TONE = PRODUCTION_STATUS.CANCELLED;
const discard = () => (dirty.value ? (discardOpen.value = true) : tabBack(() => router.push('/manufacturing/orders')));
function confirmDiscard() {
  if (leaveGuard.leave()) return;
  dirty.value = false;
  discardOpen.value = false;
  tabBack(() => router.push('/manufacturing/orders'));
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !order && !isNew" icon="mdi-alert-circle-outline" title="The order could not be loaded" :description="error" />
    <template v-else>
      <PageHeader v-if="isNew" title="New manufacturing order" subtitle="The components and work orders come from the bill of materials, scaled to the quantity.">
        <template #actions>
          <v-btn variant="outlined" class="text-none" :disabled="busy" @click="discard">Discard</v-btn>
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="busy" @click="save">Save</v-btn>
        </template>
      </PageHeader>
      <RecordHeader
        v-else-if="order"
        :title="order.number"
        :subtitle="`${order.productName}, ${formatQty(order.quantity)} ${order.uomSymbol}${order.subcontractorName ? `, subcontracted to ${order.subcontractorName}` : ''}${order.origin ? `, for ${order.origin}` : ''}${order.bomRevision ? `, recipe revision ${order.bomRevision}` : ''}`"
        :status="order.status === 'CANCELLED' ? CANCELLED_TONE : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="order.status === 'CANCELLED' ? [] : PRODUCTION_STEPS"
        :current-step="order.status"
      />
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert v-if="order?.status === 'CANCELLED'" type="info" variant="tonal" density="compact" class="mb-4">Cancelled: {{ order.cancelReason }}</v-alert>
      <v-alert v-if="isNew && boms.length === 0" type="info" variant="tonal" density="compact" class="mb-4">There is no bill of materials yet. Create one under Bills of Materials first.</v-alert>

      <section class="wp-card mb-4" aria-label="Order">
        <h2 class="wp-section-title">Order</h2>
        <div class="wp-form-grid">
          <v-select v-model="form.productId" :items="products" label="Product *" density="comfortable" variant="outlined" :readonly="!editable" :disabled="!isNew && !editable" @update:model-value="touch" />
          <v-select v-model="form.bomId" :items="bomOptions" label="Bill of materials *" density="comfortable" variant="outlined" :readonly="!editable" @update:model-value="touch" />
          <v-text-field v-model.number="form.quantity" type="number" min="0" step="any" :label="`Quantity to produce * (${uomSymbol})`" density="comfortable" variant="outlined" :readonly="!editable" @update:model-value="touch" />
          <v-text-field v-model="form.scheduledDate" type="date" label="Scheduled date" density="comfortable" variant="outlined" :readonly="!editable" @update:model-value="touch" />
          <v-select v-model="form.componentLocationId" :items="locations" label="Components taken from *" density="comfortable" variant="outlined" :readonly="!editable" @update:model-value="touch" />
          <v-select v-model="form.finishedLocationId" :items="locations" label="Finished goods go to *" density="comfortable" variant="outlined" :readonly="!editable" @update:model-value="touch" />
          <v-text-field v-model="form.notes" label="Notes" maxlength="1000" density="comfortable" variant="outlined" :readonly="!editable" class="wide" @update:model-value="touch" />
        </div>
        <div v-if="!isNew && editable && dirty" class="wp-toolbar mt-3">
          <span class="wp-muted">Unsaved changes. Saving rebuilds the components and work orders from the recipe.</span>
          <v-spacer />
          <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="busy" @click="save">Save order</v-btn>
        </div>
      </section>

      <template v-if="order">
        <v-alert v-if="workable && shortages.length" type="warning" variant="tonal" density="compact" class="mb-4">
          Not enough stock at {{ order.componentLocationCode }} for {{ shortages.map((c) => c.productName).join(', ') }}. The order cannot be marked done until it is received.
        </v-alert>

        <section class="wp-card mb-4" aria-label="Components">
          <h2 class="wp-section-title">Components</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Component</th><th>To consume</th><th v-if="workable">Reserved</th><th>{{ order.status === 'DONE' ? 'Consumed' : workable ? 'Used' : 'Available' }}</th><th v-if="order.status === 'DONE'">Cost</th></tr>
              </thead>
              <tbody>
                <tr v-for="c in order.components" :key="c.id">
                  <td>
                    <span class="wp-strong">{{ c.productName }}</span> <span v-if="c.productSku" class="wp-muted">{{ c.productSku }}</span>
                    <div v-if="c.lots.length" class="wp-muted lots">{{ c.tracking === 'SERIAL' ? 'Serials' : 'Lots' }}: {{ c.lots.map((l) => `${l.lotNumber} (${formatQty(l.quantity)}${l.expirationDate ? `, exp. ${formatDateTime(l.expirationDate)}` : ''})`).join(', ') }}</div>
                    <div v-else-if="c.reservedLots.length && workable" class="wp-muted lots">Held for this order: {{ c.reservedLots.map((l) => `${l.lotNumber} (${formatQty(l.quantity)}${l.expirationDate ? `, exp. ${formatDateTime(l.expirationDate)}` : ''})`).join(', ') }}</div>
                    <div v-else-if="c.tracking !== 'NONE' && workable" class="wp-muted lots">{{ c.tracking === 'SERIAL' ? 'Serial' : 'Lot' }}-tracked: nothing is held yet; the earliest-expiring free lots that have not expired are used.</div>
                  </td>
                  <td>{{ formatQty(c.plannedQuantity) }} {{ c.uomSymbol }}</td>
                  <td v-if="workable" :class="{ short: Number(c.reservedQuantity) < Number(c.plannedQuantity) }">{{ formatQty(c.reservedQuantity) }} {{ c.uomSymbol }}</td>
                  <td v-if="workable">
                    <input v-model.number="consumed[c.id]" class="qty" type="number" min="0" step="any" :aria-label="`Quantity used ${c.productName}`" />
                    <span class="wp-muted"> of {{ formatQty(c.availableQuantity) }} on hand</span>
                  </td>
                  <td v-else-if="order.status === 'DONE'">{{ formatQty(c.consumedQuantity) }} {{ c.uomSymbol }}</td>
                  <td v-else :class="{ short: Number(c.availableQuantity) < Number(c.plannedQuantity) }">{{ formatQty(c.availableQuantity) }} {{ c.uomSymbol }}</td>
                  <td v-if="order.status === 'DONE'">{{ formatIdr(c.totalCost) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="order.workOrders.length" class="wp-card mb-4" aria-label="Work orders">
          <h2 class="wp-section-title">Work orders</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead><tr><th>Operation</th><th>Work center</th><th>Planned</th><th>Actual</th><th>Status</th><th /></tr></thead>
              <tbody>
                <tr v-for="w in order.workOrders" :key="w.id">
                  <td class="wp-strong">{{ w.name }}</td>
                  <td>{{ w.workCenterName }} <span class="wp-muted">{{ formatIdr(w.costPerHour) }}/h</span></td>
                  <td>{{ formatQty(w.plannedMinutes) }} min</td>
                  <td>
                    <input v-if="workable && w.status !== 'DONE'" v-model.number="minutes[w.id]" class="qty" type="number" min="0" step="any" :placeholder="w.status === 'IN_PROGRESS' ? 'auto' : String(Number(w.plannedMinutes))" :aria-label="`Minutes worked ${w.name}`" />
                    <span v-else>{{ Number(w.actualMinutes) ? `${formatQty(w.actualMinutes)} min` : w.status === 'DONE' ? `${formatQty(w.plannedMinutes)} min (planned)` : '—' }}</span>
                  </td>
                  <td>
                    <ToneChip :tone="WORK_ORDER_STATUS[w.status]" />
                    <div v-for="t in w.times" :key="t.id" class="wp-muted lots">{{ t.userName }}: {{ t.finishedAt ? `${formatQty(t.minutes)} min` : 'clocked in' }}</div>
                  </td>
                  <td>
                    <v-btn v-if="workable && w.status !== 'DONE' && !clockedIn(w)" size="small" variant="outlined" class="text-none mr-1" :disabled="busy" @click="run(() => manufacturingApi.clockIn(order!.id, w.id))">Clock in</v-btn>
                    <v-btn v-if="workable && w.status !== 'DONE' && clockedIn(w)" size="small" variant="outlined" color="warning" class="text-none mr-1" :disabled="busy" @click="run(() => manufacturingApi.clockOut(order!.id, w.id))">Clock out</v-btn>
                    <v-btn v-if="workable && w.status === 'PENDING'" size="small" variant="outlined" class="text-none mr-1" :disabled="busy" @click="run(() => manufacturingApi.startWorkOrder(order!.id, w.id, order!.version))">Start</v-btn>
                    <v-btn v-if="workable && w.status !== 'DONE'" size="small" variant="outlined" color="primary" class="text-none" :disabled="busy" @click="run(() => manufacturingApi.finishWorkOrder(order!.id, w.id, order!.version, minutes[w.id]))">Finish</v-btn>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="workable && pendingWorkOrders" class="wp-hint mt-2">Finish every work order before marking the order done. The minutes worked set the labor cost.</p>
        </section>

        <section v-if="order.scraps.length" class="wp-card mb-4" aria-label="Scrap">
          <h2 class="wp-section-title">Scrapped during the order</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead><tr><th>Component</th><th>Quantity</th><th>Reason</th><th>Scrap order</th><th>Loss</th></tr></thead>
              <tbody>
                <tr v-for="x in order.scraps" :key="x.id">
                  <td class="wp-strong">{{ x.productName }}<span v-if="x.lotNumber" class="wp-muted"> lot {{ x.lotNumber }}</span></td>
                  <td>{{ formatQty(x.quantity) }} {{ x.uomSymbol }}</td>
                  <td>{{ x.reason ?? '—' }}</td>
                  <td class="wp-code">{{ x.scrapNumber }}</td>
                  <td>{{ formatIdr(x.totalCost) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="wp-hint mt-2">Scrap is a loss posted by Inventory; it is not part of the cost of the finished goods.</p>
        </section>

        <section v-if="order.byProducts.length" class="wp-card mb-4" aria-label="By-products">
          <h2 class="wp-section-title">By-products</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead><tr><th>Product</th><th>Planned</th><th v-if="order.status === 'DONE'">Produced</th><th>Cost share</th><th v-if="order.status === 'DONE'">Cost</th></tr></thead>
              <tbody>
                <tr v-for="b in order.byProducts" :key="b.id">
                  <td class="wp-strong">{{ b.productName }}</td>
                  <td>{{ formatQty(b.plannedQuantity) }} {{ b.uomSymbol }}</td>
                  <td v-if="order.status === 'DONE'">{{ formatQty(b.producedQuantity) }} {{ b.uomSymbol }}</td>
                  <td>{{ formatQty(b.costShare) }}%</td>
                  <td v-if="order.status === 'DONE'">{{ formatIdr(b.totalCost) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="order.status === 'DONE'" class="wp-card" aria-label="Cost">
          <h2 class="wp-section-title">Production cost</h2>
          <dl class="wp-facts">
            <div><dt>Components</dt><dd>{{ formatIdr(order.materialCost) }}</dd></div>
            <div v-if="order.subcontractorName"><dt>Vendor's price</dt><dd>{{ formatIdr(order.serviceCost) }}</dd></div>
            <div v-else><dt>Work orders</dt><dd>{{ formatIdr(order.laborCost) }}</dd></div>
            <div><dt>Total</dt><dd class="wp-strong">{{ formatIdr(order.totalCost) }}</dd></div>
            <div v-if="order.byProducts.length"><dt>By-products</dt><dd>{{ formatIdr(order.byProducts.reduce((a, b) => a + Number(b.totalCost), 0)) }}</dd></div>
            <div><dt>Per unit produced ({{ formatQty(order.producedQuantity) }} {{ order.uomSymbol }})</dt><dd class="wp-strong">{{ formatIdr(order.unitCost) }}</dd></div>
            <div v-if="order.finishedLotNumber"><dt>{{ order.tracking === 'SERIAL' ? 'Serials' : 'Lot' }}</dt><dd class="wp-code">{{ order.finishedLotNumber }}{{ order.tracking === 'SERIAL' ? '-001…' : '' }}</dd></div>
            <div><dt>Finished</dt><dd>{{ order.finishedAt ? formatDateTime(order.finishedAt) : '—' }}</dd></div>
          </dl>
          <p class="wp-hint mt-2">{{ order.subcontractorName ? 'The goods were received at the vendor price; the components consumed at the subcontractor were added to that value through Work in Process (1250).' : 'The finished goods entered stock at this cost. The journal entries run through Work in Process (1250) and Production Absorbed (5400).' }}</p>
        </section>
      </template>

      <ConfirmDialog v-model="doneOpen" title="Mark this order done?" message="The components are taken out of stock and the finished goods are put in, at the cost of what was used." confirm-text="Mark done" cancel-text="Back" icon="mdi-check-all" :loading="busy" @confirm="finishOrder">
        <v-text-field v-model.number="produced" type="number" min="0" step="any" :label="`Quantity produced (${order?.uomSymbol ?? ''})`" density="compact" variant="outlined" hide-details class="mt-3" />
        <v-text-field v-if="order && order.tracking !== 'NONE'" v-model="finishedLot" :label="order.tracking === 'SERIAL' ? 'Serial prefix of the finished goods' : 'Lot of the finished goods'" :placeholder="order.number.replace(/[^A-Za-z0-9]+/g, '-')" maxlength="80" density="compact" variant="outlined" hide-details class="mt-3" />
        <v-checkbox v-if="Number(produced) < Number(order?.quantity ?? 0)" v-model="backorder" label="Create a backorder for the rest" color="primary" density="compact" hide-details class="mt-1" />
        <p v-if="shortages.length" class="wp-hint mt-2">Short on stock: {{ shortages.map((c) => c.productName).join(', ') }}.</p>
      </ConfirmDialog>
      <v-dialog v-model="scrapOpen" max-width="460">
        <v-card rounded="lg">
          <v-card-title class="pt-5 px-6">Scrap a component</v-card-title>
          <v-card-text>
            <p class="wp-hint mb-3">The quantity leaves stock as a loss, outside the cost of the finished goods.</p>
            <v-select v-model="scrapForm.productId" :items="scrapOptions" label="Component *" density="compact" variant="outlined" hide-details class="mb-3" />
            <v-select v-if="scrapTracked !== 'NONE'" v-model="scrapForm.lotId" :items="scrapLots" :label="scrapTracked === 'SERIAL' ? 'Serial *' : 'Lot *'" no-data-text="No lot on hand" density="compact" variant="outlined" hide-details class="mb-3" />
            <v-text-field v-model.number="scrapForm.quantity" type="number" min="0" step="any" label="Quantity *" density="compact" variant="outlined" hide-details class="mb-3" />
            <v-text-field v-model="scrapForm.reason" label="Reason" maxlength="500" density="compact" variant="outlined" hide-details />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="scrapOpen = false">Back</v-btn>
            <v-btn color="primary" variant="flat" class="text-none" :loading="busy" :disabled="!scrapForm.productId || !(Number(scrapForm.quantity) > 0) || (scrapTracked !== 'NONE' && !scrapForm.lotId)" @click="scrap">Scrap</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
      <ConfirmDialog v-model="cancelOpen" title="Cancel this order?" message="Nothing is moved in stock. A cancelled order cannot be reopened." confirm-text="Cancel order" cancel-text="Back" color="error" icon="mdi-cancel" :loading="busy" @confirm="cancel">
        <v-textarea v-model="reason" label="Reason *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" />
      </ConfirmDialog>
      <ConfirmDialog v-model="discardOpen" title="Discard changes?" message="The order is not saved." confirm-text="Discard changes" cancel-text="Stay here" color="error" icon="mdi-alert-outline" @confirm="confirmDiscard" />
    </template>
  </div>
</template>

<style scoped>
.qty {
  width: 96px;
  padding: 4px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
}

.qty:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.lots {
  font-size: 12px;
  margin-top: 2px;
}

.short {
  color: var(--erp-status-error);
  font-weight: 600;
}

.wide {
  grid-column: 1 / -1;
}
</style>
