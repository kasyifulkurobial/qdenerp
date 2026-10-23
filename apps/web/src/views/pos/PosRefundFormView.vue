<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { PosOrderDetailDto, PosPaymentMethodDto, PosSessionDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { formatIdr, formatQty } from '@/features/pos/pos.meta';

interface ReturnLine {
  orderLineId: string;
  name: string;
  productType: 'GOODS' | 'SERVICE';
  uomName: string;
  remaining: number;
  /** Net amount per unit (line total / quantity), for the preview only. */
  unitNet: number;
  quantity: number;
  restock: boolean;
}

const route = useRoute();
const auth = useAuthStore();
const nav = usePosNavigation();

const order = ref<PosOrderDetailDto | null>(null);
const methods = ref<PosPaymentMethodDto[]>([]);
const sessions = ref<PosSessionDto[]>([]);
const lines = ref<ReturnLine[]>([]);
const methodId = ref<string | null>(null);
const sessionId = ref<string | null>(null);
const reason = ref('');
const reference = ref('');
const confirmed = ref(false);
const loading = ref(true);
const loadError = ref<string | null>(null);
const error = ref<string | null>(null);
const saving = ref(false);
const confirmOpen = ref(false);
// One key per refund attempt: a retry after a lost response cannot refund twice
let idempotencyKey = crypto.randomUUID();

onMounted(async () => {
  try {
    const [o, m, s] = await Promise.all([posApi.getOrder(route.params.id as string), posApi.getPaymentMethods(), posApi.getSessions({ status: 'OPEN', limit: 50 })]);
    order.value = o;
    methods.value = m.filter((x) => x.isActive);
    // Cash leaves a drawer: only open sessions the user may operate
    sessions.value = s.items.filter((x) => x.openedById === auth.user?.id || auth.hasPermission('pos.sessions.manage'));
    lines.value = o.lines
      .map((l) => ({
        orderLineId: l.id,
        name: l.productName,
        productType: l.productType,
        uomName: l.uomName,
        remaining: Number(l.quantity) - Number(l.refundedQuantity),
        unitNet: Number(l.totalAmount) / Number(l.quantity),
        quantity: 0,
        restock: l.productType === 'GOODS',
      }))
      .filter((l) => l.remaining > 0);
    methodId.value = methods.value.find((x) => x.type === 'CASH')?.id ?? methods.value[0]?.id ?? null;
    sessionId.value = sessions.value.find((x) => x.registerId === o.registerId)?.id ?? sessions.value[0]?.id ?? null;
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat transaksi';
  } finally {
    loading.value = false;
  }
});

const method = computed(() => methods.value.find((m) => m.id === methodId.value) ?? null);
const isCash = computed(() => method.value?.type === 'CASH');
const selected = computed(() => lines.value.filter((l) => l.quantity > 0));
const previewTotal = computed(() => selected.value.reduce((s, l) => s + Math.round(l.unitNet * l.quantity * 100), 0) / 100);

const problem = computed(() => {
  if (selected.value.length === 0) return 'Isi kuantitas retur minimal pada satu baris';
  if (selected.value.some((l) => l.quantity > l.remaining)) return 'Kuantitas retur melebihi sisa yang dapat diretur';
  if (!method.value) return 'Pilih metode pengembalian dana';
  if (isCash.value && !sessionId.value) return 'Pengembalian tunai memerlukan sesi kasir Anda yang sedang dibuka';
  if (!isCash.value && reference.value.trim().length < 3) return 'Isi nomor referensi transfer pengembalian';
  if (reason.value.trim().length < 5) return 'Isi alasan retur (minimal 5 karakter)';
  if (!confirmed.value) return isCash.value ? 'Centang konfirmasi bahwa uang sudah diserahkan ke pelanggan' : 'Centang konfirmasi bahwa transfer pengembalian sudah dikirim';
  return null;
});

async function submit() {
  if (problem.value || !order.value) return;
  saving.value = true;
  error.value = null;
  try {
    const res = await posApi.refund(order.value.id, {
      idempotencyKey,
      paymentMethodId: methodId.value!,
      sessionId: isCash.value ? sessionId.value : null,
      reason: reason.value.trim(),
      reference: reference.value.trim() || null,
      confirmed: confirmed.value,
      lines: selected.value.map((l) => ({ orderLineId: l.orderLineId, quantity: l.quantity, restock: l.productType === 'GOODS' && l.restock })),
    });
    confirmOpen.value = false;
    nav.openOrder(res);
  } catch (err) {
    // A rejected request created nothing, so the next attempt gets a fresh key
    idempotencyKey = crypto.randomUUID();
    error.value = err instanceof Error ? err.message : 'Retur gagal diproses';
    confirmOpen.value = false;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading" :rows="4" :columns="4" />
    <EmptyState v-else-if="loadError || !order" icon="mdi-alert-circle-outline" title="Transaksi tidak dapat dimuat" :description="loadError ?? ''" />
    <template v-else>
      <PageHeader :title="`Retur ${order.orderNumber}`" subtitle="Pilih barang yang dikembalikan. Transaksi asli tidak diubah; retur dicatat sebagai dokumen sendiri dengan jurnal pembalik.">
        <template #actions>
          <v-btn variant="text" class="text-none" :disabled="saving" @click="nav.openOrder(order)">Batal</v-btn>
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-undo-variant" :disabled="Boolean(problem)" @click="confirmOpen = true">Proses retur</v-btn>
        </template>
      </PageHeader>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <EmptyState v-if="lines.length === 0" icon="mdi-check-all" title="Semua barang sudah diretur" description="Tidak ada sisa kuantitas yang dapat diretur pada transaksi ini." />

      <template v-else>
        <section class="wp-card mb-4" aria-label="Barang yang diretur">
          <h2 class="wp-section-title">Barang</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Produk</th><th class="wp-num">Sisa dapat diretur</th><th class="wp-num" style="width: 160px">Diretur</th><th>Kondisi barang</th><th class="wp-num">Perkiraan</th></tr>
              </thead>
              <tbody>
                <tr v-for="l in lines" :key="l.orderLineId">
                  <td class="wp-strong">{{ l.name }}</td>
                  <td class="wp-num">{{ formatQty(l.remaining) }} {{ l.uomName }}</td>
                  <td><v-text-field v-model.number="l.quantity" type="number" min="0" :max="l.remaining" step="any" density="compact" variant="outlined" hide-details :aria-label="`Kuantitas retur ${l.name}`" class="num-input" /></td>
                  <td>
                    <v-checkbox v-if="l.productType === 'GOODS'" v-model="l.restock" label="Layak jual, kembalikan ke stok" density="compact" hide-details color="primary" />
                    <span v-else class="wp-muted">Jasa (tanpa stok)</span>
                  </td>
                  <td class="wp-num">{{ l.quantity > 0 ? formatIdr(Math.round(l.unitNet * l.quantity * 100) / 100) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="wp-hint mt-2">Barang rusak jangan dicentang: tidak dikembalikan ke stok yang bisa dijual. Nominal final dihitung server dari total baris setelah diskon.</p>
        </section>

        <section class="wp-card" aria-label="Pengembalian dana">
          <h2 class="wp-section-title">Pengembalian dana, {{ formatIdr(previewTotal) }}</h2>
          <div class="wp-form-grid">
            <v-select v-model="methodId" :items="methods.map((m) => ({ value: m.id, title: m.name }))" label="Metode *" density="comfortable" variant="outlined" />
            <v-select
              v-if="isCash"
              v-model="sessionId"
              :items="sessions.map((s) => ({ value: s.id, title: `${s.registerName}, ${s.sessionNumber}` }))"
              label="Dibayar dari laci sesi *"
              no-data-text="Tidak ada sesi Anda yang sedang dibuka"
              density="comfortable"
              variant="outlined"
            />
            <v-text-field v-else v-model="reference" label="Referensi transfer pengembalian *" density="comfortable" variant="outlined" maxlength="120" />
          </div>
          <v-textarea v-model="reason" label="Alasan retur *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" />
          <v-checkbox
            v-model="confirmed"
            :label="isCash ? 'Uang sudah saya serahkan ke pelanggan' : 'Transfer pengembalian sudah saya kirim (bukti dicatat pada referensi)'"
            density="compact"
            hide-details
            color="primary"
          />
          <p v-if="problem" class="problem">{{ problem }}</p>
        </section>
      </template>

      <ConfirmDialog
        v-model="confirmOpen"
        title="Proses retur?"
        :message="`Pengembalian ${formatIdr(previewTotal)} melalui ${method?.name ?? ''} akan dijurnal dan tidak dapat dibatalkan. Barang yang dicentang layak jual kembali ke stok kasir.`"
        confirm-text="Ya, proses retur"
        icon="mdi-undo-variant"
        :loading="saving"
        @confirm="submit"
      />
    </template>
  </div>
</template>

<style scoped>
.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.problem {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--erp-status-warning);
}
</style>
