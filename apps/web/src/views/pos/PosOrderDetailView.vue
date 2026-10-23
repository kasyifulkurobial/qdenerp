<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosOrderDetailDto, PosPaymentDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import PosReceipt from '@/features/pos/components/PosReceipt.vue';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { ORDER_STATUS_META, VERIFICATION_META, formatDateTime, formatIdr, formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = usePosNavigation();

const order = ref<PosOrderDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const receipt = ref<InstanceType<typeof PosReceipt> | null>(null);

function set(o: PosOrderDetailDto) {
  order.value = o;
  workspace.updateTabTitle(`pos:order:${o.id}`, o.orderNumber ?? 'Transaksi tertunda');
}

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await posApi.getOrder(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat transaksi';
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
    actionError.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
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
    { id: `pos-rst-${id}`, icon: 'mdi-silverware-fork-knife', label: 'Pesanan Restoran', count: d.orderNumber, to: `/restaurant/orders/${d.orderId}` },
    { id: `pos-kot-${id}`, icon: 'mdi-chef-hat', label: 'Tiket Dapur', count: d.ticketCount, to: `/restaurant/orders/${d.orderId}` },
  ] : [],
);

const canRefund = computed(() => (order.value?.status === 'COMPLETED' || order.value?.status === 'PARTIALLY_REFUNDED') && auth.hasPermission('pos.orders.refund'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  const o = order.value;
  if (!o) return [];
  const items: SmartButtonItem[] = [
    { id: `pos-session-${o.sessionId}`, icon: 'mdi-account-clock-outline', label: 'Sesi Kasir', count: o.sessionNumber, onClick: () => nav.openSession({ id: o.sessionId, sessionNumber: o.sessionNumber }) },
  ];
  if (o.customerId) {
    items.push({ id: `pos-customer-${o.customerId}`, icon: 'mdi-account-outline', label: 'Pelanggan', count: o.customerName, to: `/contacts/${o.customerId}`, module: 'contacts', permission: 'contacts.read' });
  }
  const operations = [
    ...(o.stockOperationId ? [{ id: o.stockOperationId, number: o.stockOperationNumber }] : []),
    ...o.refunds.filter((r) => r.stockOperationId).map((r) => ({ id: r.stockOperationId!, number: r.stockOperationNumber })),
  ];
  if (operations.length) {
    items.push({
      id: `pos-stock-${o.id}`,
      icon: 'mdi-swap-horizontal',
      label: 'Mutasi Stok',
      count: operations.length === 1 ? operations[0]!.number : operations.length,
      to: operations.length === 1 ? `/inventory/operations/${operations[0]!.id}` : { path: '/inventory/movements', query: { operationId: operations[0]!.id } },
      module: 'inventory',
      permission: 'inventory.read',
    });
  }
  items.push(...restaurant.value);
  items.push({
    id: `pos-refunds-${o.id}`,
    icon: 'mdi-undo-variant',
    label: 'Retur',
    count: o.refunds.length,
    disabled: o.refunds.length === 0,
    disabledTooltip: 'Belum ada retur',
    onClick: () => document.getElementById('pos-refunds')?.scrollIntoView({ behavior: 'smooth' }),
  });
  return items;
});

