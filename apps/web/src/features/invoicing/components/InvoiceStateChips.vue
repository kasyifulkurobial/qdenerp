<script setup lang="ts">
import { computed } from 'vue';
import type { InvoicePaymentState, InvoiceStatus } from '@nusa-erp/core-manifest';
import { PAYMENT_STATE_META, STATUS_META } from '../invoicing.meta';

const props = defineProps<{ status: InvoiceStatus; paymentState: InvoicePaymentState; overdue?: boolean }>();
const status = computed(() => STATUS_META[props.status]);
const payment = computed(() => PAYMENT_STATE_META[props.paymentState]);
</script>

<template>
  <span class="chips">
    <span v-if="status && props.status !== 'POSTED'" class="chip" :style="{ color: status.color, backgroundColor: status.bg }">{{ status.label }}</span>
    <template v-else>
      <span class="chip" :style="{ color: payment.color, backgroundColor: payment.bg }">{{ payment.label }}</span>
      <span v-if="overdue" class="chip overdue">Jatuh tempo</span>
    </template>
  </span>
</template>

<style scoped>
.chips {
  display: inline-flex;
  gap: 4px;
  flex-wrap: wrap;
}

.chip {
  padding: 3px 10px;
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}

.overdue {
  color: var(--erp-status-error);
  background-color: var(--erp-status-error-bg);
}
</style>
