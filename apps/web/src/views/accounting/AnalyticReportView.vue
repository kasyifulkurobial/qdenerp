<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AnalyticPlanDto, AnalyticReportDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { downloadCsv } from '@/lib/csv';
import { analyticApiService } from '@/features/accounting/api/analytic.service';

const plans = ref<AnalyticPlanDto[]>([]);
const planId = ref<string | null>(null);
const dateFrom = ref('');
const dateTo = ref('');
const loading = ref(true);
const error = ref<string | null>(null);
const data = ref<AnalyticReportDto | null>(null);

const columns: DataTableColumn[] = [
  { key: 'accountName', label: 'Analytic account' },
  { key: 'planName', label: 'Plan', width: '170px' },
  { key: 'income', label: 'Income', width: '170px' },
  { key: 'expense', label: 'Expense', width: '170px' },
  { key: 'balance', label: 'Profit / loss', width: '170px' },
];

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await analyticApiService.report({ planId: planId.value ?? undefined, dateFrom: dateFrom.value || undefined, dateTo: dateTo.value || undefined });
  } catch (e: any) {
    error.value = e?.message || 'The report could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  try {
    plans.value = await analyticApiService.listPlans(true);
  } catch {
    plans.value = [];
  }
  await load();
});

const rows = computed(() => data.value?.rows ?? []);
const scale = computed(() => Math.max(1, ...rows.value.map((r) => Math.max(r.income, r.expense))));
const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);
function exportCsv() {
  if (!data.value) return;
  downloadCsv('analytic-report', [
    ['Code', 'Analytic account', 'Plan', 'Income', 'Expense', 'Profit / loss'],
    ...rows.value.map((r) => [r.accountCode, r.accountName, r.planName, r.income, r.expense, r.balance]),
    ['', 'Total', '', data.value.totals.income, data.value.totals.expense, data.value.totals.balance],
  ]);
}
const tone = (n: number) => (n < 0 ? 'neg' : 'pos');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Analytic report" subtitle="Income and expense of posted invoices and bills per analytic account, so projects and departments can be compared. Reversals are netted." />

    <div class="filters mb-4">
      <v-select
        v-model="planId"
        :items="plans.map((p) => ({ value: p.id, title: p.name }))"
        label="Plan"
        clearable
        density="compact"
        variant="outlined"
        hide-details
        class="plan-select"
        @update:model-value="load"
      />
      <v-text-field v-model="dateFrom" type="date" label="From" density="compact" variant="outlined" hide-details @update:model-value="load" />
      <v-text-field v-model="dateTo" type="date" label="To" density="compact" variant="outlined" hide-details @update:model-value="load" />
      <v-spacer />
      <v-btn variant="tonal" class="text-none" prepend-icon="mdi-download-outline" :disabled="!rows.length" @click="exportCsv">Export CSV</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <LoadingState v-if="loading && !data" :rows="4" :columns="4" />

    <template v-else-if="data">
      <div class="kpis mb-4">
        <div class="kpi"><span class="kpi-label">Income</span><span class="kpi-value">{{ fmt(data.totals.income) }}</span></div>
        <div class="kpi"><span class="kpi-label">Expense</span><span class="kpi-value">{{ fmt(data.totals.expense) }}</span></div>
        <div class="kpi">
          <span class="kpi-label">Profit / loss</span><span class="kpi-value" :class="tone(data.totals.balance)">{{ fmt(data.totals.balance) }}</span>
        </div>
      </div>

      <section v-if="rows.length" class="chart-card mb-4" aria-label="Income and expense per analytic account">
        <div class="legend">
          <span><i class="swatch inc" />Income</span>
          <span><i class="swatch exp" />Expense</span>
        </div>
        <div v-for="r in rows.slice(0, 15)" :key="r.accountId" class="bar-row">
          <span class="bar-label" :title="r.accountName">{{ r.accountName }}</span>
          <span class="bars">
            <span class="bar inc" :style="{ width: `${(r.income / scale) * 100}%` }" />
            <span class="bar exp" :style="{ width: `${(r.expense / scale) * 100}%` }" />
          </span>
          <span class="bar-value" :class="tone(r.balance)">{{ fmt(r.balance) }}</span>
        </div>
      </section>

      <DataTable
        :rows="rows.map((r) => ({ ...r, id: r.accountId }))"
        :columns="columns"
        :loading="loading"
        :total="rows.length"
        hide-pagination
        :clickable-rows="false"
        empty-icon="mdi-chart-bar-stacked"
        empty-title="No analytic postings"
        empty-description="Tag the lines of invoices and vendor bills with analytic accounts, then post them."
      >
        <template #cell:accountName="{ item }">
          <span class="wp-strong">{{ item.accountName }}</span>
          <span v-if="item.accountCode" class="wp-muted code">{{ item.accountCode }}</span>
        </template>
        <template #cell:income="{ item }"><span class="wp-num">{{ fmt(item.income) }}</span></template>
        <template #cell:expense="{ item }"><span class="wp-num">{{ fmt(item.expense) }}</span></template>
        <template #cell:balance="{ item }"><span class="wp-num wp-strong" :class="tone(item.balance)">{{ fmt(item.balance) }}</span></template>
      </DataTable>
    </template>
  </div>
</template>

<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.filters .v-text-field {
  max-width: 180px;
}

.plan-select {
  max-width: 240px;
}

.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

.kpi,
.chart-card {
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 16px;
}

.kpi-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.kpi-value {
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.neg {
  color: var(--erp-status-error);
}

.chart-card {
  padding: 16px;
}

.legend {
  display: flex;
  gap: 16px;
  font-size: 12px;
  margin-bottom: 8px;
}

.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  margin-right: 6px;
}

.inc {
  background: #567564;
}

.exp {
  background: #8a6420;
}

.bar-row {
  display: grid;
  grid-template-columns: minmax(90px, 220px) 1fr minmax(110px, 160px);
  align-items: center;
  gap: 12px;
  padding: 5px 0;
}

.bar-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.bars {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.bar {
  display: block;
  height: 8px;
  min-width: 2px;
  border-radius: 4px;
}

.bar-value {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.code {
  display: block;
  font-size: 12px;
}
</style>
