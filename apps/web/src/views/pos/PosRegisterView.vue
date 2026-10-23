<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type {
  ContactListItemDto,
  PosCatalogItemDto,
  PosCheckoutPayload,
  PosCheckoutPaymentPayload,
  PosOrderDetailDto,
  PosOrderListItemDto,
  PosPaymentMethodDto,
  PosRegisterDto,
  PosSessionSummaryDto,
} from '@nusa-erp/core-manifest';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { ApiError } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth';
import { contactsApiService } from '@/features/contacts/contacts.service';
import PosPaymentDialog from '@/features/pos/components/PosPaymentDialog.vue';
import PosReceipt from '@/features/pos/components/PosReceipt.vue';
import { posApi } from '@/features/pos/api/pos.service';
import { useConnectionStatus } from '@/features/pos/composables/useConnectionStatus';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { ORDER_STATUS_META, formatDateTime, formatIdr, formatQty } from '@/features/pos/pos.meta';

interface CartLine {
  productId: string;
  name: string;
  sku: string | null;
  productType: 'GOODS' | 'SERVICE';
  uomName: string;
  unitPrice: string;
  available: string | null;
  quantity: number;
  discountPercent: number;
}

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = usePosNavigation();
const { online, markOffline, markOnline } = useConnectionStatus();

const registerId = computed(() => route.params.registerId as string);
const register = ref<PosRegisterDto | null>(null);
const session = ref<PosSessionSummaryDto | null>(null);
const methods = ref<PosPaymentMethodDto[]>([]);
const customers = ref<ContactListItemDto[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);

// -------------------------------------------------------------
// Load register and session
// -------------------------------------------------------------

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const [r, m] = await Promise.all([posApi.getRegister(registerId.value), posApi.getPaymentMethods()]);
    register.value = r;
    methods.value = m;
    session.value = r.activeSession ? await posApi.getSession(r.activeSession.id) : null;
    if (session.value) await loadCatalog();
    // Customers are optional on a sale; a missing Contacts permission must not block the till
    contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }).then((c) => (customers.value = c.data)).catch(() => (customers.value = []));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat kasir';
  } finally {
    loading.value = false;
  }
}

const ownSession = computed(() => !session.value || session.value.openedById === auth.user?.id || auth.hasPermission('pos.sessions.manage'));
const selling = computed(() => session.value?.status === 'OPEN' && ownSession.value);

const openingCash = ref<number | null>(0);
const opening = ref(false);
const openError = ref<string | null>(null);
async function openSession() {
  if (openingCash.value === null || openingCash.value < 0) return;
  opening.value = true;
  openError.value = null;
  try {
    session.value = await posApi.openSession({ registerId: registerId.value, openingCash: openingCash.value });
    register.value = await posApi.getRegister(registerId.value);
    await loadCatalog();
  } catch (err) {
    openError.value = err instanceof Error ? err.message : 'Gagal membuka sesi';
  } finally {
    opening.value = false;
  }
}

// -------------------------------------------------------------
// Catalog: search by name / SKU / barcode (scanner = keyboard + Enter), category filter
// -------------------------------------------------------------

const search = ref('');
const category = ref('all');
const items = ref<PosCatalogItemDto[]>([]);
const categories = ref<Array<{ id: string; name: string }>>([]);
const catalogLoading = ref(false);
const notice = ref<string | null>(null);
const searchField = ref<InstanceType<typeof SearchField> | null>(null);

async function loadCatalog() {
  catalogLoading.value = true;
  try {
    const res = await posApi.getCatalog(registerId.value, { search: search.value.trim() || undefined, categoryId: category.value === 'all' ? undefined : category.value });
    items.value = res.items;
    categories.value = res.categories;
    markOnline();
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 0) markOffline();
    notice.value = err instanceof Error ? err.message : 'Gagal memuat produk';
  } finally {
    catalogLoading.value = false;
  }
}
watch(category, loadCatalog);

const categoryOptions = computed<FilterOption[]>(() => [{ id: 'all', label: 'Semua' }, ...categories.value.map((c) => ({ id: c.id, label: c.name }))]);

