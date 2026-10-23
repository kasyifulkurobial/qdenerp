<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosSessionSummaryDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordStatusBar, { type WorkflowStep } from '@/components/common/RecordStatusBar.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { formatDateTime, formatIdr } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = usePosNavigation();

const s = ref<PosSessionSummaryDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const counted = ref<number | null>(null);
const reason = ref('');
const confirmOpen = ref(false);

const steps: WorkflowStep[] = [
  { key: 'OPEN', label: 'Dibuka', icon: 'mdi-lock-open-variant-outline' },
  { key: 'CLOSING', label: 'Hitung kas', icon: 'mdi-calculator-variant-outline' },
  { key: 'CLOSED', label: 'Ditutup', icon: 'mdi-lock-outline' },
];

function set(v: PosSessionSummaryDto) {
  s.value = v;
  workspace.updateTabTitle(`pos:session:${v.id}`, v.sessionNumber);
}

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await posApi.getSession(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat sesi';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'pos-session-detail' && load(), { immediate: true });

const mayOperate = computed(() => Boolean(s.value && (s.value.openedById === auth.user?.id || auth.hasPermission('pos.sessions.manage')) && auth.hasPermission('pos.sessions.close')));

async function run(action: () => Promise<PosSessionSummaryDto>) {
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

const startClosing = () => run(() => posApi.startClosing(s.value!.id, s.value!.version));
const resume = () => run(() => posApi.resumeSession(s.value!.id, s.value!.version));

const differenceCents = computed(() => (counted.value === null || !s.value ? null : Math.round(counted.value * 100) - Math.round(Number(s.value.currentExpectedCash) * 100)));
const closeProblem = computed(() => {
  if (counted.value === null || counted.value < 0) return 'Isi jumlah uang yang dihitung di laci';
  if (s.value && s.value.draftOrderCount > 0) return `Masih ada ${s.value.draftOrderCount} transaksi menunggu verifikasi`;
  if (differenceCents.value !== 0 && reason.value.trim().length < 5) return 'Ada selisih kas: isi alasannya (minimal 5 karakter)';
  return null;
});

async function close() {
  if (closeProblem.value) return;
  const done = await run(() => posApi.closeSession(s.value!.id, { version: s.value!.version, countedCash: counted.value!, differenceReason: reason.value.trim() || null }));
  confirmOpen.value = false;
  if (done) {
    counted.value = null;
    reason.value = '';
  }
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  const v = s.value;
  if (!v) return [];
  return [
    { id: `session-orders-${v.id}`, icon: 'mdi-receipt-text-outline', label: 'Transaksi', count: v.orderCount, onClick: () => nav.open(`/pos/orders?sessionId=${v.id}`, `Transaksi ${v.sessionNumber}`, 'mdi-receipt-text-outline', 'orders', `sessionId=${v.id}`) },
    {
      id: `session-drafts-${v.id}`,
      icon: 'mdi-timer-sand',
      label: 'Menunggu verifikasi',
      count: v.draftOrderCount,
      disabled: v.draftOrderCount === 0,
      disabledTooltip: 'Tidak ada transaksi tertunda',
      onClick: () => nav.open(`/pos/orders?sessionId=${v.id}&status=DRAFT`, 'Transaksi tertunda', 'mdi-timer-sand', 'orders', `sessionId=${v.id}&status=DRAFT`),
    },
    { id: `session-payments-${v.id}`, icon: 'mdi-cash-multiple', label: 'Pembayaran', count: v.payments.length, onClick: () => nav.open(`/pos/payments?sessionId=${v.id}`, `Pembayaran ${v.sessionNumber}`, 'mdi-cash-multiple', 'payments', `sessionId=${v.id}`) },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !s" :rows="4" :columns="3" />
    <EmptyState v-else-if="loadError && !s" icon="mdi-alert-circle-outline" title="Sesi tidak dapat dimuat" :description="loadError" />

    <template v-else-if="s">
      <PageHeader :title="s.sessionNumber" :subtitle="`${s.registerName}, dibuka ${formatDateTime(s.openedAt)} oleh ${s.openedByName ?? '—'}`">
        <template #actions>
          <v-btn v-if="s.status !== 'CLOSED' && auth.hasPermission('pos.sell')" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-cash-register" @click="nav.enterRegister(s.registerId)">Ke layar kasir</v-btn>
          <v-btn v-if="s.status === 'OPEN' && mayOperate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-calculator-variant-outline" :loading="busy" @click="startClosing">Mulai tutup sesi</v-btn>
          <v-btn v-if="s.status === 'CLOSING' && mayOperate" variant="text" class="text-none" :disabled="busy" @click="resume">Lanjut berjualan</v-btn>
        </template>
      </PageHeader>

      <div class="mb-4"><RecordStatusBar :status="s.status" :steps="steps" /></div>
      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>

      <section class="wp-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="wp-facts mt-4">
          <div><dt>Kas awal</dt><dd>{{ formatIdr(s.openingCash) }}</dd></div>
          <div><dt>Penjualan</dt><dd>{{ formatIdr(s.salesTotal) }}, {{ s.orderCount }} transaksi</dd></div>
          <div><dt>Retur dari sesi ini</dt><dd>{{ formatIdr(s.refundTotal) }}</dd></div>
          <div><dt>Retur tunai dari laci</dt><dd>{{ formatIdr(s.cashRefunds) }}</dd></div>
          <div><dt>{{ s.status === 'CLOSED' ? 'Kas seharusnya' : 'Kas seharusnya saat ini' }}</dt><dd>{{ formatIdr(s.status === 'CLOSED' ? s.expectedCash : s.currentExpectedCash) }}</dd></div>
          <template v-if="s.status === 'CLOSED'">
            <div><dt>Kas dihitung</dt><dd>{{ formatIdr(s.countedCash) }}</dd></div>
            <div><dt>Selisih</dt><dd :class="{ 'wp-negative': Number(s.cashDifference) !== 0 }">{{ formatIdr(s.cashDifference) }}</dd></div>
            <div><dt>Ditutup</dt><dd>{{ formatDateTime(s.closedAt) }}, {{ s.closedByName ?? '—' }}</dd></div>
          </template>
        </dl>
        <p v-if="s.differenceReason" class="wp-hint mt-3">Alasan selisih: {{ s.differenceReason }}</p>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Pembayaran terkonfirmasi per metode</h2>
        <p v-if="s.payments.length === 0" class="wp-hint">Belum ada pembayaran.</p>
        <table v-else class="wp-table">
          <thead><tr><th>Metode</th><th class="wp-num">Jumlah (setelah kembalian)</th></tr></thead>
          <tbody>
            <tr v-for="p in s.payments" :key="p.methodName"><td>{{ p.methodName }}</td><td class="wp-num">{{ formatIdr(p.amount) }}</td></tr>
          </tbody>
        </table>
        <p class="wp-hint mt-2">Transfer dan QRIS dikonfirmasi manual oleh kasir; angka ini bukan saldo bank yang sudah mengendap.</p>
      </section>

      <section v-if="s.status === 'CLOSING' && mayOperate" class="wp-card mb-4" aria-label="Hitung kas">
        <h2 class="wp-section-title">Hitung kas di laci</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="counted" type="number" min="0" step="0.01" label="Uang yang dihitung *" density="comfortable" variant="outlined" autofocus />
          <div class="diff">
            <span class="wp-muted">Kas seharusnya {{ formatIdr(s.currentExpectedCash) }}</span>
            <span v-if="differenceCents !== null" :class="differenceCents === 0 ? 'wp-ok' : 'wp-negative'">
              {{ differenceCents === 0 ? 'Sesuai' : `${differenceCents < 0 ? 'Kurang' : 'Lebih'} ${formatIdr(Math.abs(differenceCents) / 100)}` }}
            </span>
          </div>
        </div>
        <v-textarea v-if="differenceCents !== null && differenceCents !== 0" v-model="reason" label="Alasan selisih *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" hint="Selisih dijurnal ke akun selisih kas kasir; tidak ada pembayaran yang dibuat-buat" persistent-hint />
        <div class="wp-toolbar mt-3">
          <span v-if="closeProblem" class="wp-muted">{{ closeProblem }}</span>
          <v-spacer />
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-lock-outline" :disabled="Boolean(closeProblem)" @click="confirmOpen = true">Tutup sesi</v-btn>
        </div>
      </section>

      <JournalEntriesPanel v-if="s.differenceEntry" :entries="[s.differenceEntry]" />

      <ConfirmDialog
        v-model="confirmOpen"
        title="Tutup sesi kasir?"
        :message="`Kas dihitung ${formatIdr(counted ?? 0)}. ${differenceCents ? 'Selisih akan dijurnal ke akun selisih kas. ' : ''}Sesi yang ditutup tidak dapat dibuka atau diubah lagi.`"
        confirm-text="Ya, tutup sesi"
        icon="mdi-lock-outline"
        :loading="busy"
        @confirm="close"
      />
    </template>
  </div>
</template>

<style scoped>
.diff {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  font-size: 14px;
  font-weight: 600;
}
</style>
