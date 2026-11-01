<script setup lang="ts">
import { computed } from 'vue';
import type { OperationScheduleBucket, OperationTypeCardDto, StockOperationType } from '@nusa-erp/core-manifest';
import OperationScheduleGraph from './OperationScheduleGraph.vue';

const props = defineProps<{
  card: OperationTypeCardDto;
}>();

const emit = defineEmits<{
  (
    e: 'open',
    filter: {
      type: StockOperationType;
      warehouseId?: string | null;
      status?: string;
      late?: boolean;
      backorders?: boolean;
      scheduleBucket?: OperationScheduleBucket;
    },
  ): void;
  (e: 'create', type: StockOperationType, warehouseId?: string | null): void;
  (e: 'configure', operationTypeId?: string | null, type?: StockOperationType, warehouseId?: string | null): void;
}>();

const mainActionText = computed(() => {
  const count = props.card.readyCount > 0 ? props.card.readyCount : props.card.toProcessCount;
  if (count > 0) {
    return `${count} ${props.card.actionLabel}`;
  }
  return 'Open';
});

function handleMainAction() {
  if (props.card.readyCount > 0) {
    emit('open', {
      type: props.card.type,
      warehouseId: props.card.warehouseId,
      status: 'READY',
    });
  } else {
    emit('open', {
      type: props.card.type,
      warehouseId: props.card.warehouseId,
    });
  }
}

function handleOpenAll() {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
  });
}

function handleOpenReady() {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
    status: 'READY',
  });
}

function handleOpenWaiting() {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
    status: 'DRAFT',
  });
}

function handleOpenLate() {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
    late: true,
  });
}

function handleOpenBackorders() {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
    backorders: true,
  });
}

function handleOpenBucket(scheduleBucket: OperationScheduleBucket) {
  emit('open', {
    type: props.card.type,
    warehouseId: props.card.warehouseId,
    scheduleBucket,
  });
}

function handleCreate() {
  emit('create', props.card.type, props.card.warehouseId);
}

function handleConfigure() {
  emit('configure', props.card.operationTypeId, props.card.type, props.card.warehouseId);
}
</script>