function openPdf() {
  window.open(posApi.receiptPdfUrl(order.value!.id), '_blank', 'noopener');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !order" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !order" icon="mdi-alert-circle-outline" title="Transaksi tidak dapat dimuat" :description="loadError" />

    <template v-else-if="order">
      <PageHeader :title="order.orderNumber ?? 'Transaksi menunggu verifikasi'" :subtitle="`${order.registerName}, ${formatDateTime(order.completedAt ?? order.createdAt)}`">
        <template #actions>
          <template v-if="order.orderNumber">
            <v-btn variant="outlined" color="primary" class="text-none" prepend-icon="mdi-printer-outline" @click="receipt?.print(80)">Cetak struk</v-btn>
            <v-btn variant="text" color="primary" class="text-none" @click="receipt?.print(58)">58 mm</v-btn>
            <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-file-pdf-box" @click="openPdf">PDF</v-btn>
          </template>
          <v-btn v-if="canRefund" color="primary" elevation="0" class="text-none" prepend-icon="mdi-undo-variant" @click="nav.openRefund(order)">Retur</v-btn>
          <v-btn v-if="order.status === 'DRAFT' && auth.hasPermission('pos.sell')" variant="text" color="error" class="text-none" prepend-icon="mdi-cancel" :disabled="busy" @click="cancelOpen = true">Batalkan</v-btn>
        </template>
      </PageHeader>

      <div class="mb-4"><ToneChip :tone="ORDER_STATUS_META[order.status]" /></div>
      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="order.status === 'DRAFT'" type="warning" variant="tonal" density="compact" class="mb-4">
        Pembayaran non-tunai belum dikonfirmasi. Stok belum berkurang dan penjualan belum dijurnal. Konfirmasi setelah dana benar-benar terlihat di rekening atau dasbor merchant QRIS.
      </v-alert>
      <v-alert v-if="order.status === 'CANCELLED'" type="info" variant="tonal" density="compact" class="mb-4">Dibatalkan {{ formatDateTime(order.cancelledAt) }}: {{ order.cancelReason }}. Tidak ada dampak stok maupun jurnal.</v-alert>

      <section class="wp-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="wp-facts mt-4">
          <div><dt>Petugas</dt><dd>{{ order.cashierName ?? '—' }}</dd></div>
          <div><dt>Pelanggan</dt><dd>{{ order.customerName ?? 'Pelanggan umum' }}</dd></div>
          <div><dt>Total</dt><dd>{{ formatIdr(order.totalAmount) }}</dd></div>
          <div v-if="Number(order.changeAmount)"><dt>Kembalian</dt><dd>{{ formatIdr(order.changeAmount) }}</dd></div>
          <div v-if="Number(order.refundedAmount)"><dt>Diretur</dt><dd>{{ formatIdr(order.refundedAmount) }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Barang</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Produk</th><th class="wp-num">Kuantitas</th><th class="wp-num">Harga</th><th class="wp-num">Diskon</th><th class="wp-num">Jumlah</th><th class="wp-num">Diretur</th></tr>
            </thead>
            <tbody>
              <tr v-for="l in order.lines" :key="l.id">
                <td><span class="wp-strong">{{ l.productName }}</span><span v-if="l.productSku" class="wp-muted">, {{ l.productSku }}</span><span v-if="l.productType === 'SERVICE'" class="wp-muted">, jasa</span></td>
                <td class="wp-num">{{ formatQty(l.quantity) }} <span class="wp-muted">{{ l.uomName }}</span></td>
                <td class="wp-num">{{ formatIdr(l.unitPrice) }}</td>
                <td class="wp-num">{{ Number(l.discountPercent) ? `${Number(l.discountPercent)}% (−${formatIdr(l.discountAmount)})` : '—' }}</td>
                <td class="wp-num wp-strong">{{ formatIdr(l.totalAmount) }}</td>
                <td class="wp-num">{{ Number(l.refundedQuantity) ? formatQty(l.refundedQuantity) : '—' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr><td colspan="4">Subtotal {{ formatIdr(order.subtotal) }}, Diskon {{ formatIdr(order.discountTotal) }}</td><td class="wp-num">{{ formatIdr(order.totalAmount) }}</td><td /></tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Pembayaran</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Metode</th><th class="wp-num">Nominal</th><th class="wp-num">Diterima / kembalian</th><th>Referensi</th><th>Status</th><th /></tr>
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
                    Konfirmasi dana
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="order.refunds.length" id="pos-refunds" class="wp-card mb-4">
        <h2 class="wp-section-title">Retur</h2>
        <div v-for="r in order.refunds" :key="r.id" class="refund">
          <div class="refund-head">
            <span class="wp-code">{{ r.refundNumber }}</span>
            <span class="wp-muted">{{ formatDateTime(r.createdAt) }}, {{ r.createdByName ?? '—' }}, {{ r.methodName }}{{ r.reference ? `, ${r.reference}` : '' }}</span>
            <span class="wp-num wp-strong">−{{ formatIdr(r.amount) }}</span>
          </div>
          <p class="wp-hint">Alasan: {{ r.reason }}</p>
          <ul class="refund-lines">
            <li v-for="l in r.lines" :key="l.orderLineId">{{ formatQty(l.quantity) }} × {{ l.productName }} — {{ formatIdr(l.amount) }}, {{ l.restock ? 'kembali ke stok' : 'tidak dikembalikan ke stok' }}</li>
          </ul>
        </div>
      </section>

      <JournalEntriesPanel :entries="[...order.journalEntries, ...order.refunds.flatMap((r) => r.journalEntries)]" />

      <!-- Hidden thermal receipt used for printing -->
      <div class="print-source"><PosReceipt ref="receipt" :order="order" /></div>

      <ConfirmDialog
        :model-value="verifying !== null"
        title="Konfirmasi dana diterima?"
        :message="verifying ? `${verifying.methodName} ${formatIdr(verifying.amount)}. Konfirmasi hanya setelah dana terlihat di rekening atau dasbor merchant. Bila ini pembayaran terakhir yang tertunda, stok berkurang dan penjualan dijurnal.` : ''"
        confirm-text="Ya, dana sudah diterima"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @update:model-value="(v: boolean) => !v && (verifying = null)"
        @confirm="confirmVerify"
      >
        <v-text-field v-model="reference" label="Nomor referensi / ID transaksi *" density="compact" variant="outlined" class="mt-3" maxlength="120" :hint="reference.trim().length < 3 ? 'Minimal 3 karakter' : ''" persistent-hint />
      </ConfirmDialog>
      <ConfirmDialog
        v-model="cancelOpen"
        title="Batalkan transaksi?"
        message="Transaksi yang belum selesai dibatalkan tanpa dampak stok maupun jurnal."
        confirm-text="Batalkan transaksi"
        cancel-text="Kembali"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelOrder"
      >
        <v-textarea v-model="cancelReason" label="Alasan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="cancelReason.trim().length < 3 ? 'Minimal 3 karakter' : ''" persistent-hint />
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
