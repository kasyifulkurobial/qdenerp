<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { crmApiService, type CrmAnalysisDimension } from '@/features/crm/api/crm.service';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpChart from '@/components/common/ErpChart.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import CrmReportFilters, { type CrmReportFilterState } from './CrmReportFilters.vue';
import {
  PIPELINE_DIMENSIONS,
  PIPELINE_MEASURES,
  buildMatrix,
  compactNumber,
  formatCount,
  formatDate,
  formatIdr,
  isTimeDimension,
  matrixSeries,
  type PipelineMeasure,
} from './analysis';
import { useReportMode } from './useReportMode';

/** CRM > Reporting > Pipeline Analysis: graph (bar, line, donut) over all opportunities, plus the record list. */
const open = useTabNavigation('crm');
const { mode, setMode } = useReportMode<ViewMode>(['graph', 'list'], 'graph');

const filters = reactive<CrmReportFilterState>({ dateFrom: null, dateTo: null, teamId: null, ownerId: null, stageId: null });
const status = ref<string | null>(null);
const STATUS_ITEMS = [
  { value: 'ACTIVE', title: 'Active' },
  { value: 'WON', title: 'Won' },
  { value: 'LOST', title: 'Lost' },
];

// ----- graph
const chartType = ref<'bar' | 'line' | 'pie'>('bar');
const measure = ref<PipelineMeasure>('expectedRevenue');
const rowBy = ref<CrmAnalysisDimension>('stage');
const colBy = ref<CrmAnalysisDimension | null>(null);
const colItems = computed(() => PIPELINE_DIMENSIONS.filter((d) => d.value !== rowBy.value));

const analysis = useRequest(crmApiService.getReportAnalysis);

function loadAnalysis() {
  return analysis.run({
    dataset: 'pipeline',
    rowBy: rowBy.value,
    colBy: chartType.value === 'pie' ? undefined : (colBy.value ?? undefined),
    dateFrom: filters.dateFrom ?? undefined,
    dateTo: filters.dateTo ?? undefined,
    stageId: filters.stageId ?? undefined,
    teamId: filters.teamId ?? undefined,
    ownerId: filters.ownerId ?? undefined,
    status: status.value ?? undefined,
  });
}

const measureTitle = computed(() => PIPELINE_MEASURES.find((m) => m.value === measure.value)?.title ?? '');
const valueFormat = (n: number) => (measure.value === 'count' ? formatCount(n) : formatIdr(n));
const axisFormat = (n: number) => (measure.value === 'count' ? formatCount(n) : compactNumber(n));

const matrix = computed(() => {
  const groups = analysis.data.value?.groups ?? [];
  return buildMatrix(groups, (g) => g[measure.value], isTimeDimension(rowBy.value));
});
const chartCategories = computed(() => matrix.value.rows.map((r) => r.label));
const chartSeries = computed(() => matrixSeries(matrix.value, measureTitle.value));
// The donut shows one value per slice: row totals
const pieSeries = computed(() => {
  const { rows, cols, cells } = matrix.value;
  const total = (key: string) => (cols.length ? cols.reduce((a, c) => a + (cells[`${key}|${c.key}`] ?? 0), 0) : (cells[`${key}|`] ?? 0));
  return [{ name: measureTitle.value, values: rows.map((r) => total(r.key)) }];
});
const dimensionTitle = (v: string) => PIPELINE_DIMENSIONS.find((d) => d.value === v)?.title ?? v;
const chartLabel = computed(
  () => `${measureTitle.value} by ${dimensionTitle(rowBy.value).toLowerCase()}${colBy.value && chartType.value !== 'pie' ? ` and ${dimensionTitle(colBy.value).toLowerCase()}` : ''}`,
);

// ----- records list
const search = ref('');
const page = ref(1);
const limit = ref(20);
const records = useRequest(crmApiService.getOpportunities);

function loadRecords() {
  return records.run({
    search: search.value.trim() || undefined,
    status: status.value ?? undefined,
    stageId: filters.stageId ?? undefined,
    teamId: filters.teamId ?? undefined,
    ownerId: filters.ownerId ?? undefined,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: page.value,
    limit: limit.value,
  });
}

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Opportunity' },
  { key: 'stageName', label: 'Stage', width: '140px' },
  { key: 'ownerName', label: 'Salesperson', width: '200px' },
  { key: 'teamName', label: 'Sales team', width: '140px' },
  { key: 'expectedRevenue', label: 'Expected revenue', width: '160px' },
  { key: 'probability', label: 'Probability', width: '100px' },
  { key: 'expectedClosingDate', label: 'Expected closing', width: '140px' },
  { key: 'status', label: 'Status', width: '100px' },
];

