<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { GarmentWorkOrderListItemDto, GarmentWorkOrderStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { garmentApi } from '@/features/garment/garment.service';
import { WO_STATUS, WO_TRANSITIONS } from '@/features/garment/garment.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';
import { formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const open = useTabNavigation('garment');
const canManage = computed(() => auth.hasPermission('garment.production.manage'));
const view = ref<ViewMode>('kanban');
const link = { salesOrderId: (route.query.salesOrderId as string) || undefined, modelId: (route.query.modelId as string) || undefined };
const list = useRequest(() => garmentApi.getWorkOrders({ ...link, limit: 200 }));
const error = ref<string | null>(null);
watch(view, () => list.run(), { immediate: true });

const columns: DataTableColumn[] = [
  { key: 'number', label: 'Number', width: '160px' },
  { key: 'modelName', label: 'Model' },
  { key: 'salesOrderNumber', label: 'Sales order', width: '170px' },
  { key: 'responsibleName', label: 'Responsible', width: '180px' },
  { key: 'dueDate', label: 'Due date', width: '120px' },
  { key: 'progress', label: 'Completed / planned', width: '160px' },
  { key: 'status', label: 'Status', width: '140px' },
];
const kanbanColumns = (Object.keys(WO_STATUS) as GarmentWorkOrderStatus[]).map((k) => ({ key: k, label: WO_STATUS[k].label, tone: WO_STATUS[k].color }));
const openWo = (w: GarmentWorkOrderListItemDto) => open(`/garment/work-orders/${w.id}`, w.number, 'mdi-factory', 'work-order', w.id);

/** Board moves and the per-card status menu share one path, with the same transition rules as the server. */
async function move(w: GarmentWorkOrderListItemDto, status: string) {
  error.value = null;
  try {
    const updated = await garmentApi.setStatus(w.id, w.version, status as GarmentWorkOrderStatus);
    list.data.value = list.data.value ? { ...list.data.value, items: list.data.value.items.map((x) => (x.id === w.id ? { ...x, status: updated.status, version: updated.version } : x)) } : null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The status could not be changed';
    await list.run();
  }
}
const pct = (w: GarmentWorkOrderListItemDto) => (Number(w.plannedQuantity) ? Math.round((Number(w.completedQuantity) / Number(w.plannedQuantity)) * 100) : 0);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Production" subtitle="Garment work orders. Progress is operational tracking: raw materials and finished goods are not posted to stock.">
      <template #actions>
        <ViewSwitcher v-model="view" :available-views="['kanban', 'list']" />
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/garment/work-orders/new', 'New Work Order', 'mdi-plus-box-outline', 'work-order-new')">New work order</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="error || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error || list.error.value }}</v-alert>

    <KanbanBoard
      v-if="view === 'kanban'"
      :columns="kanbanColumns"
      :items="list.data.value?.items ?? []"
      :column-of="(w) => w.status"
      :can-drop="(w, col) => WO_TRANSITIONS[w.status].includes(col as GarmentWorkOrderStatus)"
      :disabled="!canManage"
      @move="(w, col) => move(w, col)"
      @open="openWo"
    >
      <template #card="{ item }">
        <button type="button" class="card-title" @click="openWo(item)">{{ item.number }}</button>
        <div class="wp-muted">{{ item.modelName }}{{ item.salesOrderNumber ? `, ${item.salesOrderNumber}` : '' }}</div>
        <div class="bar" role="progressbar" :aria-valuenow="pct(item)" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${pct(item)}%` }" /></div>
        <div class="wp-muted">{{ formatQty(item.completedQuantity) }} / {{ formatQty(item.plannedQuantity) }} pcs, {{ item.dueDate ? formatDate(item.dueDate) : 'no due date' }}</div>
        <select
          v-if="canManage && WO_TRANSITIONS[item.status].length"
          class="status-select"
          :aria-label="`Change status of ${item.number}`"
          :value="''"
          @change="move(item, ($event.target as HTMLSelectElement).value)"
        >
          <option value="" disabled>Move to…</option>
          <option v-for="s in WO_TRANSITIONS[item.status]" :key="s" :value="s">{{ WO_STATUS[s].label }}</option>
        </select>
      </template>
    </KanbanBoard>

    <DataTable v-else :columns="columns" :rows="list.data.value?.items ?? []" :loading="list.loading.value" hide-pagination empty-icon="mdi-factory" empty-title="No work orders yet" empty-description="Create a work order from a garment model or from this page." @row-click="openWo">
      <template #cell:number="{ item }"><span class="wp-code">{{ item.number }}</span></template>
      <template #cell:salesOrderNumber="{ item }"><span class="wp-muted">{{ item.salesOrderNumber ?? '—' }}</span></template>
      <template #cell:responsibleName="{ item }"><span class="wp-muted">{{ item.responsibleName ?? '—' }}</span></template>
      <template #cell:dueDate="{ item }">{{ formatDate(item.dueDate) }}</template>
      <template #cell:progress="{ item }"><span class="wp-num">{{ formatQty(item.completedQuantity) }} / {{ formatQty(item.plannedQuantity) }} ({{ pct(item) }}%)</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="WO_STATUS[item.status as GarmentWorkOrderStatus]" /></template>
    </DataTable>
  </div>
</template>

<style scoped>
.card-title {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  font-weight: 700;
  color: var(--erp-text-primary);
  cursor: pointer;
}

.card-title:focus-visible,
.status-select:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.bar {
  height: 6px;
  margin: 8px 0 4px;
  background-color: var(--erp-disabled-bg);
  border-radius: 3px;
  overflow: hidden;
}

.bar span {
  display: block;
  height: 100%;
  background-color: var(--erp-action);
}

.status-select {
  width: 100%;
  margin-top: 8px;
  padding: 4px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-size: 12px;
  color: var(--erp-text-primary);
  background-color: var(--erp-surface);
}
</style>
