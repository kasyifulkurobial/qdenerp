<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { crmApiService } from '@/features/crm/api/crm.service';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import ErpChart from '@/components/common/ErpChart.vue';
import PivotTable from '@/components/common/PivotTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import CrmReportFilters, { type CrmReportFilterState } from './CrmReportFilters.vue';
import { PIPELINE_MEASURES, buildMatrix, compactNumber, formatCount, formatDate, formatIdr, matrixSeries, monthKey, monthLabel, type PipelineMeasure } from './analysis';
import { useReportMode } from './useReportMode';

/**
 * CRM > Reporting > Forecast: open opportunities grouped by the month of their expected closing.
 * Kanban and list show the records; graph and pivot use the analysis endpoint (dataset=forecast).
 */
const open = useTabNavigation('crm');
const { mode, setMode } = useReportMode<ViewMode>(['kanban', 'list', 'graph', 'pivot'], 'kanban');

const filters = reactive<CrmReportFilterState>({ dateFrom: null, dateTo: null, teamId: null, ownerId: null, stageId: null });
const measure = ref<PipelineMeasure>('expectedRevenue');
const isRecordMode = computed(() => mode.value === 'kanban' || mode.value === 'list');

// ----- records (kanban, list): every active opportunity, paged in blocks of 100
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const records = useRequest(async () => {
  const all: CrmRecordListItemDto[] = [];
  let truncated = false;
  for (let p = 1; p <= MAX_PAGES; p++) {
    const res = await crmApiService.getOpportunities({
      status: 'ACTIVE',
      stageId: filters.stageId ?? undefined,
      teamId: filters.teamId ?? undefined,
      ownerId: filters.ownerId ?? undefined,
      page: p,
      limit: PAGE_SIZE,
    });
    all.push(...res.data);
    if (p >= res.meta.totalPages) break;
    if (p === MAX_PAGES) truncated = true;
  }
  return { items: all, truncated };
});

const items = computed(() => {
  const from = filters.dateFrom;
  const to = filters.dateTo;
  const list = (records.data.value?.items ?? []).filter((o) => {
    if (!from && !to) return true;
    const day = o.expectedClosingDate?.slice(0, 10);
    return !!day && (!from || day >= from) && (!to || day <= to);
  });
  // Dated records first, by closing date; undated ones last
  return [...list].sort((a, b) => (a.expectedClosingDate ?? '9999').localeCompare(b.expectedClosingDate ?? '9999'));
});

const columns = computed(() => {
  const groups = new Map<string, { count: number; revenue: number }>();
  for (const o of items.value) {
    const k = monthKey(o.expectedClosingDate);
    const g = groups.get(k) ?? { count: 0, revenue: 0 };
    g.count++;
    g.revenue += Number(o.expectedRevenue) || 0;
    groups.set(k, g);
  }
  return [...groups]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([key, g]) => ({ key, label: `${key ? shortMonth(key) : 'No closing date'} · Rp ${compactNumber(g.revenue)}` }));
});
function shortMonth(key: string) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

function openDetail(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, opp.title, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}

// list pagination is local: the whole forecast is already loaded
const page = ref(1);
const limit = ref(20);
const pageRows = computed(() => items.value.slice((page.value - 1) * limit.value, page.value * limit.value));
const listColumns: DataTableColumn[] = [
  { key: 'title', label: 'Opportunity' },
  { key: 'expectedClosingDate', label: 'Expected closing', width: '150px' },
  { key: 'stageName', label: 'Stage', width: '140px' },
  { key: 'ownerName', label: 'Salesperson', width: '200px' },
  { key: 'expectedRevenue', label: 'Expected revenue', width: '160px' },
  { key: 'probability', label: 'Probability', width: '100px' },
  { key: 'priority', label: 'Priority', width: '100px' },
];

// ----- graph / pivot (analysis endpoint)
const analysis = useRequest(crmApiService.getReportAnalysis);
function loadAnalysis() {
  return analysis.run({
    dataset: 'forecast',
    rowBy: 'month',
    colBy: mode.value === 'pivot' ? 'stage' : undefined,
    dateFrom: filters.dateFrom ?? undefined,
    dateTo: filters.dateTo ?? undefined,
    stageId: filters.stageId ?? undefined,
    teamId: filters.teamId ?? undefined,
    ownerId: filters.ownerId ?? undefined,
  });
}
const measureTitle = computed(() => PIPELINE_MEASURES.find((m) => m.value === measure.value)?.title ?? '');
const valueFormat = (n: number) => (measure.value === 'count' ? formatCount(n) : formatIdr(n));
const axisFormat = (n: number) => (measure.value === 'count' ? formatCount(n) : compactNumber(n));
const matrix = computed(() => buildMatrix(analysis.data.value?.groups ?? [], (g) => g[measure.value], true));
const chartLabel = computed(() => `${measureTitle.value} by expected closing month`);

function refresh() {
  if (isRecordMode.value) records.run();
  else loadAnalysis();
}

onMounted(refresh);
watch([() => filters.stageId, () => filters.teamId, () => filters.ownerId, mode], () => {
  page.value = 1;
  refresh();
});
// The date range is applied locally to loaded records; graph and pivot ask the API
watch([() => filters.dateFrom, () => filters.dateTo], () => {
  page.value = 1;
  if (!isRecordMode.value) loadAnalysis();
});
</script>

