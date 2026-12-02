<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  documentNumber: string;
  isLoading?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm', reason: string): void;
}>();

const reason = ref('');
const error = ref('');

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      reason.value = '';
      error.value = '';
    }
  },
);

function close() {
  reason.value = '';
  error.value = '';
  emit('update:modelValue', false);
}

function submit() {
  const trimmed = reason.value.trim();
  if (trimmed.length < 3) {
    error.value = 'Enter a cancellation reason of at least 3 characters (required for the audit trail)';
    return;
  }
  error.value = '';
  emit('confirm', trimmed);
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="500"
    persistent
    @update:model-value="close"
  >
    <v-card class="pa-4 rounded-lg">
      <div class="d-flex align-center gap-2 mb-3">
        <v-avatar color="red-lighten-5" size="36" rounded="lg">
          <v-icon color="error" size="20">mdi-alert-octagon-outline</v-icon>
        </v-avatar>
        <div>
          <h3 class="text-subtitle-1 font-weight-bold text-error">
            Cancel purchase document
          </h3>
          <p class="text-caption text-medium-emphasis">
            Document number: {{ documentNumber }}
          </p>
        </div>
      </div>

      <p class="text-body-2 mb-4 text-high-emphasis">
        Cancelling stops open receipts for this order. You can reset a cancelled document back to draft later if needed.
      </p>

      <v-textarea
        v-model="reason"
        label="Cancellation reason *"
        placeholder="For example: the vendor quotation exceeds the budget, or the goods are no longer needed"
        rows="3"
        variant="outlined"
        density="comfortable"
        :error-messages="error"
        counter="255"
        auto-grow
      />

      <div class="d-flex justify-end gap-2 mt-4">
        <v-btn
          variant="text"
          class="text-none"
          :disabled="isLoading"
          @click="close"
        >
          Back
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          class="text-none font-weight-medium"
          :loading="isLoading"
          @click="submit"
        >
          Cancel document
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.gap-2 {
  gap: 8px;
}
</style>
