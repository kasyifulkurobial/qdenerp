<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosCheckoutPaymentPayload, PosPaymentMethodDto, ProductListItemDto, RestaurantOrderDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { productsApiService } from '@/features/products/products.service';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { ORDER_STATUS, TICKET_STATUS } from '@/features/restaurant/restaurant.meta';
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
    error.value = err instanceof Error ? err.message : 'Gagal memuat pesanan';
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
    error.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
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
const payProblem = ref<string | null>(null);
async function openPay() {
  if (dirty.value && !(await saveLines())) return;
  payProblem.value = null;
  try {
    const [register, m] = await Promise.all([posApi.getRegister(order.value!.registerId), posApi.getPaymentMethods()]);
    methods.value = m;
    sessionId.value = register.activeSession?.status === 'OPEN' ? register.activeSession.id : null;
    if (!sessionId.value) payProblem.value = `Kasir ${register.name} belum membuka sesi. Buka sesi di POS terlebih dahulu.`;
  } catch (err) {
    payProblem.value = err instanceof Error ? err.message : 'Kasir tidak dapat dimuat';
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
  return [
    { id: `rst-tickets-${o.id}`, icon: 'mdi-chef-hat', label: 'Tiket Dapur', count: o.tickets.length, to: '/restaurant/kitchen', module: 'restaurant', permission: 'restaurant.read' },
    {
      id: `rst-pos-${o.id}`,
      icon: 'mdi-cash-register',
      label: 'Transaksi POS',
      count: o.posOrderNumber ?? (o.posOrderId ? 'menunggu' : 0),
      disabled: !o.posOrderId,
      disabledTooltip: 'Belum ditagih',
      to: o.posOrderId ? `/pos/orders/${o.posOrderId}` : undefined,
      module: 'pos',
      permission: 'pos.read',
    },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !order" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !order" icon="mdi-alert-circle-outline" title="Pesanan tidak dapat dimuat" :description="error" />
    <template v-else-if="order">
      <PageHeader :title="order.orderNumber" :subtitle="order.type === 'DINE_IN' ? `Meja ${order.tableName}, ${order.guestCount} tamu, ${order.registerName}` : `Bawa pulang${order.customerName ? `, ${order.customerName}` : ''}, ${order.registerName}`">
        <template #actions>
          <template v-if="order.status === 'OPEN' && canManage">
            <v-btn variant="outlined" color="primary" class="text-none" prepend-icon="mdi-chef-hat" :loading="busy" :disabled="unsentCount === 0 || Boolean(order.posOrderId)" @click="sendToKitchen">Kirim ke dapur ({{ formatQty(unsentCount) }})</v-btn>
            <v-btn v-if="!order.posOrderId" color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-register" :disabled="busy || lines.length === 0 || !auth.hasPermission('pos.sell')" @click="openPay">Tagih</v-btn>
            <v-btn v-else color="primary" elevation="0" class="text-none" prepend-icon="mdi-refresh" :loading="busy" @click="run(() => restaurantApi.settle(order!.id))">Periksa pembayaran</v-btn>
            <v-btn v-if="!order.posOrderId" variant="text" color="error" class="text-none" :disabled="busy" @click="cancelOpen = true">Batalkan</v-btn>
          </template>
        </template>
      </PageHeader>
      <div class="mb-4"><ToneChip :tone="ORDER_STATUS[order.status]" /></div>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert v-if="order.posOrderId && order.status === 'OPEN'" type="warning" variant="tonal" density="compact" class="mb-4">
        Ditagih di POS ({{ order.posOrderNumber ?? 'menunggu verifikasi transfer/QRIS' }}). Pesanan selesai setelah transaksi POS selesai; klik Periksa pembayaran setelah dana dikonfirmasi.
      </v-alert>
      <v-alert v-if="order.status === 'CANCELLED'" type="info" variant="tonal" density="compact" class="mb-4">Dibatalkan: {{ order.cancelReason }}</v-alert>

      <section class="wp-card mb-4"><RecordSmartButtons :items="smartButtons" /></section>

      <div class="workspace">
        <section v-if="editable" class="wp-card" aria-label="Menu">
          <h2 class="wp-section-title">Menu</h2>
          <SearchField v-model="search" placeholder="Cari menu…" />
          <div class="menu mt-3">
            <button v-for="p in menu" :key="p.id" type="button" class="menu-item" @click="add(p)">
              <span class="wp-strong">{{ p.name }}</span>
              <span class="wp-muted">{{ formatIdr(p.salePrice) }}{{ p.productType === 'SERVICE' ? '' : ', barang' }}</span>
            </button>
          </div>
        </section>

        <section class="wp-card" aria-label="Pesanan">
          <h2 class="wp-section-title">Pesanan (perkiraan {{ formatIdr(order.estimatedTotal) }})</h2>
          <p v-if="lines.length === 0" class="wp-hint">Pilih menu untuk mulai.</p>
          <table v-else class="wp-table">
            <thead><tr><th>Menu</th><th class="wp-num" style="width: 120px">Jumlah</th><th style="width: 30%">Catatan</th><th class="wp-num">Dikirim</th><th /></tr></thead>
            <tbody>
              <tr v-for="(l, i) in lines" :key="l.id ?? `new-${i}`">
                <td class="wp-strong">{{ l.productName }}</td>
                <td class="wp-num">
                  <input v-if="editable" v-model.number="l.quantity" class="qty" type="number" :min="l.sent || 0" step="1" :aria-label="`Jumlah ${l.productName}`" @input="dirty = true" />
                  <span v-else>{{ formatQty(l.quantity) }}</span>
                </td>
                <td>
                  <input v-if="editable && l.sent === 0" v-model="l.note" class="note" maxlength="200" placeholder="mis. tidak pedas" :aria-label="`Catatan ${l.productName}`" @input="dirty = true" />
                  <span v-else class="wp-muted">{{ l.note || '—' }}</span>
                </td>
                <td class="wp-num wp-muted">{{ formatQty(l.sent) }}</td>
                <td><v-btn v-if="editable && l.sent === 0" icon="mdi-close" size="small" variant="text" :aria-label="`Hapus ${l.productName}`" @click="lines.splice(i, 1); dirty = true" /></td>
              </tr>
            </tbody>
          </table>
          <div v-if="editable && dirty" class="wp-toolbar mt-3">
            <span class="wp-muted">Perubahan belum disimpan</span>
            <v-spacer />
            <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="busy" @click="saveLines">Simpan pesanan</v-btn>
          </div>
          <p class="wp-hint mt-2">Item yang sudah dikirim ke dapur tidak dapat dikurangi; batalkan tiketnya dari layar dapur bila perlu.</p>
        </section>
      </div>

      <section v-if="order.tickets.length" class="wp-card mt-4" aria-label="Tiket dapur">
        <h2 class="wp-section-title">Tiket dapur</h2>
        <div v-for="t in order.tickets" :key="t.id" class="ticket">
          <span class="wp-code">{{ t.ticketNumber }}</span>
          <ToneChip :tone="TICKET_STATUS[t.status]" />
          <span class="wp-muted">{{ formatDateTime(t.createdAt) }}, {{ t.lines.map((l) => `${formatQty(l.quantity)}× ${l.productName}`).join(', ') }}</span>
        </div>
      </section>

      <PosPaymentDialog
        v-model="payOpen"
        :total-cents="totalCents"
        :methods="methods"
        :can-verify="auth.hasPermission('pos.payments.verify')"
        :busy="busy"
        :disabled="!sessionId"
        :disabled-reason="payProblem"
        @submit="pay"
      />
      <ConfirmDialog v-model="cancelOpen" title="Batalkan pesanan?" message="Tiket dapur yang belum disajikan ikut dibatalkan dan meja dikosongkan." confirm-text="Batalkan pesanan" color="error" icon="mdi-cancel" :loading="busy" @confirm="cancel">
        <v-textarea v-model="reason" label="Alasan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" />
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
