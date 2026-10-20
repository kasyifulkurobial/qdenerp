<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    color?: string;
    icon?: string;
    loading?: boolean;
  }>(),
  {
    confirmText: 'Konfirmasi',
    cancelText: 'Batal',
    color: '#79A88B',
    icon: 'mdi-alert-circle-outline',
    loading: false,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm'): void;
  (e: 'cancel'): void;
}>();

function onConfirm() {
  emit('confirm');
}

function onCancel() {
  emit('update:modelValue', false);
  emit('cancel');
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="440"
    persistent
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <v-card class="erp-confirm-card" rounded="lg" elevation="6">
      <v-card-title class="dialog-header">
        <div class="icon-wrap" :style="{ backgroundColor: `${color}1A`, color: color }">
          <v-icon :icon="icon" size="22" />
        </div>
        <span class="dialog-title">{{ title }}</span>
      </v-card-title>

      <v-card-text class="dialog-body">
        <p class="dialog-message">{{ message }}</p>
        <slot />
      </v-card-text>

      <v-card-actions class="dialog-actions">
        <v-spacer />
        <v-btn
          variant="text"
          class="text-none text-secondary-btn"
          :disabled="loading"
          @click="onCancel"
        >
          {{ cancelText }}
        </v-btn>
        <v-btn
          :color="color"
          theme="dark"
          class="text-none confirm-btn"
          rounded="md"
          elevation="0"
          :loading="loading"
          @click="onConfirm"
        >
          {{ confirmText }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.erp-confirm-card {
  background-color: var(--erp-surface, #FFFFFF);
  border: 1px solid var(--erp-border, #E4EAE3);
  padding: 8px;
}

.dialog-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px 8px;
}

.icon-wrap {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--erp-text-primary, #344C40);
}

.dialog-body {
  padding: 8px 16px 16px;
}

.dialog-message {
  font-size: 13px;
  line-height: 1.5;
  color: var(--erp-text-secondary, #63776B);
  margin: 0;
}

.dialog-actions {
  padding: 8px 16px 12px;
  border-top: 1px solid var(--erp-divider, #EEF1EC);
}

.text-secondary-btn {
  color: var(--erp-text-secondary, #63776B);
  font-weight: 500;
}

.confirm-btn {
  font-weight: 600;
  padding: 0 16px;
}
</style>
