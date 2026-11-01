<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { GarmentWorkOrderDetailDto, GarmentWorkOrderStatus } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { garmentApi } from '@/features/garment/garment.service';
import { WO_STATUS, WO_TRANSITIONS } from '@/features/garment/garment.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';
import { formatDateTime, formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('garment');
const openSales = useTabNavigation('sales');
const { openProduct } = useMasterDataNavigation();
const w = ref<GarmentWorkOrderDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref(false);
const done = ref<Record<string, number>>({});
const note = ref('');
const pending = ref<GarmentWorkOrderStatus | null>(null);
const canManage = computed(() => auth.hasPermission('garment.production.manage'));

const steps: RecordStep[] = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'PLANNED', label: 'Planned' },
  { key: 'IN_PROGRESS', label: 'In progress' },
  { key: 'COMPLETED', label: 'Completed' },
];
const CANCELLED_TONE = { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
const TRANSITION_LABEL: Record<GarmentWorkOrderStatus, string> = {
  DRAFT: 'Back to draft',
  PLANNED: 'Mark as planned',
  IN_PROGRESS: 'Start production',
  COMPLETED: 'Mark as completed',
  CANCELLED: 'Cancel work order',
};

function set(v: GarmentWorkOrderDetailDto) {
  w.value = v;
  done.value = {};
  workspace.updateTabTitle(`garment:work-order:${v.id}`, v.number);
}
async function load() {
  loading.value = true;
  try {
    set(await garmentApi.getWorkOrder(route.params.id as string));
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The work order could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'garment-work-order' && load(), { immediate: true });

async function run(action: () => Promise<GarmentWorkOrderDetailDto>) {
  busy.value = true;
  error.value = null;
  try {
    set(await action());
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The action could not be completed';
  } finally {
    busy.value = false;
    pending.value = null;
  }
}

const canProgress = computed(() => canManage.value && (w.value?.status === 'PLANNED' || w.value?.status === 'IN_PROGRESS'));
const progressLines = computed(() => Object.entries(done.value).filter(([, n]) => n > 0).map(([lineId, n]) => ({ lineId, quantity: Math.floor(n) })));
const progressProblem = computed(() => {
  if (note.value.trim().length < 3) return 'Enter a progress note (at least 3 characters)';
  for (const l of w.value?.lines ?? []) {
    const add = done.value[l.id] || 0;
    if (add && Number(l.completedQuantity) + add > Number(l.plannedQuantity)) return `${l.productName}: exceeds the planned quantity`;
  }
  return null;
});
const saveProgress = () => run(async () => {
  const res = await garmentApi.progress(w.value!.id, w.value!.version, note.value.trim(), progressLines.value);
  note.value = '';
  return res;
});

const smartButtons = computed<SmartButtonItem[]>(() => {
  const wo = w.value;
  if (!wo) return [];
  const items: SmartButtonItem[] = [];
  if (wo.salesOrderId) {
    const soId = wo.salesOrderId;
    items.push({ id: `wo-so-${wo.id}`, icon: 'mdi-cart-outline', label: 'Sales order', count: wo.salesOrderNumber ?? undefined, onClick: () => openSales(`/sales/orders/${soId}`, wo.salesOrderNumber ?? 'Sales order', 'mdi-cart-outline', 'order-detail', soId), module: 'sales', permission: 'sales.read' });
  }
  items.push({ id: `wo-model-${wo.id}`, icon: 'mdi-tshirt-crew-outline', label: 'Model', count: wo.modelName, onClick: () => open(`/garment/models/${wo.modelId}`, wo.modelName, 'mdi-tshirt-crew-outline', 'model', wo.modelId) });
  return items;
});

/** Forward transitions are the next step (filled); back to draft is plain; cancelling sits under "More". */
const actions = computed<RecordAction[]>(() => {
  const wo = w.value;
  if (!wo || !canManage.value) return [];
  return WO_TRANSITIONS[wo.status].map((s) => ({
    id: s,
    label: TRANSITION_LABEL[s],
    primary: s !== 'CANCELLED' && s !== 'DRAFT',
    danger: s === 'CANCELLED',
    disabled: busy.value,
    onClick: () => (pending.value = s),
  }));
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !w" :rows="4" :columns="4" />
    <EmptyState v-else-if="error && !w" icon="mdi-alert-circle-outline" title="The work order could not be loaded" :description="error" />
    <template v-else-if="w">
      <RecordHeader
        :title="w.number"
        :subtitle="`${w.modelName}, ${w.responsibleName ?? 'no responsible'}, due ${formatDate(w.dueDate)}`"
        :status="w.status === 'CANCELLED' ? CANCELLED_TONE : null"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="w.status === 'CANCELLED' ? [] : steps"
        :current-step="w.status"
      />
      <v-alert v-if="w.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">This work order was cancelled.</v-alert>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert type="info" variant="tonal" density="compact" class="mb-4">Operational tracking: production progress does not consume raw materials or add finished goods to stock. Receive finished goods with an Inventory document when needed.</v-alert>

      <section class="wp-card mb-4" aria-label="Variants">
        <h2 class="wp-section-title">Variants, {{ formatQty(w.completedQuantity) }} / {{ formatQty(w.plannedQuantity) }} pcs</h2>
        <table class="wp-table">
          <thead><tr><th>Variant</th><th class="wp-num">Planned</th><th class="wp-num">Completed</th><th v-if="canProgress" class="wp-num" style="width: 150px">Add completed</th></tr></thead>
          <tbody>
            <tr v-for="l in w.lines" :key="l.id">
              <td>
                <div class="d-flex align-center gap-1">
                  <button
                    v-if="l.productId"
                    type="button"
                    class="link-btn wp-strong"
                    @click="openProduct(l.productId, l.productName)"
                  >
                    {{ l.productName }}
                  </button>
                  <span v-else class="wp-strong">{{ l.productName }}</span>
                  <v-tooltip v-if="l.productId" text="Open master product" location="top">
                    <template #activator="{ props: tip }">
                      <v-btn
                        v-bind="tip"
                        icon="mdi-arrow-top-right"
                        variant="text"
                        size="x-small"
                        color="primary"
                        class="product-link-btn"
                        aria-label="Open master product"
                        @click="openProduct(l.productId, l.productName)"
                      />
                    </template>
                  </v-tooltip>
                </div>
                <span class="wp-muted">{{ l.sku }}</span>
              </td>
              <td class="wp-num">{{ formatQty(l.plannedQuantity) }}</td>
              <td class="wp-num" :class="{ 'wp-ok': Number(l.completedQuantity) >= Number(l.plannedQuantity) }">{{ formatQty(l.completedQuantity) }}</td>
              <td v-if="canProgress" class="wp-num">
                <input v-model.number="done[l.id]" class="qty" type="number" min="0" :max="Number(l.plannedQuantity) - Number(l.completedQuantity)" step="1" :aria-label="`Add completed ${l.productName}`" />
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="canProgress" class="wp-toolbar mt-3">
          <v-text-field v-model="note" label="Progress note *" placeholder="Sewing batch 1 done" density="compact" variant="outlined" hide-details class="wp-grow" maxlength="500" />
          <v-btn color="primary" elevation="0" class="text-none" :loading="busy" :disabled="Boolean(progressProblem)" :title="progressProblem ?? undefined" @click="saveProgress">Log progress</v-btn>
        </div>
      </section>

      <section class="wp-card" aria-label="History">
        <h2 class="wp-section-title">History</h2>
        <div v-for="g in w.logs" :key="g.id" class="log">
          <span class="wp-muted">{{ formatDateTime(g.createdAt) }}, {{ g.userName ?? '—' }}</span>
          <span>{{ g.note }}<span v-if="g.quantities" class="wp-muted"> (+{{ Object.values(g.quantities).reduce((s, q) => s + Number(q), 0) }} pcs)</span></span>
        </div>
      </section>

      <ConfirmDialog
        :model-value="pending !== null"
        :title="pending === 'CANCELLED' ? 'Cancel this work order?' : `Change the status to ${pending ? WO_STATUS[pending].label : ''}?`"
        :message="pending === 'COMPLETED' ? 'A completed work order cannot be changed again.' : pending === 'CANCELLED' ? 'A cancelled work order cannot be continued.' : 'The status change is recorded in the history.'"
        confirm-text="Change status"
        :color="pending === 'CANCELLED' ? 'error' : undefined"
        :loading="busy"
        @update:model-value="(v: boolean) => !v && (pending = null)"
        @confirm="run(() => garmentApi.setStatus(w!.id, w!.version, pending!))"
      />
    </template>
  </div>
</template>

<style scoped>
.qty {
  width: 96px;
  text-align: left;
  padding: 4px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
}

.qty:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.log {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 0;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
}
</style>
