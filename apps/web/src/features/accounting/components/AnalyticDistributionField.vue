<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AnalyticAccountDto } from '@nusa-erp/core-manifest';

type Distribution = Record<string, number>;

const props = defineProps<{
  modelValue: Distribution | null | undefined;
  accounts: AnalyticAccountDto[];
  disabled?: boolean;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', value: Distribution | null): void }>();

const open = ref(false);
/** Rows are kept in a local list so an account can be picked before a percentage is typed */
const rows = ref<Array<{ accountId: string | null; percent: number | null }>>([]);

const byId = computed(() => new Map(props.accounts.map((a) => [a.id, a])));
const items = computed(() => props.accounts.map((a) => ({ value: a.id, title: `${a.planName} · ${a.name}` })));

function loadRows() {
  const entries = Object.entries(props.modelValue ?? {});
  rows.value = entries.length ? entries.map(([accountId, percent]) => ({ accountId, percent })) : [{ accountId: null, percent: 100 }];
}

const summary = computed(() => {
  const entries = Object.entries(props.modelValue ?? {});
  if (entries.length === 0) return '';
  const [firstId, firstPct] = entries[0]!;
  const name = byId.value.get(firstId)?.name ?? 'Account';
  return entries.length === 1 ? `${name} ${firstPct}%` : `${name} ${firstPct}% +${entries.length - 1}`;
});

const planTotals = computed(() => {
  const totals = new Map<string, number>();
  for (const r of rows.value) {
    const plan = r.accountId ? byId.value.get(r.accountId)?.planName : null;
    if (plan) totals.set(plan, (totals.get(plan) ?? 0) + (r.percent ?? 0));
  }
  return totals;
});
const overPlan = computed(() => [...planTotals.value.entries()].find(([, t]) => t > 100.0001)?.[0] ?? null);
const duplicate = computed(() => {
  const ids = rows.value.map((r) => r.accountId).filter(Boolean);
  return new Set(ids).size !== ids.length;
});
const invalid = computed(
  () => Boolean(overPlan.value) || duplicate.value || rows.value.some((r) => r.accountId && !((r.percent ?? 0) > 0 && (r.percent ?? 0) <= 100)),
);

function apply() {
  if (invalid.value) return;
  const out: Distribution = {};
  for (const r of rows.value) if (r.accountId && r.percent) out[r.accountId] = Math.round(r.percent * 100) / 100;
  emit('update:modelValue', Object.keys(out).length ? out : null);
  open.value = false;
}

function clear() {
  emit('update:modelValue', null);
  open.value = false;
}
</script>

<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom end" max-width="420" @update:model-value="(v: boolean) => v && loadRows()">
    <template #activator="{ props: menu }">
      <v-btn v-bind="menu" variant="outlined" size="small" class="text-none analytic-btn" :disabled="disabled" aria-label="Analytic distribution">
        <span v-if="summary" class="analytic-summary">{{ summary }}</span>
        <span v-else class="analytic-empty">Add</span>
      </v-btn>
    </template>
    <v-card class="pa-3" min-width="340">
      <div class="analytic-title">Analytic distribution</div>
      <div v-for="(r, i) in rows" :key="i" class="analytic-row">
        <v-select
          v-model="r.accountId"
          :items="items"
          placeholder="Analytic account"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          :aria-label="`Analytic account ${i + 1}`"
        />
        <v-text-field
          v-model.number="r.percent"
          type="number"
          min="0"
          max="100"
          step="any"
          suffix="%"
          density="compact"
          variant="outlined"
          hide-details
          class="analytic-pct"
          :aria-label="`Percent ${i + 1}`"
        />
        <v-btn icon="mdi-close" variant="text" size="x-small" aria-label="Remove row" @click="rows.splice(i, 1)" />
      </div>
      <div v-if="overPlan" class="analytic-error" role="alert">The percentages of plan "{{ overPlan }}" add up to more than 100%.</div>
      <div v-else-if="duplicate" class="analytic-error" role="alert">An account is listed twice.</div>
      <div class="analytic-actions">
        <v-btn variant="text" size="small" class="text-none" prepend-icon="mdi-plus" @click="rows.push({ accountId: null, percent: 100 })">Add account</v-btn>
        <v-spacer />
        <v-btn variant="text" size="small" class="text-none" @click="clear">Clear</v-btn>
        <v-btn color="primary" variant="flat" size="small" class="text-none" :disabled="invalid" @click="apply">Apply</v-btn>
      </div>
    </v-card>
  </v-menu>
</template>

<style scoped>
.analytic-btn {
  max-width: 150px;
  justify-content: flex-start;
}

.analytic-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.analytic-empty {
  color: var(--erp-text-secondary);
}

.analytic-title {
  font-weight: 600;
  margin-bottom: 8px;
}

.analytic-row {
  display: grid;
  grid-template-columns: 1fr 96px auto;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
}

.analytic-error {
  color: var(--erp-status-error);
  font-size: 12px;
  margin: 4px 0;
}

.analytic-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
}
</style>
