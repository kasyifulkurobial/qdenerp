<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { CashFlowReportDto, JournalConfigDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import { useRequest } from '@/composables/useRequest';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { formatDate, formatIdr, todayIso, yearStartIso } from '@/features/accounting/accounting.meta';

const nav = useAccountingNavigation();

const dateFrom = ref(yearStartIso());
const dateTo = ref(todayIso());
const journalIds = ref<string[]>([]);
const journals = ref<JournalConfigDto[]>([]);
const unfold = ref(true);
const view = ref<ViewMode>('bar');

const req = useRequest(() => accountingApi.getCashFlow({ dateFrom: dateFrom.value || undefined, dateTo: dateTo.value || undefined, journalIds: journalIds.value }));
const data = computed(() => req.data.value as CashFlowReportDto | null);

onMounted(async () => {
  try {
    journals.value = (await accountingApi.getJournals()).filter((j) => (j.type === 'BANK' || j.type === 'CASH' || j.type === 'GENERAL') && j.isActive);
  } catch {
    journals.value = [];
  }
});
watch([dateFrom, dateTo, journalIds], () => req.run(), { immediate: true, deep: true });

const journalItems = computed(() => journals.value.map((j) => ({ value: j.id, title: `${j.code} ${j.name}` })));
const dateError = computed(() => (dateFrom.value && dateTo.value && dateFrom.value > dateTo.value ? 'The start date is after the end date' : null));

const visibleSections = computed(() => (data.value?.sections ?? []).filter((s) => s.key !== 'unclassified' || Number(s.amount) !== 0 || s.lines.some((l) => l.accounts.length)));
const hasMovement = computed(() => (data.value?.sections ?? []).some((s) => s.lines.some((l) => l.accounts.length)));
const hasLiquidity = computed(() => (data.value?.liquidityAccounts.length ?? 0) > 0);

function openAccount(a: { accountId: string | null; code: string | null; name: string }) {
  if (!a.accountId) return;
  nav.openLedger(a.accountId, a.code ?? a.name, { dateFrom: dateFrom.value || undefined, dateTo: dateTo.value || undefined });
}

function downloadCsv() {
  window.open(accountingApi.cashFlowExportUrl({ dateFrom: dateFrom.value || undefined, dateTo: dateTo.value || undefined, journalIds: journalIds.value }), '_blank', 'noopener');
}

// ---- Liquidity trend chart (420px, as in the brief) ----
const W = 1000;
const H = 420;
const PAD = { top: 24, right: 24, bottom: 44, left: 84 };
const months = computed(() => data.value?.months ?? []);
const series = computed(() =>
  months.value.map((m) => ({ month: m.month, inflow: Number(m.inflow), outflow: Number(m.outflow), net: Number(m.net), closing: Number(m.closingBalance) })),
);

/** A round step (1, 2, 5 x 10^n) so the axis labels are readable and zero is always a tick */
function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
const range = computed(() => {
  const values = series.value.flatMap((s) => (view.value === 'bar' ? [s.inflow, -s.outflow, s.net] : [s.closing, s.net]));
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const step = niceStep((hi - lo) / 4 || 1);
  return { min: Math.floor(lo / step) * step, max: Math.ceil(hi / step) * step || step, step };
});
const plotW = W - PAD.left - PAD.right;
const plotH = H - PAD.top - PAD.bottom;
const y = (v: number) => PAD.top + ((range.value.max - v) / (range.value.max - range.value.min || 1)) * plotH;
const slot = computed(() => plotW / Math.max(1, series.value.length));
const x = (i: number) => PAD.left + slot.value * i + slot.value / 2;
const ticks = computed(() => {
  const { min, max, step } = range.value;
  const out: number[] = [];
  for (let t = min; t <= max + step / 2; t += step) out.push(Math.round(t / step) * step);
  return out;
});
const barW = computed(() => Math.min(28, slot.value / 3));
const linePath = (pick: (s: (typeof series.value)[number]) => number) => series.value.map((s, i) => `${x(i)},${y(pick(s))}`).join(' ');
const compact = (n: number) => new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const skipEvery = computed(() => Math.ceil(series.value.length / 12));

const ratioText = computed(() => (data.value?.cashRatio.ratio ? `${data.value.cashRatio.ratio}×` : 'No current liabilities'));
</script>

<template>
  <div>
    <section class="wp-card mb-4" aria-label="Report filters">
      <div class="wp-toolbar">
        <v-text-field v-model="dateFrom" type="date" label="From" density="compact" variant="outlined" hide-details :error="Boolean(dateError)" />
        <v-text-field v-model="dateTo" type="date" label="To" density="compact" variant="outlined" hide-details :error="Boolean(dateError)" />
        <v-select
          v-model="journalIds"
          :items="journalItems"
          label="Journals"
          placeholder="All bank and cash journals"
          multiple
          chips
          closable-chips
          density="compact"
          variant="outlined"
          hide-details
          class="journal-select"
        />
        <v-checkbox v-model="unfold" label="Show accounts" density="compact" hide-details color="primary" />
        <v-spacer />
        <v-btn variant="tonal" class="text-none" prepend-icon="mdi-download-outline" :disabled="!data || Boolean(dateError)" @click="downloadCsv">Export CSV</v-btn>
      </div>
      <p v-if="dateError" class="wp-hint mt-3 text-error" role="alert">{{ dateError }}</p>
      <p v-else class="wp-hint mt-3">
        Direct method. Cash received and paid, grouped by the activity of the account on the other side of each bank or cash entry.
        An account without an activity follows its report group; set it on the account to override.
      </p>
    </section>

    <v-alert v-if="req.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ req.error.value }}</v-alert>
    <LoadingState v-if="req.loading.value && !data" :rows="6" :columns="3" />

    <template v-else-if="data">
      <v-alert v-if="!hasLiquidity" type="info" variant="tonal" density="compact" class="mb-4">
        No bank or cash account was found for the selected journals. Add a bank or cash journal with a default account to see cash flows.
      </v-alert>

      <section class="wp-card summary mb-4" aria-label="Cash summary">
        <dl>
          <div><dt>Opening cash</dt><dd class="wp-num">{{ formatIdr(data.openingBalance) }}</dd></div>
          <div><dt>Net increase</dt><dd class="wp-num" :class="{ 'wp-negative': Number(data.netIncrease) < 0 }">{{ formatIdr(data.netIncrease) }}</dd></div>
          <div><dt>Closing cash</dt><dd class="wp-num wp-strong">{{ formatIdr(data.closingBalance) }}</dd></div>
          <div>
            <dt>Cash ratio</dt>
            <dd class="wp-num">{{ ratioText }}</dd>
            <dd v-if="data.cashRatio.ratio" class="wp-muted small">cash {{ formatIdr(data.cashRatio.cash) }} / current liabilities {{ formatIdr(data.cashRatio.currentLiabilities) }}</dd>
          </div>
        </dl>
      </section>

      <section class="wp-card mb-4" aria-label="Liquidity trend">
        <div class="trend-head">
          <h2 class="trend-title">Liquidity trend</h2>
          <ViewSwitcher v-model="view" :available-views="['bar', 'line', 'table']" />
        </div>

        <div v-if="view !== 'table'" class="chart-wrap">
          <svg :viewBox="`0 0 ${W} ${H}`" class="chart" role="img" :aria-label="view === 'bar' ? 'Cash inflow and outflow per month' : 'Net cash and closing balance per month'" preserveAspectRatio="xMidYMid meet">
            <g class="grid">
              <g v-for="t in ticks" :key="t">
                <line :x1="PAD.left" :x2="W - PAD.right" :y1="y(t)" :y2="y(t)" class="grid-line" :class="{ zero: t === 0 }" />
                <text :x="PAD.left - 10" :y="y(t) + 4" class="axis" text-anchor="end">{{ compact(t) }}</text>
              </g>
            </g>
            <g v-for="(s, i) in series" :key="s.month">
              <template v-if="view === 'bar'">
                <rect :x="x(i) - barW - 1" :y="y(s.inflow)" :width="barW" :height="Math.max(0, y(0) - y(s.inflow))" class="bar in"><title>{{ monthLabel(s.month) }}: cash in {{ formatIdr(s.inflow) }}</title></rect>
                <rect :x="x(i) + 1" :y="y(0)" :width="barW" :height="Math.max(0, y(-s.outflow) - y(0))" class="bar out"><title>{{ monthLabel(s.month) }}: cash out {{ formatIdr(s.outflow) }}</title></rect>
              </template>
              <text v-if="i % skipEvery === 0" :x="x(i)" :y="H - 16" class="axis" text-anchor="middle">{{ monthLabel(s.month) }}</text>
            </g>
            <template v-if="view === 'bar'">
              <polyline v-if="series.length > 1" :points="linePath((s) => s.net)" class="line net" />
              <circle v-for="(s, i) in series" :key="`n${s.month}`" :cx="x(i)" :cy="y(s.net)" r="3.5" class="dot net"><title>{{ monthLabel(s.month) }}: net {{ formatIdr(s.net) }}</title></circle>
            </template>
            <template v-else>
              <polyline v-if="series.length > 1" :points="linePath((s) => s.closing)" class="line closing" />
              <polyline v-if="series.length > 1" :points="linePath((s) => s.net)" class="line net" />
              <circle v-for="(s, i) in series" :key="`c${s.month}`" :cx="x(i)" :cy="y(s.closing)" r="4" class="dot closing"><title>{{ monthLabel(s.month) }}: closing balance {{ formatIdr(s.closing) }}</title></circle>
              <circle v-for="(s, i) in series" :key="`m${s.month}`" :cx="x(i)" :cy="y(s.net)" r="3.5" class="dot net"><title>{{ monthLabel(s.month) }}: net {{ formatIdr(s.net) }}</title></circle>
            </template>
          </svg>
          <ul class="legend" aria-label="Legend">
            <template v-if="view === 'bar'">
              <li><i class="sw in" />Cash in</li>
              <li><i class="sw out" />Cash out</li>
              <li><i class="sw net" />Net cash</li>
            </template>
            <template v-else>
              <li><i class="sw closing" />Closing balance</li>
              <li><i class="sw net" />Net cash</li>
            </template>
          </ul>
        </div>

        <div v-else class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Month</th><th class="wp-num">Cash in</th><th class="wp-num">Cash out</th><th class="wp-num">Net</th><th class="wp-num">Closing balance</th></tr>
            </thead>
            <tbody>
              <tr v-for="m in months" :key="m.month">
                <td>{{ monthLabel(m.month) }}</td>
                <td class="wp-num">{{ formatIdr(m.inflow) }}</td>
                <td class="wp-num">{{ formatIdr(m.outflow) }}</td>
                <td class="wp-num" :class="{ 'wp-negative': Number(m.net) < 0 }">{{ formatIdr(m.net) }}</td>
                <td class="wp-num wp-strong">{{ formatIdr(m.closingBalance) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="wp-table-scroll">
        <table class="wp-table statement">
          <thead>
            <tr>
              <th>{{ formatDate(data.dateFrom) }} – {{ formatDate(data.dateTo) }}</th>
              <th class="wp-num">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr class="wp-total"><td>Cash and cash equivalents, beginning of period</td><td class="wp-num">{{ formatIdr(data.openingBalance) }}</td></tr>
            <tr class="wp-group"><td>Net increase in cash and cash equivalents</td><td class="wp-num" :class="{ 'wp-negative': Number(data.netIncrease) < 0 }">{{ formatIdr(data.netIncrease) }}</td></tr>
            <template v-for="s in visibleSections" :key="s.key">
              <tr class="section"><td>{{ s.label }}</td><td class="wp-num wp-strong" :class="{ 'wp-negative': Number(s.amount) < 0 }">{{ formatIdr(s.amount) }}</td></tr>
              <template v-for="l in s.lines" :key="l.key">
                <tr v-if="s.key !== 'unclassified' || l.accounts.length">
                  <td class="wp-indent">{{ l.label }}</td>
                  <td class="wp-num" :class="{ 'wp-negative': Number(l.amount) < 0 }">{{ formatIdr(l.amount) }}</td>
                </tr>
                <template v-if="unfold">
                  <tr v-for="a in l.accounts" :key="`${l.key}-${a.accountId ?? a.name}`" class="acct" :class="{ 'wp-clickable': a.accountId }" :tabindex="a.accountId ? 0 : undefined" @click="openAccount(a)" @keydown.enter="openAccount(a)">
                    <td class="wp-indent"><span v-if="a.code" class="wp-code">{{ a.code }}</span> {{ a.name }}</td>
                    <td class="wp-num wp-muted" :class="{ 'wp-negative': Number(a.amount) < 0 }">{{ formatIdr(a.amount) }}</td>
                  </tr>
                </template>
              </template>
            </template>
            <tr v-if="!hasMovement"><td class="wp-indent wp-muted" colspan="2">No cash movement in this period.</td></tr>
            <tr v-if="Number(data.unexplainedDifference) !== 0" class="wp-negative-row">
              <td>Unexplained difference</td><td class="wp-num wp-negative">{{ formatIdr(data.unexplainedDifference) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr><td>Cash and cash equivalents, closing balance</td><td class="wp-num">{{ formatIdr(data.closingBalance) }}</td></tr>
          </tfoot>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.journal-select {
  min-width: 260px;
  max-width: 420px;
}

.summary dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.summary dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.summary dd {
  margin: 2px 0 0;
  font-size: 16px;
}

.summary .small {
  font-size: 12px;
}

.trend-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.trend-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.chart-wrap {
  width: 100%;
  overflow-x: auto;
}

.chart {
  display: block;
  width: 100%;
  height: auto;
  max-height: 420px;
  /* Below this width the labels become unreadable; the chart scrolls inside its card instead */
  min-width: 640px;
}

.grid-line {
  stroke: var(--erp-border);
  stroke-width: 1;
}

.grid-line.zero {
  stroke: var(--erp-text-secondary);
  stroke-width: 1.25;
}

.axis {
  font-size: 12px;
  fill: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.bar.in,
.sw.in {
  fill: var(--erp-action);
  background: var(--erp-action);
}

.bar.out,
.sw.out {
  fill: var(--erp-status-warning);
  background: var(--erp-status-warning);
}

.line {
  fill: none;
  stroke-width: 2.5;
  stroke-linejoin: round;
}

.line.net,
.dot.net {
  stroke: var(--erp-status-info);
  fill: var(--erp-status-info);
}

.line.net {
  fill: none;
}

.line.closing,
.dot.closing {
  stroke: var(--erp-action);
  fill: var(--erp-action);
}

.line.closing {
  fill: none;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
}

.sw {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
}

.sw.net {
  background: var(--erp-status-info);
}

.sw.closing {
  background: var(--erp-action);
}

.statement {
  min-width: 340px;
}

.statement td.wp-num {
  white-space: nowrap;
}

.statement .section td {
  font-weight: 600;
}

.statement .acct td {
  font-size: 13px;
  color: var(--erp-text-secondary);
}
</style>