/** Enter in the search box: an exact barcode/SKU (scanner) or the only remaining result goes into the cart. */
async function onSubmitSearch(value: string) {
  const code = value.trim();
  if (!code) return;
  notice.value = null;
  if (!/\s/.test(code)) {
    try {
      add(await posApi.lookup(registerId.value, code));
      search.value = '';
      await loadCatalog();
      return;
    } catch (err) {
      if (!(err instanceof ApiError) || err.statusCode !== 404) {
        notice.value = err instanceof Error ? err.message : 'Gagal mencari kode';
        return;
      }
    }
  }
  await loadCatalog();
  if (items.value.length === 1) {
    add(items.value[0]!);
    search.value = '';
    await loadCatalog();
  } else if (items.value.length === 0) {
    notice.value = `Tidak ada produk untuk "${code}"`;
  }
}

// -------------------------------------------------------------
// Cart (kept per register in sessionStorage: product ids and quantities only, nothing sensitive)
// -------------------------------------------------------------

const cart = ref<CartLine[]>([]);
const customerId = ref<string | null>(null);
const cartKey = computed(() => `pos:cart:${registerId.value}`);
const pendingKey = computed(() => `pos:pending:${registerId.value}`);

function restoreCart() {
  try {
    const raw = sessionStorage.getItem(cartKey.value);
    if (raw) {
      const saved = JSON.parse(raw) as { lines: CartLine[]; customerId: string | null };
      cart.value = saved.lines ?? [];
      customerId.value = saved.customerId ?? null;
    }
  } catch {
    cart.value = [];
  }
}
watch([cart, customerId], () => {
  try {
    sessionStorage.setItem(cartKey.value, JSON.stringify({ lines: cart.value, customerId: customerId.value }));
  } catch {
    // Storage unavailable: the cart simply is not kept across reloads
  }
}, { deep: true });

function inCart(productId: string) {
  return cart.value.filter((l) => l.productId === productId).reduce((s, l) => s + l.quantity, 0);
}

function add(item: PosCatalogItemDto) {
  if (locked.value) return;
  if (item.available !== null && inCart(item.id) + 1 > Number(item.available)) {
    notice.value = `Stok "${item.name}" di lokasi kasir tinggal ${formatQty(item.available)}`;
    return;
  }
  const line = cart.value.find((l) => l.productId === item.id);
  if (line) line.quantity += 1;
  else cart.value.push({ productId: item.id, name: item.name, sku: item.sku, productType: item.productType, uomName: item.uomName, unitPrice: item.salePrice, available: item.available, quantity: 1, discountPercent: 0 });
  notice.value = null;
}

function setQty(line: CartLine, value: number) {
  if (locked.value) return;
  if (!Number.isFinite(value) || value <= 0) return remove(line);
  line.quantity = Math.round(value * 10000) / 10000;
}

function remove(line: CartLine) {
  if (locked.value) return;
  cart.value = cart.value.filter((l) => l !== line);
}

const maxDiscount = computed(() => Number(register.value?.maxDiscountPercent ?? 0));

// Preview only, with the server's rounding (2 decimals, half-up); the server recomputes the final amount
const cents = (v: number) => Math.round(v * 100);
function lineCents(l: CartLine) {
  const subtotal = Math.round(cents(Number(l.unitPrice)) * l.quantity);
  const discount = Math.round((subtotal * Math.min(l.discountPercent, maxDiscount.value)) / 100);
  return { subtotal, discount, total: subtotal - discount };
}
const totals = computed(() =>
  cart.value.reduce((acc, l) => {
    const c = lineCents(l);
    return { subtotal: acc.subtotal + c.subtotal, discount: acc.discount + c.discount, total: acc.total + c.total };
  }, { subtotal: 0, discount: 0, total: 0 }),
);
const itemCount = computed(() => cart.value.reduce((s, l) => s + l.quantity, 0));

// -------------------------------------------------------------
// Checkout with idempotency and recovery of unknown outcomes
// -------------------------------------------------------------

const payOpen = ref(false);
const busy = ref(false);
const payError = ref<string | null>(null);
const result = ref<PosOrderDetailDto | null>(null);
const unknown = ref<{ key: string; body: PosCheckoutPayload } | null>(null);
const resolving = ref(false);
const resolveNote = ref<string | null>(null);
/** While an outcome is unknown the cart is frozen, so a retry sends exactly the same request. */
const locked = computed(() => unknown.value !== null || busy.value);
const receipt = ref<InstanceType<typeof PosReceipt> | null>(null);

const checkoutBlocked = computed(() => {
  if (!online.value) return 'Tidak ada koneksi. Transaksi tidak dapat dikirim sampai koneksi kembali.';
  if (!selling.value) return 'Sesi kasir tidak sedang dibuka untuk penjualan.';
  return null;
});

