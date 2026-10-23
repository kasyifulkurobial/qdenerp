<script setup lang="ts">
import { computed } from 'vue';

/**
 * Document/record status chip shared by the Phase 5–9 modules (Phase 10+ pages pass their own tone to ToneChip,
 * which renders identically). Always shows a text label, so status never depends on colour alone.
 */
const props = withDefaults(defineProps<{ status: string; label?: string; size?: 'small' | 'default' }>(), { label: undefined, size: 'small' });

type Kind = 'success' | 'warning' | 'error' | 'info' | 'neutral';
const MAP: Record<string, [string, Kind]> = {
  DRAFT: ['Draf', 'neutral'],
  SENT: ['Terkirim', 'info'],
  CONFIRMED: ['Dikonfirmasi', 'success'],
  CANCELLED: ['Dibatalkan', 'error'],
  POSTED: ['Diposting', 'info'],
  PAID: ['Lunas', 'success'],
  PARTIAL: ['Sebagian', 'warning'],
  DONE: ['Selesai', 'success'],
  COMPLETED: ['Selesai', 'success'],
  READY: ['Siap', 'info'],
  WAITING: ['Menunggu', 'warning'],
  PENDING: ['Menunggu', 'warning'],
  IN_PROGRESS: ['Diproses', 'warning'],
  ACTIVE: ['Aktif', 'success'],
  INACTIVE: ['Nonaktif', 'neutral'],
  ARCHIVED: ['Diarsipkan', 'neutral'],
  WON: ['Menang', 'success'],
  LOST: ['Kalah', 'error'],
  OPEN: ['Terbuka', 'info'],
  CLOSED: ['Ditutup', 'neutral'],
  // CRM priorities
  LOW: ['Rendah', 'neutral'],
  MEDIUM: ['Sedang', 'info'],
  HIGH: ['Tinggi', 'warning'],
  URGENT: ['Mendesak', 'error'],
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
