<script setup lang="ts">
import { computed } from 'vue';

/**
 * Document/record status chip shared by the Phase 5–9 modules (Phase 10+ pages pass their own tone to ToneChip,
 * which renders identically). Always shows a text label, so status never depends on colour alone.
 */
const props = withDefaults(defineProps<{ status: string; label?: string; size?: 'small' | 'default' }>(), { label: undefined, size: 'small' });

type Kind = 'success' | 'warning' | 'error' | 'info' | 'neutral';
const MAP: Record<string, [string, Kind]> = {
  DRAFT: ['Draft', 'neutral'],
  SENT: ['Sent', 'info'],
  TO_APPROVE: ['To approve', 'warning'],
  CONFIRMED: ['Confirmed', 'success'],
  CANCELLED: ['Cancelled', 'error'],
  POSTED: ['Posted', 'info'],
  PAID: ['Paid', 'success'],
  PARTIAL: ['Partial', 'warning'],
  DONE: ['Done', 'success'],
  COMPLETED: ['Done', 'success'],
  READY: ['Ready', 'info'],
  WAITING: ['Waiting', 'warning'],
  PENDING: ['Waiting', 'warning'],
  IN_PROGRESS: ['In progress', 'warning'],
  ACTIVE: ['Active', 'success'],
  INACTIVE: ['Inactive', 'neutral'],
  ARCHIVED: ['Archived', 'neutral'],
  WON: ['Won', 'success'],
  LOST: ['Lost', 'error'],
  OPEN: ['Open', 'info'],
  CLOSED: ['Closed', 'neutral'],
  // CRM priorities
  LOW: ['Low', 'neutral'],
  MEDIUM: ['Medium', 'info'],
  HIGH: ['High', 'warning'],
  URGENT: ['Urgent', 'error'],
};
// Lower-case and Indonesian spellings used by older pages
const ALIASES: Record<string, string> = { TERKONFIRMASI: 'CONFIRMED', SELESAI: 'DONE', MENUNGGU: 'PENDING', DRAF: 'DRAFT', TERKIRIM: 'SENT', DIBATALKAN: 'CANCELLED', DELIVERED: 'DONE' };

const view = computed(() => {
  const key = props.status?.toUpperCase().replace(/[\s-]+/g, '_') ?? '';
  const [label, kind] = MAP[ALIASES[key] ?? key] ?? [props.status, 'neutral' as Kind];
  return {
    label: props.label ?? label,
    color: kind === 'neutral' ? 'var(--erp-text-secondary)' : `var(--erp-status-${kind})`,
    bg: kind === 'neutral' ? 'var(--erp-disabled-bg)' : `var(--erp-status-${kind}-bg)`,
  };
});
</script>

<template>
  <span class="erp-status-chip" :class="size" :style="{ color: view.color, backgroundColor: view.bg }">{{ view.label }}</span>
</template>

<style scoped>
.erp-status-chip {
  display: inline-block;
  padding: 4px 8px;
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
}

.erp-status-chip.default {
  font-size: 13px;
  padding: 5px 10px;
}
</style>
