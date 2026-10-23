<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { GarmentWorkOrderDetailDto, GarmentWorkOrderStatus } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordStatusBar, { type WorkflowStep } from '@/components/common/RecordStatusBar.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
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
const w = ref<GarmentWorkOrderDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref(false);
const done = ref<Record<string, number>>({});
const note = ref('');
const pending = ref<GarmentWorkOrderStatus | null>(null);
const canManage = computed(() => auth.hasPermission('garment.production.manage'));

const steps: WorkflowStep[] = [
  { key: 'DRAFT', label: 'Draf' },
  { key: 'PLANNED', label: 'Direncanakan' },
  { key: 'IN_PROGRESS', label: 'Dikerjakan' },
  { key: 'COMPLETED', label: 'Selesai' },
];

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
    error.value = err instanceof Error ? err.message : 'Gagal memuat perintah';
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
    error.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
  } finally {
    busy.value = false;
    pending.value = null;
  }
}

const canProgress = computed(() => canManage.value && (w.value?.status === 'PLANNED' || w.value?.status === 'IN_PROGRESS'));
const progressLines = computed(() => Object.entries(done.value).filter(([, n]) => n > 0).map(([lineId, n]) => ({ lineId, quantity: Math.floor(n) })));
const progressProblem = computed(() => {
  if (note.value.trim().length < 3) return 'Isi catatan progres (min. 3 karakter)';
  for (const l of w.value?.lines ?? []) {
    const add = done.value[l.id] || 0;
    if (add && Number(l.completedQuantity) + add > Number(l.plannedQuantity)) return `${l.productName}: melebihi rencana`;
  }
  return null;
});
const saveProgress = () => run(async () => {
  const res = await garmentApi.progress(w.value!.id, w.value!.version, note.value.trim(), progressLines.value);
  note.value = '';
  return res;
});

const smartButtons = computed<SmartButtonItem[]>(() =>
  w.value
    ? [
        { id: `wo-so-${w.value.id}`, icon: 'mdi-cart-outline', label: 'Pesanan Penjualan', count: w.value.salesOrderNumber ?? 0, disabled: !w.value.salesOrderId, disabledTooltip: 'Tidak ditautkan', to: w.value.salesOrderId ? `/sales/orders/${w.value.salesOrderId}` : undefined, module: 'sales', permission: 'sales.read' },
        { id: `wo-model-${w.value.id}`, icon: 'mdi-tshirt-crew-outline', label: 'Model', count: w.value.modelName, onClick: () => open(`/garment/models/${w.value!.modelId}`, w.value!.modelName, 'mdi-tshirt-crew-outline', 'model', w.value!.modelId) },
      ]
    : [],
);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !w" :rows="4" :columns="4" />
    <EmptyState v-else-if="error && !w" icon="mdi-alert-circle-outline" title="Perintah tidak dapat dimuat" :description="error" />
    <template v-else-if="w">
      <PageHeader :title="w.number" :subtitle="`${w.modelName}, ${w.responsibleName ?? 'tanpa penanggung jawab'}, tenggat ${formatDate(w.dueDate)}`">
        <template #actions>
          <template v-if="canManage">
            <v-btn
              v-for="s in WO_TRANSITIONS[w.status]"
              :key="s"
              :color="s === 'CANCELLED' ? 'error' : 'primary'"
              :variant="s === 'CANCELLED' || s === 'DRAFT' ? 'text' : 'flat'"
              class="text-none"
              :disabled="busy"
              @click="pending = s"
            >
              {{ s === 'CANCELLED' ? 'Batalkan' : s === 'DRAFT' ? 'Kembali ke draf' : `Tandai ${WO_STATUS[s].label.toLowerCase()}` }}
            </v-btn>
          </template>
        </template>
      </PageHeader>
      <div class="mb-4"><RecordStatusBar :status="w.status" :steps="steps" cancelled-title="PERINTAH DIBATALKAN" /></div>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert type="info" variant="tonal" density="compact" class="mb-4">Pelacakan operasional: progres produksi tidak mengurangi bahan baku dan tidak menambah stok barang jadi. Terima barang jadi lewat dokumen Inventory bila diperlukan.</v-alert>
      <section class="wp-card mb-4"><RecordSmartButtons :items="smartButtons" /></section>

      <section class="wp-card mb-4" aria-label="Varian">
        <h2 class="wp-section-title">Varian, {{ formatQty(w.completedQuantity) }} / {{ formatQty(w.plannedQuantity) }} pcs</h2>
        <table class="wp-table">
          <thead><tr><th>Varian</th><th class="wp-num">Rencana</th><th class="wp-num">Selesai</th><th v-if="canProgress" class="wp-num" style="width: 150px">Tambah selesai</th></tr></thead>
          <tbody>
            <tr v-for="l in w.lines" :key="l.id">
              <td><span class="wp-strong">{{ l.productName }}</span> <span class="wp-muted">{{ l.sku }}</span></td>
              <td class="wp-num">{{ formatQty(l.plannedQuantity) }}</td>
              <td class="wp-num" :class="{ 'wp-ok': Number(l.completedQuantity) >= Number(l.plannedQuantity) }">{{ formatQty(l.completedQuantity) }}</td>
              <td v-if="canProgress" class="wp-num">
                <input v-model.number="done[l.id]" class="qty" type="number" min="0" :max="Number(l.plannedQuantity) - Number(l.completedQuantity)" step="1" :aria-label="`Tambah selesai ${l.productName}`" />
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="canProgress" class="wp-toolbar mt-3">
          <v-text-field v-model="note" label="Catatan progres *" placeholder="Jahit batch 1 selesai" density="compact" variant="outlined" hide-details class="wp-grow" maxlength="500" />
          <v-btn color="primary" elevation="0" class="text-none" :loading="busy" :disabled="Boolean(progressProblem)" :title="progressProblem ?? undefined" @click="saveProgress">Catat progres</v-btn>
        </div>
      </section>

      <section class="wp-card" aria-label="Riwayat">
        <h2 class="wp-section-title">Riwayat</h2>
        <div v-for="g in w.logs" :key="g.id" class="log">
          <span class="wp-muted">{{ formatDateTime(g.createdAt) }}, {{ g.userName ?? '—' }}</span>
          <span>{{ g.note }}<span v-if="g.quantities" class="wp-muted"> (+{{ Object.values(g.quantities).reduce((s, q) => s + Number(q), 0) }} pcs)</span></span>
        </div>
      </section>

      <ConfirmDialog
        :model-value="pending !== null"
        :title="pending === 'CANCELLED' ? 'Batalkan perintah?' : `Ubah status ke ${pending ? WO_STATUS[pending].label : ''}?`"
        :message="pending === 'COMPLETED' ? 'Perintah selesai tidak dapat diubah lagi.' : pending === 'CANCELLED' ? 'Perintah yang dibatalkan tidak dapat dilanjutkan.' : 'Status dicatat di riwayat.'"
        confirm-text="Ya, ubah"
        :color="pending === 'CANCELLED' ? '#C65E5E' : undefined"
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
