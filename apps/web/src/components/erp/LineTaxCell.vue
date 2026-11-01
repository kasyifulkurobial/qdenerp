<script setup lang="ts">
import { computed } from 'vue';
import type { TaxCodeDto } from '@nusa-erp/core-manifest';

/** Tax cell of a document line: a code picker when editing, the stored code and PPN when read-only. */
const props = defineProps<{
  modelValue: string | null | undefined;
  codes: TaxCodeDto[];
  readonly?: boolean;
  /** Read-only: stored name; editing: unused */
  taxName?: string | null;
  /** PPN of the line (preview while editing, stored when read-only) */
  taxAmount?: string | number | null;
}>();

const emit = defineEmits<{ (e: 'update:modelValue', value: string | null): void }>();

/** Active codes, plus the line's own code if it was archived since (documents keep their code). */
const items = computed(() => props.codes.filter((c) => c.isActive || c.id === props.modelValue).map((c) => ({ value: c.id, title: c.name })));
const amount = computed(() => Number(props.taxAmount ?? 0));
const idr = (v: number) => `Rp ${v.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
</script>

<template>
  <div class="line-tax">
    <template v-if="readonly">
      <span v-if="modelValue">{{ taxName }}</span>
      <span v-else class="muted">—</span>
    </template>
    <v-select
      v-else
      :model-value="modelValue ?? null"
      :items="items"
      placeholder="No tax"
      clearable
      density="compact"
      variant="outlined"
      hide-details
      aria-label="Tax code"
      @update:model-value="(v: string | null) => emit('update:modelValue', v ?? null)"
    />
    <div v-if="modelValue && amount" class="amount">VAT {{ idr(amount) }}</div>
  </div>
</template>

<style scoped>
.line-tax {
  min-width: 180px;
}

.amount {
  margin-top: 4px;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.muted {
  color: var(--erp-text-muted);
}
</style>