<template>
  <div class="operation-type-card">
    <!-- Header -->
    <div class="card-header">
      <div class="card-title-group" @click="handleOpenAll">
        <h3 class="card-title">{{ card.title }}</h3>
        <div class="card-subtitle">
          <span class="wh-name">{{ card.warehouseName }}</span>
          <span class="wh-code">({{ card.code }})</span>
        </div>
      </div>

      <v-menu location="bottom end">
        <template #activator="{ props: menuProps }">
          <v-btn
            v-bind="menuProps"
            icon="mdi-dots-vertical"
            variant="text"
            size="small"
            density="comfortable"
            class="action-menu-btn"
            title="Options"
          />
        </template>
        <v-list density="compact" class="card-menu-list">
          <v-list-item prepend-icon="mdi-plus" title="New Operation" @click="handleCreate" />
          <v-divider class="my-1" />
          <v-list-item prepend-icon="mdi-format-list-bulleted" title="All" @click="handleOpenAll" />
          <v-list-item prepend-icon="mdi-check-circle-outline" title="Ready" @click="handleOpenReady" />
          <v-list-item prepend-icon="mdi-clock-outline" title="Waiting" @click="handleOpenWaiting" />
          <v-list-item
            v-if="card.lateCount > 0"
            prepend-icon="mdi-alert-circle-outline"
            title="Late"
            class="text-error"
            @click="handleOpenLate"
          />
          <v-list-item
            v-if="card.backordersCount > 0"
            prepend-icon="mdi-backup-restore"
            title="Back Orders"
            class="text-warning"
            @click="handleOpenBackorders"
          />
          <v-divider class="my-1" />
          <v-list-item prepend-icon="mdi-cog-outline" title="Configuration" @click="handleConfigure" />
        </v-list>
      </v-menu>
    </div>

    <!-- Body -->
    <div class="card-body">
      <!-- Main Action Button -->
      <div class="action-section">
        <v-btn
          :color="card.readyCount > 0 || card.toProcessCount > 0 ? 'primary' : undefined"
          :variant="card.readyCount > 0 || card.toProcessCount > 0 ? 'flat' : 'outlined'"
          size="default"
          class="main-action-btn text-capitalize"
          @click="handleMainAction"
        >
          {{ mainActionText }}
        </v-btn>
      </div>

      <!-- Metric Indicators -->
      <div class="metrics-section">
        <div
          v-if="card.waitingCount > 0"
          class="metric-link metric-waiting"
          title="Waiting operations"
          @click="handleOpenWaiting"
        >
          <span class="metric-label">Waiting</span>
          <span class="metric-count">{{ card.waitingCount }}</span>
        </div>

        <div
          v-if="card.lateCount > 0"
          class="metric-link metric-late"
          title="Operations scheduled before today"
          @click="handleOpenLate"
        >
          <span class="metric-label">
            <v-icon icon="mdi-alert-circle" size="14" class="mr-1 text-error" />
            Late
          </span>
          <span class="metric-count text-error font-weight-bold">{{ card.lateCount }}</span>
        </div>

        <div
          v-if="card.backordersCount > 0"
          class="metric-link metric-backorder"
          title="Back order operations"
          @click="handleOpenBackorders"
        >
          <span class="metric-label">
            <v-icon icon="mdi-backup-restore" size="14" class="mr-1 text-warning" />
            Back Orders
          </span>
          <span class="metric-count text-warning font-weight-bold">{{ card.backordersCount }}</span>
        </div>

        <div
          v-if="card.waitingCount === 0 && card.lateCount === 0 && card.backordersCount === 0"
          class="metric-link metric-idle"
        >
          <span class="metric-label text-disabled">Up to date</span>
          <v-icon icon="mdi-check" size="14" class="text-disabled" />
        </div>
      </div>
    </div>

    <!-- Schedule Bar Graph (Odoo 19 kanban_dashboard_graph parity) -->
    <OperationScheduleGraph
      v-if="card.graph?.length"
      :points="card.graph"
      @select="handleOpenBucket"
    />
  </div>
</template>

<style scoped>
.operation-type-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-color: var(--erp-surface, #ffffff);
  border: 1px solid var(--erp-border, #e2e8f0);
  border-radius: var(--erp-radius-lg, 12px);
  padding: 16px 20px;
  min-height: 148px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.operation-type-card:hover {
  border-color: rgba(var(--v-theme-primary), 0.4);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.04);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
}

.card-title-group {
  cursor: pointer;
  user-select: none;
}

.card-title {
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1.3;
  color: var(--erp-text-main, #1e293b);
  margin: 0;
  transition: color 0.15s ease;
}

.card-title-group:hover .card-title {
  color: rgb(var(--v-theme-primary));
}

.card-subtitle {
  font-size: 0.8125rem;
  color: var(--erp-text-muted, #64748b);
  margin-top: 2px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.wh-code {
  font-family: monospace;
  font-size: 0.75rem;
  opacity: 0.8;
}

.action-menu-btn {
  color: var(--erp-text-muted, #64748b);
  margin-top: -4px;
  margin-right: -8px;
}

.card-body {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
}

.action-section {
  flex-shrink: 0;
}

.main-action-btn {
  font-weight: 600;
  letter-spacing: 0.2px;
  padding: 0 18px;
  min-width: 120px;
}

.metrics-section {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  min-width: 100px;
}

.metric-link {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  font-size: 0.8125rem;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  transition: background-color 0.15s ease;
}

.metric-link:hover {
  background-color: rgba(var(--v-theme-primary), 0.06);
}

.metric-idle {
  cursor: default;
}
.metric-idle:hover {
  background-color: transparent;
}

.metric-label {
  color: var(--erp-text-muted, #64748b);
  display: inline-flex;
  align-items: center;
}

.metric-count {
  font-weight: 600;
  color: var(--erp-text-main, #1e293b);
  min-width: 18px;
  text-align: right;
}

.card-menu-list {
  min-width: 160px;
}
</style>