function openPayment() {
  if (cart.value.length === 0 || locked.value || checkoutBlocked.value) return;
  payError.value = null;
  payOpen.value = true;
}

async function submitPayment(payments: PosCheckoutPaymentPayload[]) {
  const body: PosCheckoutPayload = {
    idempotencyKey: crypto.randomUUID(),
    sessionId: session.value!.id,
    customerId: customerId.value,
    lines: cart.value.map((l) => ({ productId: l.productId, quantity: l.quantity, ...(l.discountPercent ? { discountPercent: l.discountPercent } : {}) })),
    payments,
  };
  await send(body);
}

async function send(body: PosCheckoutPayload) {
  busy.value = true;
  payError.value = null;
  try {
    sessionStorage.setItem(pendingKey.value, JSON.stringify({ key: body.idempotencyKey, body }));
  } catch {
    // Without storage the recovery still works while this page stays open
  }
  try {
    finish(await posApi.checkout(body));
  } catch (err) {
    if (err instanceof ApiError && (err.statusCode === 0 || err.statusCode >= 500)) {
      // The server may or may not have committed: never assume either way
      if (err.statusCode === 0) markOffline();
      unknown.value = { key: body.idempotencyKey, body };
      payOpen.value = false;
    } else {
      clearPending();
      payError.value = err instanceof Error ? err.message : 'Transaksi ditolak';
    }
  } finally {
    busy.value = false;
  }
}

function finish(order: PosOrderDetailDto) {
  clearPending();
  unknown.value = null;
  resolveNote.value = null;
  payOpen.value = false;
  result.value = order;
  cart.value = [];
  customerId.value = null;
  markOnline();
  refreshSession();
  loadCatalog();
}

function clearPending() {
  try {
    sessionStorage.removeItem(pendingKey.value);
  } catch {
    // ignore
  }
}

async function resolveUnknown() {
  if (!unknown.value) return;
  resolving.value = true;
  resolveNote.value = null;
  try {
    finish(await posApi.getOrderByKey(unknown.value.key));
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 404) {
      markOnline();
      resolveNote.value = 'Server belum mencatat transaksi ini. Aman untuk dikirim ulang dengan data yang sama.';
    } else {
      if (err instanceof ApiError && err.statusCode === 0) markOffline();
      resolveNote.value = err instanceof Error ? err.message : 'Status belum dapat diperiksa';
    }
  } finally {
    resolving.value = false;
  }
}

async function retryUnknown() {
  if (unknown.value) await send(unknown.value.body);
}

function discardUnknown() {
  // Only after the server confirmed it has no record of the key
  clearPending();
  unknown.value = null;
  resolveNote.value = null;
}

async function refreshSession() {
  if (!session.value) return;
  try {
    session.value = await posApi.getSession(session.value.id);
  } catch {
    // keep the last known summary
  }
}

function newSale() {
  result.value = null;
  nextTick(() => searchField.value?.focus());
}

// -------------------------------------------------------------
// Recent orders of this session (reprint)
// -------------------------------------------------------------

const recentOpen = ref(false);
const recent = ref<PosOrderListItemDto[]>([]);
async function toggleRecent() {
  recentOpen.value = !recentOpen.value;
  if (recentOpen.value && session.value) {
    try {
      recent.value = (await posApi.getOrders({ sessionId: session.value.id, limit: 10 })).items;
    } catch {
      recent.value = [];
    }
  }
}
async function showOrder(id: string) {
  recentOpen.value = false;
  try {
    result.value = await posApi.getOrder(id);
  } catch (err) {
    notice.value = err instanceof Error ? err.message : 'Gagal memuat transaksi';
  }
}

function openPdf() {
  if (result.value) window.open(posApi.receiptPdfUrl(result.value.id), '_blank', 'noopener');
}

// -------------------------------------------------------------
// Keyboard: F2 search, F9 pay, Esc closes the receipt
// -------------------------------------------------------------

