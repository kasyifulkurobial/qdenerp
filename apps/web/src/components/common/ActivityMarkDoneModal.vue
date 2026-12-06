<script setup lang="ts">
import { ref, watch } from 'vue';
import { collaborationApi } from '@/features/collaboration/api';
import type { RecordActivityDto, ActivityTypeDto } from '@nusa-erp/core-manifest';

const props = defineProps<{
  modelValue: boolean;
  activity: RecordActivityDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'done'): void;
  (e: 'doneAndNext', nextType: ActivityTypeDto): void;
}>();

const saving = ref(false);
const feedback = ref('');
const errorMessage = ref('');

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      feedback.value = '';
      errorMessage.value = '';
    }
  },
);

function close() {
  emit('update:modelValue', false);
}

async function handleDone(scheduleNext = false) {
  if (!props.activity) return;

  saving.value = true;
  errorMessage.value = '';
  try {
    const res = await collaborationApi.markActivityDone(props.activity.id, {
      feedback: feedback.value.trim() || undefined,
    });

    close();
    if (scheduleNext && res.nextActivityType) {
      emit('doneAndNext', res.nextActivityType);
    } else {
      emit('done');
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Failed to mark activity as done';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="500" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="mark-done-modal-card">
      <v-card-item class="modal-header">
        <template #prepend>
          <div class="header-icon-box">
            <v-icon :icon="activity?.activityTypeIcon || 'mdi-check-circle-outline'" size="22" color="#0F4F9C" />
          </div>
        </template>
        <v-card-title class="text-h6 font-weight-bold">Mark Activity Done</v-card-title>
        <v-card-subtitle v-if="activity">{{ activity.summary }}</v-card-subtitle>
      </v-card-item>

      <v-divider />

      <v-card-text class="pt-4 pb-2">
        <v-alert v-if="errorMessage" type="error" variant="tonal" density="compact" class="mb-4">
          {{ errorMessage }}
        </v-alert>

        <div v-if="activity?.note" class="activity-instructions-box mb-3">
          <div class="text-caption font-weight-bold text-medium-emphasis mb-1">Original Instructions:</div>
          <div class="text-body-2">{{ activity.note }}</div>
        </div>

        <label class="field-label">Feedback & Outcome Notes (Optional)</label>
        <v-textarea
          v-model="feedback"
          variant="outlined"
          density="compact"
          rows="3"
          placeholder="What was the result or outcome of this activity? (e.g. Call completed, customer agreed to proposal...)"
          auto-grow
        />
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-4 py-3">
        <v-spacer />
        <v-btn variant="outlined" class="action-btn-cancel" :disabled="saving" @click="close">
          Cancel
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="action-btn-done"
          :loading="saving"
          @click="handleDone(false)"
        >
          <v-icon icon="mdi-check" size="18" class="mr-1" />
          Done
        </v-btn>
        <v-btn
          color="secondary"
          variant="tonal"
          class="action-btn-done-next"
          :loading="saving"
          @click="handleDone(true)"
        >
          <v-icon icon="mdi-calendar-plus" size="18" class="mr-1" />
          Done & Schedule Next
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.mark-done-modal-card {
  border-radius: var(--erp-radius-lg, 12px);
  border: 1px solid var(--erp-border, #E0E0E0);
  background-color: var(--erp-surface, #FFFFFF);
}

.modal-header {
  padding: 16px 20px;
}

.header-icon-box {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background-color: #EBF3EE;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 12px;
}

.activity-instructions-box {
  padding: 10px 12px;
  background-color: var(--erp-background, #F7FAFC);
  border-radius: var(--erp-radius-md, 8px);
  border: 1px solid var(--erp-border, #E2E8F0);
}

.field-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary, #4A5568);
  margin-bottom: 4px;
}

.action-btn-cancel {
  border-color: #BFC9DA !important;
  color: var(--erp-text-primary, #1A202C) !important;
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}

.action-btn-done,
.action-btn-done-next {
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}
</style>
