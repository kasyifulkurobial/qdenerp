<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string;
    title?: string;
    description?: string;
    actionLabel?: string;
    actionIcon?: string;
  }>(),
  {
    icon: 'mdi-folder-open-outline',
    title: 'Tidak Ada Data',
    description: 'Belum ada data yang tersedia untuk ditampilkan.',
    actionLabel: undefined,
    actionIcon: 'mdi-plus',
  },
);

defineEmits<{
  (e: 'action'): void;
}>();
</script>

<template>
  <div class="erp-empty-state">
    <div class="empty-icon-wrap">
      <v-icon :icon="icon" size="26" color="primary" />
    </div>
    <h3 class="empty-title">{{ title }}</h3>
    <p class="empty-description">{{ description }}</p>
    <div v-if="actionLabel || $slots.action" class="empty-action-wrap">
      <slot name="action">
        <v-btn
          v-if="actionLabel"
          color="primary"
          variant="flat"
          :prepend-icon="actionIcon"
          @click="$emit('action')"
        >
          {{ actionLabel }}
        </v-btn>
      </slot>
    </div>
  </div>
</template>

<style scoped>
.erp-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
  text-align: center;
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-md, 8px);
}

.empty-icon-wrap {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background-color: var(--erp-primary-soft);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}

.empty-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 6px 0;
}

.empty-description {
  font-size: 13px;
  color: var(--erp-text-secondary);
  max-width: 380px;
  margin: 0 0 20px 0;
  line-height: 1.5;
}

.empty-action-wrap {
  display: flex;
  justify-content: center;
}
</style>