const cartOpen = ref(false);
function onKey(e: KeyboardEvent) {
  if (e.key === 'F2') {
    e.preventDefault();
    searchField.value?.focus();
  } else if (e.key === 'F9') {
    e.preventDefault();
    openPayment();
  } else if (e.key === 'Escape' && result.value && !payOpen.value) {
    newSale();
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKey);
  restoreCart();
  try {
    const pending = sessionStorage.getItem(pendingKey.value);
    // A reload during checkout: resolve the outcome before anything else
    if (pending) unknown.value = JSON.parse(pending);
  } catch {
    unknown.value = null;
  }
  await load();
  if (unknown.value) await resolveUnknown();
  nextTick(() => searchField.value?.focus());
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

const customerOptions = computed(() => customers.value.map((c) => ({ value: c.id, title: c.name })));
const backToErp = () => router.push('/pos/overview');
</script>

<template>
  <div class="register">
    <header class="bar">
      <v-btn variant="text" class="text-none bar-back" prepend-icon="mdi-arrow-left" @click="backToErp">ERP</v-btn>
      <div class="bar-title">
        <span class="bar-name">{{ register?.name ?? 'Kasir' }}</span>
        <span v-if="session" class="bar-meta">{{ session.sessionNumber }}, {{ session.openedByName ?? '—' }}</span>
      </div>
      <v-spacer />
      <span class="conn" :class="online ? 'on' : 'off'" role="status">
        <v-icon :icon="online ? 'mdi-wifi' : 'mdi-wifi-off'" size="16" />
        {{ online ? 'Online' : 'Offline' }}
      </span>
      <template v-if="session">
        <v-btn variant="text" class="text-none" prepend-icon="mdi-history" @click="toggleRecent">Transaksi sesi</v-btn>
        <v-btn variant="text" class="text-none" prepend-icon="mdi-cash-lock" @click="nav.openSession(session)">Tutup sesi</v-btn>
      </template>
    </header>

    <LoadingState v-if="loading" :rows="6" :columns="3" class="pa-6" />
    <EmptyState v-else-if="loadError" icon="mdi-alert-circle-outline" title="Kasir tidak dapat dimuat" :description="loadError" class="pa-6" />

    <!-- No session yet: open one -->
    <section v-else-if="!session" class="open-panel" aria-label="Buka sesi">
      <h1 class="open-title">Buka sesi {{ register?.name }}</h1>
      <p class="open-hint">Hitung uang di laci sebelum mulai. Kas awal tidak dijurnal karena sudah tercatat di akun kas.</p>
      <template v-if="auth.hasPermission('pos.sessions.open')">
        <v-text-field v-model.number="openingCash" type="number" min="0" step="0.01" label="Kas awal di laci" variant="outlined" density="comfortable" autofocus class="open-input" @keydown.enter="openSession" />
        <v-alert v-if="openError" type="error" variant="tonal" density="compact" class="mb-3">{{ openError }}</v-alert>
        <v-btn color="primary" variant="flat" size="large" class="text-none" prepend-icon="mdi-lock-open-variant-outline" :loading="opening" @click="openSession">Buka sesi</v-btn>
      </template>
      <v-alert v-else type="info" variant="tonal" density="compact">Anda tidak memiliki izin membuka sesi kasir.</v-alert>
    </section>

    <!-- Selling workspace -->
    <div v-else class="work" :class="{ 'cart-open': cartOpen }">
      <section class="products" aria-label="Produk">
        <v-alert v-if="session.status === 'CLOSING'" type="warning" variant="tonal" density="compact" class="mb-3">Sesi sedang ditutup: penjualan baru dihentikan sementara.</v-alert>
        <v-alert v-else-if="!ownSession" type="warning" variant="tonal" density="compact" class="mb-3">Sesi ini dibuka oleh {{ session.openedByName }}. Hanya kasir tersebut atau supervisor yang dapat berjualan.</v-alert>
        <div class="search-row">
          <SearchField ref="searchField" v-model="search" placeholder="Cari nama / SKU, atau pindai barcode lalu Enter  (F2)" :loading="catalogLoading" @search="loadCatalog" @submit="onSubmitSearch" />
        </div>
        <FilterToolbar v-model="category" :options="categoryOptions" class="my-3" />
        <p v-if="notice" class="notice" role="alert">{{ notice }}</p>
        <div v-if="items.length" class="grid">
          <button
            v-for="p in items"
            :key="p.id"
            type="button"
            class="tile"
            :disabled="locked || !selling || (p.available !== null && Number(p.available) <= inCart(p.id))"
            @click="add(p)"
          >
            <span class="tile-name">{{ p.name }}</span>
            <span class="tile-sku">{{ p.sku ?? '' }}</span>
            <span class="tile-price">{{ formatIdr(p.salePrice) }}</span>
            <span class="tile-stock" :class="{ low: p.available !== null && Number(p.available) <= 0 }">
              {{ p.available === null ? 'Jasa' : `Stok ${formatQty(p.available)} ${p.uomName}` }}
            </span>
          </button>
        </div>
        <EmptyState v-else-if="!catalogLoading" icon="mdi-package-variant" title="Tidak ada produk" description="Ubah pencarian atau kategori. Hanya produk aktif yang dapat dijual yang tampil." />
      </section>

      <aside class="cart" aria-label="Keranjang">
        <button type="button" class="cart-toggle" @click="cartOpen = !cartOpen">
          <v-icon :icon="cartOpen ? 'mdi-chevron-down' : 'mdi-chevron-up'" size="18" />
          Keranjang, {{ formatQty(itemCount) }} item, {{ formatIdr(totals.total / 100) }}
        </button>
        <div class="cart-body">
          <v-autocomplete
            v-model="customerId"
            :items="customerOptions"
            label="Pelanggan (opsional)"
            clearable
            density="compact"
            variant="outlined"
            hide-details
            :disabled="locked"
            class="mb-3"
          />
          <ul v-if="cart.length" class="lines">
            <li v-for="l in cart" :key="l.productId" class="line">
              <div class="line-head">
                <span class="line-name">{{ l.name }}</span>
                <button type="button" class="icon-btn" :disabled="locked" :aria-label="`Hapus ${l.name}`" @click="remove(l)"><v-icon icon="mdi-close" size="16" /></button>
              </div>
              <div class="line-row">
                <div class="qty">
                  <button type="button" class="icon-btn" :disabled="locked" aria-label="Kurangi" @click="setQty(l, l.quantity - 1)"><v-icon icon="mdi-minus" size="16" /></button>
                  <input class="qty-input" type="number" min="0" step="any" :value="l.quantity" :disabled="locked" :aria-label="`Kuantitas ${l.name}`" @change="setQty(l, Number(($event.target as HTMLInputElement).value))" />
                  <button type="button" class="icon-btn" :disabled="locked || (l.available !== null && l.quantity + 1 > Number(l.available))" aria-label="Tambah" @click="setQty(l, l.quantity + 1)"><v-icon icon="mdi-plus" size="16" /></button>
                </div>
                <span class="line-price">× {{ formatIdr(l.unitPrice) }}</span>
                <span class="line-total">{{ formatIdr(lineCents(l).total / 100) }}</span>
              </div>
              <label v-if="maxDiscount > 0" class="disc">
                Diskon
                <input
                  class="disc-input"
                  type="number"
                  min="0"
                  :max="maxDiscount"
                  step="0.5"
                  :value="l.discountPercent"
                  :disabled="locked"
                  :aria-label="`Diskon ${l.name}`"
                  @change="l.discountPercent = Math.min(Math.max(Number(($event.target as HTMLInputElement).value) || 0, 0), maxDiscount)"
                />
                % <span class="disc-max">(maks. {{ maxDiscount }}%)</span>
              </label>
            </li>
          </ul>
          <p v-else class="cart-empty">Pindai barcode atau pilih produk untuk mulai.</p>
        </div>

        <div class="cart-foot">
          <v-alert v-if="unknown" type="warning" variant="tonal" density="compact" class="mb-3">
            <strong>Status transaksi belum diketahui.</strong> Koneksi terputus saat mengirim. Jangan ulangi manual dan jangan serahkan barang sebelum statusnya jelas.
            <div v-if="resolveNote" class="mt-1">{{ resolveNote }}</div>
            <div class="unknown-actions">
              <v-btn size="small" variant="flat" color="primary" class="text-none" :loading="resolving" @click="resolveUnknown">Periksa status</v-btn>
              <v-btn v-if="resolveNote && resolveNote.startsWith('Server belum')" size="small" variant="outlined" color="primary" class="text-none" :loading="busy" :disabled="!online" @click="retryUnknown">Kirim ulang</v-btn>
              <v-btn v-if="resolveNote && resolveNote.startsWith('Server belum')" size="small" variant="text" class="text-none" @click="discardUnknown">Ubah keranjang</v-btn>
            </div>
          </v-alert>
          <dl class="sum">
            <div><dt>Subtotal</dt><dd>{{ formatIdr(totals.subtotal / 100) }}</dd></div>
            <div v-if="totals.discount"><dt>Diskon</dt><dd>−{{ formatIdr(totals.discount / 100) }}</dd></div>
            <div class="grand"><dt>Total</dt><dd>{{ formatIdr(totals.total / 100) }}</dd></div>
          </dl>
          <p class="sum-hint">Perkiraan; harga dan total final dihitung server.</p>
          <v-btn
            block
            color="primary"
            variant="flat"
            size="x-large"
            class="text-none pay-btn"
            prepend-icon="mdi-cash-register"
            :disabled="cart.length === 0 || locked || Boolean(checkoutBlocked)"
            :title="checkoutBlocked ?? undefined"
            @click="openPayment"
          >
            Bayar (F9)
          </v-btn>
          <p v-if="checkoutBlocked && cart.length" class="blocked">{{ checkoutBlocked }}</p>
        </div>
      </aside>
    </div>

    <!-- Recent orders of the session -->
    <v-dialog v-model="recentOpen" max-width="520">
      <v-card rounded="lg">
        <v-card-title class="pt-5 px-6">Transaksi sesi ini</v-card-title>
        <v-card-text>
          <p v-if="recent.length === 0" class="wp-hint">Belum ada transaksi.</p>
          <button v-for="o in recent" :key="o.id" type="button" class="recent" @click="showOrder(o.id)">
            <span class="wp-strong">{{ o.orderNumber ?? 'Belum selesai' }}</span>
            <span class="wp-muted">{{ formatDateTime(o.completedAt ?? o.createdAt) }}, {{ ORDER_STATUS_META[o.status].label }}</span>
            <span class="wp-num">{{ formatIdr(o.totalAmount) }}</span>
          </button>
        </v-card-text>
      </v-card>
    </v-dialog>

    <PosPaymentDialog
      v-model="payOpen"
      :total-cents="totals.total"
      :methods="methods"
      :can-verify="auth.hasPermission('pos.payments.verify')"
      :busy="busy"
      :disabled="Boolean(checkoutBlocked)"
      :disabled-reason="payError ?? checkoutBlocked"
      @submit="submitPayment"
    />

    <!-- Result: receipt or awaiting verification -->
    <v-dialog :model-value="result !== null" max-width="460" @update:model-value="(v: boolean) => !v && newSale()">
      <v-card v-if="result" rounded="lg">
        <v-card-title class="pt-5 px-6 result-title">
          <v-icon :icon="result.status === 'DRAFT' ? 'mdi-timer-sand' : 'mdi-check-circle'" :color="result.status === 'DRAFT' ? 'warning' : 'success'" />
          {{ result.status === 'DRAFT' ? 'Menunggu verifikasi pembayaran' : 'Transaksi selesai' }}
        </v-card-title>
        <v-card-text>
          <p v-if="result.status === 'DRAFT'" class="wp-hint mb-3">Transfer/QRIS belum dikonfirmasi. Stok belum berkurang dan belum ada jurnal. Konfirmasi di halaman transaksi setelah dana diperiksa.</p>
          <div v-if="result.status !== 'DRAFT' && Number(result.changeAmount)" class="change-big">Kembalian {{ formatIdr(result.changeAmount) }}</div>
          <div class="receipt-frame"><PosReceipt ref="receipt" :order="result" /></div>
        </v-card-text>
        <v-card-actions class="px-6 pb-5 flex-wrap ga-2">
          <template v-if="result.status !== 'DRAFT'">
            <v-btn variant="outlined" color="primary" class="text-none" prepend-icon="mdi-printer-outline" @click="receipt?.print(80)">Cetak 80 mm</v-btn>
            <v-btn variant="outlined" color="primary" class="text-none" @click="receipt?.print(58)">58 mm</v-btn>
            <v-btn variant="text" color="primary" class="text-none" @click="openPdf">PDF A4</v-btn>
          </template>
          <v-btn v-else variant="outlined" color="primary" class="text-none" @click="nav.openOrder(result)">Buka transaksi</v-btn>
          <v-spacer />
          <v-btn color="primary" variant="flat" class="text-none" autofocus @click="newSale">Transaksi baru</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.register {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background-color: var(--erp-background);
  color: var(--erp-text-primary);
}

.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 56px;
  padding: 0 12px;
  background-color: var(--erp-surface);
  border-bottom: 1px solid var(--erp-border);
  flex-wrap: wrap;
}

