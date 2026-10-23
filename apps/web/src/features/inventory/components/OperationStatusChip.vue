<script setup lang="ts">
import { computed } from 'vue';
import type { StockOperationStatus } from '@nusa-erp/core-manifest';
import { STATUS_META } from '../inventory.meta';

const props = defineProps<{ status: StockOperationStatus }>();
const meta = computed(() => STATUS_META[props.status]);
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
