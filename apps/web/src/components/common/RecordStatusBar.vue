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
    cancelledTitle: 'DOKUMEN INI TELAH DIBATALKAN',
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
    <!-- CANCELLED STATE BANNER -->
    <div
      v-if="effectiveStatus === 'CANCELLED'"
      class="cancelled-banner d-flex align-center justify-space-between px-4 py-2 rounded-lg"
    >
      <div class="d-flex align-center">
        <v-icon color="#D9534F" size="20" class="mr-2">mdi-cancel</v-icon>
        <span class="font-weight-bold text-caption text-red-darken-3">
          {{ cancelledTitle }}
        </span>
        <span v-if="cancelReason" class="text-caption text-grey-darken-2 ml-3">
          Alasan: <em class="font-weight-medium">"{{ cancelReason }}"</em>
        </span>
      </div>
      <v-chip size="x-small" color="#D9534F" variant="flat" class="text-white font-weight-bold">
        Dibatalkan
      </v-chip>
    </div>

    <!-- ACTIVE WORKFLOW PROGRESS WIDGET -->
    <div v-else class="workflow-ribbon d-flex align-center">
      <template v-for="(step, idx) in effectiveSteps" :key="step.key">
        <div
          class="workflow-step d-flex align-center px-3 py-1 rounded-pill"
          :class="{
            'step-active': currentStepIndex === idx,
            'step-completed': currentStepIndex > idx,
            'step-upcoming': currentStepIndex < idx,
          }"
        >
          <v-icon
            size="16"
            class="mr-1"
            :color="currentStepIndex >= idx ? '#344C40' : '#8A9992'"
          >
            {{ currentStepIndex > idx ? 'mdi-check-circle' : (step.icon || 'mdi-circle-outline') }}
          </v-icon>
          <span class="step-label text-caption font-weight-medium">
            {{ step.label }}
          </span>
        </div>

        <!-- Arrow divider between steps -->
        <v-icon
          v-if="idx < steps.length - 1"
          size="16"
          color="#CCD7D0"
          class="mx-1 step-arrow"
        >
          mdi-chevron-right
        </v-icon>
      </template>
    </div>
  </div>
</template>

<style scoped>
.status-container {
  width: 100%;
}

.cancelled-banner {
  background-color: #FDEDED;
  border: 1px solid #F5C6CB;
}

.workflow-ribbon {
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border, #E4EAE3);
  border-radius: 9999px;
  padding: 4px 8px;
  width: fit-content;
}

.workflow-step {
  transition: all 0.2s ease-in-out;
}

.step-active {
  background-color: #EAF3EB;
  border: 1px solid #79A88B;
  color: #344C40;
  font-weight: 700;
}

.step-completed {
  color: #344C40;
}

.step-upcoming {
  color: #8A9992;
  opacity: 0.8;
}

.step-label {
  line-height: 1.2;
}

.step-arrow {
  opacity: 0.6;
}
</style>
