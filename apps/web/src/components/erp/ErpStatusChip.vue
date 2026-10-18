<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    status: string;
    size?: 'small' | 'default';
  }>(),
  {
    size: 'small',
  },
);

const statusStyle = computed(() => {
  const s = props.status.toLowerCase();
  switch (s) {
    case 'confirmed':
    case 'terkonfirmasi':
    case 'selesai':
      return {
        bg: 'var(--erp-status-success-bg)',
        color: 'var(--erp-status-success)',
        label: 'Confirmed',
      };
    case 'pending':
    case 'menunggu':
      return {
        bg: 'var(--erp-status-warning-bg)',
        color: 'var(--erp-status-warning)',
        label: 'Pending',
      };
    case 'draft':
    case 'draf':
      return {
        bg: 'var(--erp-disabled-bg)',
        color: 'var(--erp-text-secondary)',
        label: 'Draft',
      };
    case 'delivered':
    case 'terkirim':
      return {
        bg: 'var(--erp-status-info-bg)',
        color: 'var(--erp-status-info)',
        label: 'Delivered',
      };
    case 'cancelled':
    case 'dibatalkan':
      return {
        bg: 'var(--erp-status-error-bg)',
        color: 'var(--erp-status-error)',
        label: 'Cancelled',
      };
    default:
      return {
        bg: 'var(--erp-hover)',
        color: 'var(--erp-text-secondary)',
        label: props.status,
      };
  }
});
</script>

<template>
  <span
    class="erp-status-chip d-inline-flex align-center font-weight-medium"
    :style="{
      backgroundColor: statusStyle.bg,
      color: statusStyle.color,
    }"
  >
    {{ statusStyle.label }}
  </span>
</template>

<style scoped>
.erp-status-chip {
  padding: 3px 10px;
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  line-height: 1.2;
  user-select: none;
}
</style>
