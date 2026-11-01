<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  documentNumber?: string;
  loading?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm', reason: string): void;
}>();

const reason = ref('');
const errorMessage = ref('');

watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      reason.value = '';
      errorMessage.value = '';
    }
  },
);

function handleClose() {
  emit('update:modelValue', false);
}

function handleConfirm() {
  const trimmed = reason.value.trim();
  if (!trimmed) {
    errorMessage.value = 'A cancellation reason is required for the audit log.';
    return;
  }
  if (trimmed.length < 5) {
    errorMessage.value = 'The cancellation reason must be at least 5 characters.';
    return;
  }
  emit('confirm', trimmed);
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="500"
    persistent
    @update:model-value="handleClose"
  >
    <v-card class="cancel-dialog-card rounded-lg pa-4">
      <div class="d-flex align-center mb-3">
        <div class="icon-warning-wrapper mr-3">
          <v-icon color="error" size="24">mdi-alert-circle-outline</v-icon>
        </div>
        <div>
          <h3 class="text-h6 font-weight-bold text-slate-800 mb-0">
            Cancel sales document
          </h3>
          <p class="text-caption text-medium-emphasis mb-0">
            Number: <span class="font-weight-medium">{{ documentNumber || '—' }}</span>
          </p>
        </div>
      </div>

      <v-card-text class="pa-0 py-2">
        <p class="text-body-2 text-slate-600 mb-3">
          Cancel this document? A cancelled document cannot be confirmed or edited again.
        </p>

        <v-textarea
          v-model="reason"
          label="Cancellation reason *"
          placeholder="For example: the customer declined the quotation because it exceeds their budget"
          variant="outlined"
          density="comfortable"
          rows="3"
          :error-messages="errorMessage"
          counter
          maxlength="255"
          color="primary"
          hide-details="auto"
          class="mb-2"
        />
      </v-card-text>

      <v-card-actions class="pa-0 pt-3 justify-end">
        <v-btn
          variant="text"
          color="grey-darken-1"
          class="text-none font-weight-medium px-4"
          :disabled="loading"
          @click="handleClose"
        >
          Back
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          class="text-none font-weight-bold px-4 text-white"
          :loading="loading"
          @click="handleConfirm"
        >
          Cancel document
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.cancel-dialog-card {
  background-color: var(--erp-surface);
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
}

.icon-warning-wrapper {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background-color: var(--erp-status-error-bg);
  display: flex;
  align-items: center;
  justify-content: center;
}

.text-slate-800 {
  color: var(--erp-text-primary);
}

.text-slate-600 {
  color: var(--erp-text-secondary);
}
</style>
