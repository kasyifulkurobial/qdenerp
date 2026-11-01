<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PosSessionSummaryDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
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

const steps: RecordStep[] = [
  { key: 'OPEN', label: 'Open' },
  { key: 'CLOSING', label: 'Closing' },
  { key: 'CLOSED', label: 'Closed' },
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
    loadError.value = err instanceof Error ? err.message : 'The session could not be loaded';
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
    actionError.value = err instanceof Error ? err.message : 'The action could not be completed';
    return false;
  } finally {
    busy.value = false;
  }
}

const startClosing = () => run(() => posApi.startClosing(s.value!.id, s.value!.version));
const resume = () => run(() => posApi.resumeSession(s.value!.id, s.value!.version));

const differenceCents = computed(() => (counted.value === null || !s.value ? null : Math.round(counted.value * 100) - Math.round(Number(s.value.currentExpectedCash) * 100)));
const closeProblem = computed(() => {
  if (counted.value === null || counted.value < 0) return 'Enter the cash counted in the drawer';
  if (s.value && s.value.draftOrderCount > 0) return `${s.value.draftOrderCount} order(s) still awaiting payment confirmation`;
  if (differenceCents.value !== 0 && reason.value.trim().length < 5) return 'There is a cash difference: enter the reason (at least 5 characters)';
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

/** One order opens its form, several open the list filtered to this session. */
async function openOrders(v: PosSessionSummaryDto, count: number, status?: 'DRAFT') {
  if (count === 1) {
    const page = await posApi.getOrders({ sessionId: v.id, status, limit: 1 }).catch(() => null);
    const only = page?.items[0];
    if (only) return nav.openOrder(only);
  }
  const query = status ? `sessionId=${v.id}&status=${status}` : `sessionId=${v.id}`;
  nav.open(`/pos/orders?${query}`, status ? `Pending orders ${v.sessionNumber}` : `Orders ${v.sessionNumber}`, status ? 'mdi-timer-sand' : 'mdi-receipt-text-outline', 'orders', query);
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  const v = s.value;
  if (!v) return [];
  return [
    { id: `session-orders-${v.id}`, icon: 'mdi-receipt-text-outline', label: 'Orders', count: v.orderCount, onClick: () => openOrders(v, v.orderCount) },
    { id: `session-drafts-${v.id}`, icon: 'mdi-timer-sand', label: 'Awaiting confirmation', count: v.draftOrderCount, onClick: () => openOrders(v, v.draftOrderCount, 'DRAFT') },
    { id: `session-payments-${v.id}`, icon: 'mdi-cash-multiple', label: 'Payments', count: v.payments.length, onClick: () => nav.open(`/pos/payments?sessionId=${v.id}`, `Payments ${v.sessionNumber}`, 'mdi-cash-multiple', 'payments', `sessionId=${v.id}`) },
  ];
});

/** Closing is the next step of an open session; the final close happens in the cash count below. */
const actions = computed<RecordAction[]>(() => {
  const v = s.value;
  if (!v) return [];
  const list: RecordAction[] = [];
  if (v.status === 'OPEN' && mayOperate.value) list.push({ id: 'close', label: 'Close session', icon: 'mdi-calculator-variant-outline', primary: true, loading: busy.value, onClick: startClosing });
  if (v.status === 'CLOSING' && mayOperate.value) list.push({ id: 'resume', label: 'Resume selling', icon: 'mdi-play-outline', disabled: busy.value, onClick: resume });
  if (v.status !== 'CLOSED' && auth.hasPermission('pos.sell')) list.push({ id: 'register', label: 'Go to register', icon: 'mdi-cash-register', onClick: () => nav.enterRegister(v.registerId) });
  return list;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !s" :rows="4" :columns="3" />
    <EmptyState v-else-if="loadError && !s" icon="mdi-alert-circle-outline" title="The session could not be loaded" :description="loadError" />

    <template v-else-if="s">
      <RecordHeader
        :title="s.sessionNumber"
        :subtitle="`${s.registerName}, opened ${formatDateTime(s.openedAt)} by ${s.openedByName ?? '—'}`"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="steps"
        :current-step="s.status"
      />

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>

      <section class="wp-card mb-4">
        <dl class="wp-facts">
          <div><dt>Opening cash</dt><dd>{{ formatIdr(s.openingCash) }}</dd></div>
          <div><dt>Sales</dt><dd>{{ formatIdr(s.salesTotal) }}, {{ s.orderCount }} orders</dd></div>
          <div><dt>Refunds from this session</dt><dd>{{ formatIdr(s.refundTotal) }}</dd></div>
          <div><dt>Cash refunds from the drawer</dt><dd>{{ formatIdr(s.cashRefunds) }}</dd></div>
          <div><dt>{{ s.status === 'CLOSED' ? 'Expected cash' : 'Expected cash now' }}</dt><dd>{{ formatIdr(s.status === 'CLOSED' ? s.expectedCash : s.currentExpectedCash) }}</dd></div>
          <template v-if="s.status === 'CLOSED'">
            <div><dt>Counted cash</dt><dd>{{ formatIdr(s.countedCash) }}</dd></div>
            <div><dt>Difference</dt><dd :class="{ 'wp-negative': Number(s.cashDifference) !== 0 }">{{ formatIdr(s.cashDifference) }}</dd></div>
            <div><dt>Closed</dt><dd>{{ formatDateTime(s.closedAt) }}, {{ s.closedByName ?? '—' }}</dd></div>
          </template>
        </dl>
        <p v-if="s.differenceReason" class="wp-hint mt-3">Difference reason: {{ s.differenceReason }}</p>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Confirmed payments by method</h2>
        <p v-if="s.payments.length === 0" class="wp-hint">No payments yet.</p>
        <table v-else class="wp-table">
          <thead><tr><th>Method</th><th class="wp-num">Amount (net of change)</th></tr></thead>
          <tbody>
            <tr v-for="p in s.payments" :key="p.methodName"><td>{{ p.methodName }}</td><td class="wp-num">{{ formatIdr(p.amount) }}</td></tr>
          </tbody>
        </table>
        <p class="wp-hint mt-2">Bank transfers and QRIS are confirmed manually by the cashier; these figures are not a settled bank balance.</p>
      </section>

      <section v-if="s.status === 'CLOSING' && mayOperate" class="wp-card mb-4" aria-label="Cash count">
        <h2 class="wp-section-title">Count the cash in the drawer</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="counted" type="number" min="0" step="0.01" label="Counted cash *" density="comfortable" variant="outlined" autofocus />
          <div class="diff">
            <span class="wp-muted">Expected cash {{ formatIdr(s.currentExpectedCash) }}</span>
            <span v-if="differenceCents !== null" :class="differenceCents === 0 ? 'wp-ok' : 'wp-negative'">
              {{ differenceCents === 0 ? 'Matches' : `${differenceCents < 0 ? 'Short' : 'Over'} ${formatIdr(Math.abs(differenceCents) / 100)}` }}
            </span>
          </div>
        </div>
        <v-textarea v-if="differenceCents !== null && differenceCents !== 0" v-model="reason" label="Difference reason *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" hint="The difference is posted to the register's cash difference account; no payments are invented" persistent-hint />
        <div class="wp-toolbar mt-3">
          <span v-if="closeProblem" class="wp-muted">{{ closeProblem }}</span>
          <v-spacer />
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-lock-outline" :disabled="Boolean(closeProblem)" @click="confirmOpen = true">Close session</v-btn>
        </div>
      </section>

      <JournalEntriesPanel v-if="s.differenceEntry" :entries="[s.differenceEntry]" />

      <ConfirmDialog
        v-model="confirmOpen"
        title="Close this session?"
        :message="`Counted cash ${formatIdr(counted ?? 0)}. ${differenceCents ? 'The difference will be posted to the cash difference account. ' : ''}A closed session cannot be reopened or changed.`"
        confirm-text="Yes, close session"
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
