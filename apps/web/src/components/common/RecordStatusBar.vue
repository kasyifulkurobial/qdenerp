<script setup lang="ts">
import { computed } from 'vue';

export interface WorkflowStep {
  key: string;
  label: string;
  icon?: string;
}

export type DocumentStage = WorkflowStep;

const props = withDefaults(
  defineProps<{
    status?: string;
    currentStatus?: string;
    steps?: WorkflowStep[];
    stages?: WorkflowStep[];
    cancelReason?: string | null;
    cancelledAt?: string | null;
    cancelledTitle?: string;
  }>(),
  {
    status: '',
    currentStatus: '',
    steps: undefined,
    stages: undefined,
    cancelledTitle: 'Dokumen ini dibatalkan',
  },
);

const effectiveStatus = computed(() => props.status || props.currentStatus || 'DRAFT');

const effectiveSteps = computed(() => {
  return props.steps || props.stages || [
    { key: 'DRAFT', label: 'Draft', icon: 'mdi-file-edit-outline' },
    { key: 'SENT', label: 'Terkirim', icon: 'mdi-send-check-outline' },
    { key: 'CONFIRMED', label: 'Dikonfirmasi', icon: 'mdi-check-decagram-outline' },
  ];
});

const currentStepIndex = computed(() => {
  return effectiveSteps.value.findIndex((s) => s.key === effectiveStatus.value);
});
</script>

<template>
  <div class="status-container">
    <div v-if="effectiveStatus === 'CANCELLED'" class="cancelled" role="status">
      <v-icon icon="mdi-cancel" size="18" />
      <span class="cancelled-title">{{ cancelledTitle }}</span>
      <span v-if="cancelReason" class="cancelled-reason">Alasan: {{ cancelReason }}</span>
    </div>

    <!-- Workflow steps: done (check), current (filled), upcoming; the state is spelled out for screen readers -->
    <ol v-else class="steps" aria-label="Status dokumen">
      <li
        v-for="(step, idx) in effectiveSteps"
        :key="step.key"
        class="step"
        :class="{ current: currentStepIndex === idx, done: currentStepIndex > idx }"
        :aria-current="currentStepIndex === idx ? 'step' : undefined"
      >
        <v-icon :icon="currentStepIndex > idx ? 'mdi-check' : step.icon || 'mdi-circle-small'" size="15" />
        <span>{{ step.label }}</span>
        <span class="sr-only">{{ currentStepIndex > idx ? '(selesai)' : currentStepIndex === idx ? '(saat ini)' : '' }}</span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.status-container {
  width: 100%;
}

.steps {
  display: inline-flex;
  flex-wrap: wrap;
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  overflow: hidden;
  background-color: var(--erp-surface);
}

.step {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-muted);
  border-right: 1px solid var(--erp-divider);
  white-space: nowrap;
}

.step:last-child {
  border-right: none;
}

.step.done {
  color: var(--erp-text-secondary);
}

.step.current {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.cancelled {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 6px 12px;
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-status-error-bg);
  color: var(--erp-status-error);
  font-size: 13px;
}

.cancelled-title {
  font-weight: 600;
}

.cancelled-reason {
  color: var(--erp-text-secondary);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