<template>
  <div class="wp-page report-page">
    <PageHeader title="Forecast" subtitle="Open opportunities by month of expected closing.">
      <template #actions>
        <ViewSwitcher :model-value="mode" :available-views="['kanban', 'list', 'graph', 'pivot']" @update:model-value="setMode" />
      </template>
    </PageHeader>

    <CrmReportFilters v-model="filters" stage class="mb-3">
      <v-select v-if="!isRecordMode" v-model="measure" :items="PIPELINE_MEASURES" label="Measure" density="compact" hide-details />
    </CrmReportFilters>

    <p v-if="records.error.value && isRecordMode" class="wp-negative" role="alert">{{ records.error.value }}</p>
    <p v-if="records.data.value?.truncated && isRecordMode" class="wp-hint" role="status">
      Showing the first {{ MAX_PAGES * PAGE_SIZE }} open opportunities. Narrow the filters to see the rest.
    </p>

    <!-- Kanban: one column per closing month -->
    <template v-if="mode === 'kanban'">
      <LoadingState v-if="records.loading.value && !records.data.value" :rows="4" :columns="4" />
      <EmptyState v-else-if="items.length === 0" icon="mdi-calendar-month-outline" title="No open opportunities" description="No open opportunities match the current filters." />
      <KanbanBoard v-else :columns="columns" :items="items" :column-of="(o: CrmRecordListItemDto) => monthKey(o.expectedClosingDate)" disabled @open="openDetail">
        <template #card="{ item }">
          <div class="fc-card" @click="openDetail(item)">
            <div class="wp-strong fc-title" :title="item.title">{{ item.title }}</div>
            <div class="wp-muted fc-sub">{{ item.contactName || 'No contact' }}</div>
            <div class="fc-meta">
              <span class="wp-num wp-strong">{{ formatIdr(item.expectedRevenue) }}</span>
              <span class="wp-muted wp-num">{{ item.probability }}%</span>
            </div>
            <div class="fc-meta">
              <span class="wp-muted fc-owner" :title="item.ownerName || undefined">{{ item.ownerName || 'Unassigned' }}</span>
              <ErpStatusChip :status="item.priority" />
            </div>
          </div>
        </template>
      </KanbanBoard>
    </template>

    <!-- List -->
    <DataTable
      v-else-if="mode === 'list'"
      :columns="listColumns"
      :rows="pageRows"
      :total="items.length"
      :page="page"
      :limit="limit"
      :loading="records.loading.value"
      empty-icon="mdi-calendar-month-outline"
      empty-title="No open opportunities"
      empty-description="No open opportunities match the current filters."
      @update:page="(p: number) => (page = p)"
      @update:limit="(l: number) => { limit = l; page = 1; }"
      @row-click="openDetail"
    >
      <template #cell:title="{ item }">
        <div class="wp-strong">{{ item.title }}</div>
        <div class="wp-muted">{{ item.contactName || 'No contact' }}</div>
      </template>
      <template #cell:expectedClosingDate="{ item }"><span class="wp-num">{{ item.expectedClosingDate ? formatDate(item.expectedClosingDate) : monthLabel('') }}</span></template>
      <template #cell:stageName="{ item }">{{ item.stageName || '—' }}</template>
      <template #cell:ownerName="{ item }">{{ item.ownerName || '—' }}</template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
      <template #cell:probability="{ item }"><span class="wp-num">{{ item.probability }}%</span></template>
      <template #cell:priority="{ item }"><ErpStatusChip :status="item.priority" /></template>
    </DataTable>

    <!-- Graph and pivot -->
    <section v-else class="wp-card report-card" :aria-busy="analysis.loading.value">
      <h2 class="wp-section-title">{{ mode === 'pivot' ? `${measureTitle} by month and stage` : chartLabel }}</h2>
      <p v-if="analysis.error.value" class="wp-negative" role="alert">{{ analysis.error.value }}</p>
      <LoadingState v-else-if="analysis.loading.value && !analysis.data.value" :rows="4" :columns="3" />
      <ErpChart
        v-else-if="mode === 'graph'"
        type="bar"
        :categories="matrix.rows.map((r) => r.label)"
        :series="matrixSeries(matrix, measureTitle)"
        :format="valueFormat"
        :axis-format="axisFormat"
        :integer="measure === 'count'"
        :label="chartLabel"
      />
      <PivotTable
        v-else
        :rows="matrix.rows"
        :cols="matrix.cols"
        :cells="matrix.cells"
        row-header="Expected closing"
        :measure-label="measureTitle"
        :format="valueFormat"
        :caption="`${measureTitle} by expected closing month and stage`"
      />
    </section>
  </div>
</template>

<style scoped>
.report-page {
  padding: 20px var(--erp-page-pad);
}
.report-card {
  min-width: 0;
}
.fc-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  cursor: pointer;
}
.fc-title,
.fc-sub,
.fc-owner {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fc-sub {
  font-size: var(--erp-fs-meta);
}
.fc-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  font-size: var(--erp-fs-table);
}
</style>