function openDetail(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, opp.title, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}

function refresh() {
  if (mode.value === 'graph') loadAnalysis();
  else loadRecords();
}

onMounted(refresh);
watch(
  [() => filters.dateFrom, () => filters.dateTo, () => filters.stageId, () => filters.teamId, () => filters.ownerId, status, rowBy, colBy, chartType, mode],
  () => {
    page.value = 1;
    refresh();
  },
);
watch(rowBy, (v) => {
  if (colBy.value === v) colBy.value = null;
});

function onSearch(q: string) {
  search.value = q;
  page.value = 1;
  loadRecords();
}
</script>

<template>
  <div class="wp-page report-page">
    <PageHeader title="Pipeline Analysis" subtitle="Opportunities by stage, salesperson, team, source and time.">
      <template #actions>
        <ViewSwitcher :model-value="mode" :available-views="['graph', 'list']" @update:model-value="setMode" />
      </template>
    </PageHeader>

    <CrmReportFilters v-model="filters" :date="mode === 'graph'" stage class="mb-3">
      <v-select v-model="status" :items="STATUS_ITEMS" label="Status" density="compact" hide-details clearable />
      <SearchField v-if="mode === 'list'" v-model="search" class="wp-grow" placeholder="Search opportunities, customers…" @search="onSearch" />
    </CrmReportFilters>

    <template v-if="mode === 'graph'">
      <div class="wp-toolbar mb-3">
        <v-select v-model="measure" :items="PIPELINE_MEASURES" label="Measure" density="compact" hide-details />
        <v-select v-model="rowBy" :items="PIPELINE_DIMENSIONS" label="Group by" density="compact" hide-details />
        <v-select v-model="colBy" :items="colItems" label="Then by" density="compact" hide-details clearable :disabled="chartType === 'pie'" />
        <ViewSwitcher v-model="chartType" :available-views="['bar', 'line', 'pie']" />
      </div>

      <section class="wp-card report-card" :aria-busy="analysis.loading.value">
        <h2 class="wp-section-title">{{ chartLabel }}</h2>
        <p v-if="analysis.error.value" class="wp-negative" role="alert">{{ analysis.error.value }}</p>
        <LoadingState v-else-if="analysis.loading.value && !analysis.data.value" :rows="4" :columns="3" />
        <ErpChart
          v-else
          :type="chartType === 'pie' ? 'donut' : chartType"
          :categories="chartCategories"
          :series="chartType === 'pie' ? pieSeries : chartSeries"
          :stacked="matrix.cols.length > 0"
          :format="valueFormat"
          :axis-format="axisFormat"
          :integer="measure === 'count'"
          :label="chartLabel"
        />
      </section>
    </template>

    <DataTable
      v-else
      :columns="columns"
      :rows="records.data.value?.data ?? []"
      :total="records.data.value?.meta.total ?? 0"
      :page="page"
      :limit="limit"
      :loading="records.loading.value"
      empty-icon="mdi-chart-box-outline"
      empty-title="No opportunities"
      empty-description="No opportunities match the current filters."
      @update:page="(p: number) => { page = p; loadRecords(); }"
      @update:limit="(l: number) => { limit = l; page = 1; loadRecords(); }"
      @row-click="openDetail"
    >
      <template #cell:title="{ item }">
        <div class="wp-strong">{{ item.title }}</div>
        <div class="wp-muted">{{ item.contactName || 'No contact' }}</div>
      </template>
      <template #cell:stageName="{ item }">{{ item.stageName || '—' }}</template>
      <template #cell:ownerName="{ item }">{{ item.ownerName || '—' }}</template>
      <template #cell:teamName="{ item }">{{ item.teamName || '—' }}</template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
      <template #cell:probability="{ item }"><span class="wp-num">{{ item.probability }}%</span></template>
      <template #cell:expectedClosingDate="{ item }"><span class="wp-num">{{ formatDate(item.expectedClosingDate) }}</span></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.status" /></template>
    </DataTable>
  </div>
</template>

<style scoped>
.report-page {
  padding: 20px var(--erp-page-pad);
}
.report-card {
  min-width: 0;
}
</style>
