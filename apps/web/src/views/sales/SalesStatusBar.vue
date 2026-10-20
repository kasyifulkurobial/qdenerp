<script setup lang="ts">
import { computed } from 'vue';
import type { SalesOrderStatus } from '@nusa-erp/core-manifest';

const props = defineProps<{
  status: SalesOrderStatus;
  cancelReason?: string | null;
  cancelledAt?: string | null;
}>();

const steps = [
  { key: 'DRAFT', label: 'Draft Penawaran', icon: 'mdi-file-edit-outline' },
  { key: 'SENT', label: 'Penawaran Terkirim', icon: 'mdi-send-check-outline' },
  { key: 'CONFIRMED', label: 'Pesanan Dikonfirmasi', icon: 'mdi-check-decagram-outline' },
];

const currentStepIndex = computed(() => {
  if (props.status === 'DRAFT') return 0;
  if (props.status === 'SENT') return 1;
  if (props.status === 'CONFIRMED') return 2;
  return -1;
});
</script>

<template>
  <div class="sales-status-container">
    <!-- CANCELLED STATE BANNER -->
    <div v-if="status === 'CANCELLED'" class="cancelled-banner d-flex align-center justify-space-between px-4 py-2 rounded-lg">
      <div class="d-flex align-center">
        <v-icon color="#D9534F" size="20" class="mr-2">mdi-cancel</v-icon>
        <span class="font-weight-bold text-caption text-red-darken-3">
          DOKUMEN PENJUALAN INI TELAH DIBATALKAN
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
      <template v-for="(step, idx) in steps" :key="step.key">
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
            {{ currentStepIndex > idx ? 'mdi-check-circle' : step.icon }}
          </v-icon>
          <span class="text-caption font-weight-bold step-label">
            {{ step.label }}
          </span>
        </div>

        <!-- CHEVRON SEPARATOR -->
        <v-icon
          v-if="idx < steps.length - 1"
          size="16"
          color="#B4C7BC"
          class="mx-1"
        >
          mdi-chevron-right
        </v-icon>
      </template>
    </div>
  </div>
</template>

<style scoped>
.sales-status-container {
  display: flex;
  align-items: center;
}

.cancelled-banner {
  background-color: #FDF2F2;
  border: 1px solid #F8B4B4;
  width: 100%;
}

.workflow-ribbon {
  background-color: #FAFAF6;
  border: 1px solid #E5E9E4;
  border-radius: 20px;
  padding: 3px 6px;
}

.workflow-step {
  transition: all 0.2s ease-in-out;
}

.step-active {
  background-color: #EAF3EB;
  border: 1px solid #79A88B;
  box-shadow: 0 1px 3px rgba(121, 168, 139, 0.2);
}

.step-active .step-label {
  color: #344C40;
}

.step-completed {
  background-color: rgba(121, 168, 139, 0.12);
}

.step-completed .step-label {
  color: #344C40;
}

.step-upcoming {
  opacity: 0.6;
}

.step-upcoming .step-label {
  color: #8A9992;
}
</style>
