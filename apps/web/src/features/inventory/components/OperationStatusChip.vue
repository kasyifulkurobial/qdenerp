<script setup lang="ts">
import { computed } from 'vue';
import type { StockOperationStatus } from '@nusa-erp/core-manifest';
import { STATUS_META } from '../inventory.meta';

const props = defineProps<{ status: StockOperationStatus; waiting?: boolean }>();
// A draft that waits for stock reads as "Waiting" and takes the READY palette's neighbour: the warning tone
const meta = computed(() => (props.waiting && props.status === 'DRAFT' ? { ...STATUS_META.DRAFT, label: 'Waiting', color: '#8A5A00', bg: '#FBF0D9' } : STATUS_META[props.status]));
</script>

<template>
  <span class="op-status" :style="{ color: meta.color, backgroundColor: meta.bg }">
    {{ meta.label }}
  </span>
</template>

<style scoped>
.op-status {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}
</style>
