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
import { useTabBack } from '@/composables/useTabNavigation';
import { formatIdr, formatQty } from '@/features/pos/pos.meta';

interface ReturnLine {
  orderLineId: string;
  name: string;
  productType: 'GOODS' | 'SERVICE';
  uomName: string;
  remaining: number;
  /** Paid per unit (untaxed + PPN, after discount), for the preview only. */
  unitNet: number;
  quantity: number;
  restock: boolean;
}

const route = useRoute();
const auth = useAuthStore();
const nav = usePosNavigation();
const tabBack = useTabBack();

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
        unitNet: (Number(l.untaxedAmount) + Number(l.taxAmount)) / Number(l.quantity),
        quantity: 0,
        restock: l.productType === 'GOODS',
      }))
      .filter((l) => l.remaining > 0);
    methodId.value = methods.value.find((x) => x.type === 'CASH')?.id ?? methods.value[0]?.id ?? null;
    sessionId.value = sessions.value.find((x) => x.registerId === o.registerId)?.id ?? sessions.value[0]?.id ?? null;
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'The order could not be loaded';
  } finally {
    loading.value = false;
  }
});

const method = computed(() => methods.value.find((m) => m.id === methodId.value) ?? null);
const isCash = computed(() => method.value?.type === 'CASH');
const selected = computed(() => lines.value.filter((l) => l.quantity > 0));
const previewTotal = computed(() => selected.value.reduce((s, l) => s + Math.round(l.unitNet * l.quantity * 100), 0) / 100);

const problem = computed(() => {
  if (selected.value.length === 0) return 'Enter a refund quantity on at least one line';
  if (selected.value.some((l) => l.quantity > l.remaining)) return 'The refund quantity exceeds what can still be refunded';
  if (!method.value) return 'Choose the refund method';
  if (isCash.value && !sessionId.value) return 'A cash refund needs one of your open sessions';
  if (!isCash.value && reference.value.trim().length < 3) return 'Enter the reference of the refund transfer';
  if (reason.value.trim().length < 5) return 'Enter the refund reason (at least 5 characters)';
  if (!confirmed.value) return isCash.value ? 'Confirm that the money was handed to the customer' : 'Confirm that the refund transfer was sent';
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
    error.value = err instanceof Error ? err.message : 'The refund could not be processed';
    confirmOpen.value = false;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading" :rows="4" :columns="4" />
    <EmptyState v-else-if="loadError || !order" icon="mdi-alert-circle-outline" title="The order could not be loaded" :description="loadError ?? ''" />
    <template v-else>
      <PageHeader :title="`Refund ${order.orderNumber}`" subtitle="Choose the items being returned. The original order is not changed; the refund is recorded as its own document with a reversing journal entry.">
        <template #actions>
          <v-btn variant="text" class="text-none" :disabled="saving" @click="tabBack(() => nav.openOrder(order!))">Discard</v-btn>
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-undo-variant" :disabled="Boolean(problem)" @click="confirmOpen = true">Process refund</v-btn>
        </template>
      </PageHeader>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <EmptyState v-if="lines.length === 0" icon="mdi-check-all" title="All items have been refunded" description="Nothing is left to refund on this order." />

      <template v-else>
        <section class="wp-card mb-4" aria-label="Items to refund">
          <h2 class="wp-section-title">Items</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Product</th><th class="wp-num">Refundable</th><th class="wp-num" style="width: 160px">Refund quantity</th><th>Item condition</th><th class="wp-num">Estimate</th></tr>
              </thead>
              <tbody>
                <tr v-for="l in lines" :key="l.orderLineId">
                  <td class="wp-strong">{{ l.name }}</td>
                  <td class="wp-num">{{ formatQty(l.remaining) }} {{ l.uomName }}</td>
                  <td><v-text-field v-model.number="l.quantity" type="number" min="0" :max="l.remaining" step="any" density="compact" variant="outlined" hide-details :aria-label="`Refund quantity ${l.name}`" class="num-input" /></td>
                  <td>
                    <v-checkbox v-if="l.productType === 'GOODS'" v-model="l.restock" label="Sellable, return to stock" density="compact" hide-details color="primary" />
                    <span v-else class="wp-muted">Service (no stock)</span>
                  </td>
                  <td class="wp-num">{{ l.quantity > 0 ? formatIdr(Math.round(l.unitNet * l.quantity * 100) / 100) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="wp-hint mt-2">Leave damaged items unticked: they are not returned to sellable stock. The final amount is calculated by the server from what the customer paid per line (including PPN); cash refunds are rounded according to the register settings.</p>
        </section>

        <section class="wp-card" aria-label="Refund payment">
          <h2 class="wp-section-title">Refund payment, {{ formatIdr(previewTotal) }}</h2>
          <div class="wp-form-grid">
            <v-select v-model="methodId" :items="methods.map((m) => ({ value: m.id, title: m.name }))" label="Method *" density="comfortable" variant="outlined" />
            <v-select
              v-if="isCash"
              v-model="sessionId"
              :items="sessions.map((s) => ({ value: s.id, title: `${s.registerName}, ${s.sessionNumber}` }))"
              label="Paid from the drawer of session *"
              no-data-text="You have no open session"
              density="comfortable"
              variant="outlined"
            />
            <v-text-field v-else v-model="reference" label="Refund transfer reference *" density="comfortable" variant="outlined" maxlength="120" />
          </div>
          <v-textarea v-model="reason" label="Refund reason *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" />
          <v-checkbox
            v-model="confirmed"
            :label="isCash ? 'I handed the money to the customer' : 'I sent the refund transfer (proof recorded in the reference)'"
            density="compact"
            hide-details
            color="primary"
          />
          <p v-if="problem" class="problem">{{ problem }}</p>
        </section>
      </template>

      <ConfirmDialog
        v-model="confirmOpen"
        title="Process the refund?"
        :message="`A refund of ${formatIdr(previewTotal)} via ${method?.name ?? ''} will be posted and cannot be undone. Items marked as sellable return to the register's stock.`"
        confirm-text="Yes, process refund"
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