.bar-title {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.bar-name {
  font-weight: 700;
  font-size: 16px;
}

.bar-meta {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.conn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: var(--erp-radius-sm);
}

.conn.on {
  color: var(--erp-status-success);
  background-color: var(--erp-status-success-bg);
}

.conn.off {
  color: var(--erp-status-error);
  background-color: var(--erp-status-error-bg);
}

.open-panel {
  max-width: 420px;
  margin: 64px auto;
  padding: 0 16px;
}

.open-title {
  font-size: 20px;
  margin: 0 0 6px;
}

.open-hint {
  font-size: 13px;
  color: var(--erp-text-secondary);
  margin: 0 0 16px;
}

.work {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 400px;
  min-height: 0;
}

.products {
  padding: 16px;
  overflow-y: auto;
}

.notice {
  font-size: 13px;
  color: var(--erp-status-warning);
  margin: 0 0 8px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 10px;
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 108px;
  padding: 12px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.tile:hover:not(:disabled) {
  border-color: var(--erp-primary);
  background-color: var(--erp-hover);
}

.tile:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.tile:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.tile-name {
  font-weight: 600;
  font-size: 14px;
  line-height: 1.25;
}

.tile-sku {
  font-size: 11px;
  color: var(--erp-text-muted);
}

.tile-price {
  margin-top: auto;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.tile-stock {
  font-size: 11px;
  color: var(--erp-text-secondary);
}

.tile-stock.low {
  color: var(--erp-status-error);
}

.cart {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background-color: var(--erp-surface);
  border-left: 1px solid var(--erp-border);
}

.cart-toggle {
  display: none;
}

.cart-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
}

.lines {
  list-style: none;
  margin: 0;
  padding: 0;
}

.line {
  padding: 10px 0;
  border-bottom: 1px solid var(--erp-divider);
}

.line-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.line-name {
  font-weight: 600;
  font-size: 14px;
}

.line-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.qty {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
}

.qty-input {
  width: 56px;
  text-align: center;
  border: none;
  font: inherit;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
  background: transparent;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  background: none;
  border-radius: var(--erp-radius-sm);
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.icon-btn:hover:not(:disabled) {
  background-color: var(--erp-hover);
}

.icon-btn:focus-visible,
.qty-input:focus-visible,
.disc-input:focus-visible,
.cart-toggle:focus-visible,
.recent:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.line-price {
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.line-total {
  margin-left: auto;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.disc {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.disc-input {
  width: 56px;
  padding: 2px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  text-align: right;
  color: var(--erp-text-primary);
}

.disc-max {
  color: var(--erp-text-muted);
}

.cart-empty {
  font-size: 13px;
  color: var(--erp-text-secondary);
  text-align: center;
  margin-top: 32px;
}

.cart-foot {
  padding: 16px;
  border-top: 1px solid var(--erp-border);
}

.sum {
  margin: 0;
}

.sum div {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  color: var(--erp-text-secondary);
  padding: 2px 0;
}

.sum dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.sum .grand {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.sum-hint {
  font-size: 11px;
  color: var(--erp-text-muted);
  margin: 2px 0 12px;
}

.blocked {
  font-size: 12px;
  color: var(--erp-status-error);
  margin: 8px 0 0;
}

.unknown-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.recent {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 12px;
  width: 100%;
  padding: 10px 4px;
  border: none;
  border-bottom: 1px solid var(--erp-divider);
  background: none;
  text-align: left;
  cursor: pointer;
}

.recent:hover {
  background-color: var(--erp-hover);
}

.recent .wp-num {
  grid-row: 1 / span 2;
  grid-column: 2;
  align-self: center;
}

.result-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.change-big {
  font-size: 22px;
  font-weight: 700;
  margin-bottom: 12px;
  color: var(--erp-primary-active);
  font-variant-numeric: tabular-nums;
}

.receipt-frame {
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  max-height: 46vh;
  overflow-y: auto;
  background: var(--erp-surface);
}

/* Narrow screens: the cart becomes a bottom panel; the pay button never scrolls away */
@media (max-width: 960px) {
  .work {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .cart {
    border-left: none;
    border-top: 1px solid var(--erp-border);
    max-height: 70vh;
  }

  .cart-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 10px 16px;
    border: none;
    background-color: var(--erp-primary-soft);
    font: inherit;
    font-weight: 600;
    color: var(--erp-text-primary);
    cursor: pointer;
  }

  .cart-body {
    display: none;
  }

  .work.cart-open .cart-body {
    display: block;
  }

  .grid {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  }
}
</style>
