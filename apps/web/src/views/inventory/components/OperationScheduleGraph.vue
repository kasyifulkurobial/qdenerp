<script setup lang="ts">
import { computed } from 'vue';
import type { OperationGraphPointDto, OperationScheduleBucket } from '@nusa-erp/core-manifest';

const props = defineProps<{
  points: OperationGraphPointDto[];
}>();

const emit = defineEmits<{
  (e: 'select', bucket: OperationScheduleBucket): void;
}>();

const SHORT_LABELS: Record<OperationScheduleBucket, string> = {
  before: 'Before',
  yesterday: 'Yest.',
  today: 'Today',
  day_1: 'Tmrw',
  day_2: '+2d',
  after: 'After',
};

/** Decorative heights when the card has 0 open operations (Odoo `sample` mode). */
const SAMPLE_HEIGHTS = [18, 28, 42, 34, 22, 14];

const maxCount = computed(() => Math.max(0, ...props.points.map((p) => p.count)));
const isEmpty = computed(() => maxCount.value === 0);

function barHeightPct(point: OperationGraphPointDto, index: number): number {
  if (isEmpty.value) return SAMPLE_HEIGHTS[index] ?? 20;
  if (point.count === 0) return 6;
  return Math.max(16, Math.round((point.count / maxCount.value) * 100));
}

function handleClick(point: OperationGraphPointDto) {
  if (isEmpty.value) return;
  emit('select', point.bucket);
}
</script>

<template>
  <div class="schedule-graph" :class="{ 'is-sample': isEmpty }" role="group" aria-label="Operations by scheduled date">
    <div class="graph-bars">
      <button
        v-for="(point, idx) in points"
        :key="point.bucket"
        type="button"
        class="graph-col"
        :class="[`kind-${point.kind}`, { 'has-value': point.count > 0 }]"
        :disabled="isEmpty"
        :title="`${point.label}: ${point.count} operation${point.count === 1 ? '' : 's'}`"
        @click="handleClick(point)"
      >
        <span class="bar-count">{{ isEmpty ? '' : point.count || '' }}</span>
        <span class="bar-track">
          <span class="bar-fill" :style="{ height: `${barHeightPct(point, idx)}%` }" />
        </span>
        <span class="bar-label">{{ SHORT_LABELS[point.bucket] }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.schedule-graph {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--erp-border, #e2e8f0);
}

.graph-bars {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
  align-items: end;
}

.graph-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: none;
  border: none;
  padding: 2px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.graph-col:not(:disabled):hover {
  background-color: rgba(var(--v-theme-primary), 0.06);
}

.graph-col:disabled {
  cursor: default;
}

.bar-count {
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1;
  min-height: 11px;
  color: var(--erp-text-main, #1e293b);
  font-variant-numeric: tabular-nums;
}

.kind-past.has-value .bar-count {
  color: rgb(var(--v-theme-error));
}

.bar-track {
  width: 100%;
  height: 38px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.bar-fill {
  width: 100%;
  max-width: 28px;
  border-radius: 3px 3px 2px 2px;
  background-color: var(--erp-border, #cbd5e1);
  transition: height 0.2s ease, background-color 0.15s ease;
}

.kind-past.has-value .bar-fill {
  background-color: rgba(var(--v-theme-error), 0.82);
}

.kind-present.has-value .bar-fill {
  background-color: rgb(var(--v-theme-primary));
}

.kind-future.has-value .bar-fill {
  background-color: rgba(var(--v-theme-primary), 0.52);
}

.is-sample .bar-fill {
  background-color: var(--erp-border, #e2e8f0);
  opacity: 0.55;
}

.bar-label {
  font-size: 0.6875rem;
  line-height: 1.1;
  color: var(--erp-text-muted, #64748b);
  white-space: nowrap;
}

.kind-present .bar-label {
  font-weight: 600;
  color: var(--erp-text-main, #1e293b);
}
</style>

