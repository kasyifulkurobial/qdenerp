<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { crmApiService, type CrmActivitiesDimension, type ActivityQueryParams } from '@/features/crm/api/crm.service';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpChart from '@/components/common/ErpChart.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CrmReportFilters, { type CrmReportFilterState } from './CrmReportFilters.vue';
import { ACTIVITY_DIMENSIONS, ACTIVITY_MEASURES, buildMatrix, formatCount, matrixSeries, type ActivityMeasure } from './analysis';
import { useReportMode } from './useReportMode';

/** CRM > Reporting > Activities: activity records as a list, or counted by type, user, state and month as a graph. */
const open = useTabNavigation('crm');
const { mode, setMode } = useReportMode<ViewMode>(['list', 'graph'], 'list');

const filters = reactive<CrmReportFilterState>({ dateFrom: null, dateTo: null, teamId: null, ownerId: null, stageId: null });

const TYPES: Record<string, { title: string; icon: string }> = {
  CALL: { title: 'Phone call', icon: 'mdi-phone-outline' },
  EMAIL: { title: 'Email', icon: 'mdi-email-outline' },
  MEETING: { title: 'Meeting', icon: 'mdi-account-group-outline' },
  TODO: { title: 'To-do', icon: 'mdi-checkbox-marked-circle-outline' },
};
const TYPE_ITEMS = Object.entries(TYPES).map(([value, t]) => ({ value, title: t.title }));

// ----- list
type Preset = 'all' | 'pending' | 'overdue' | 'completed';
const preset = ref<Preset>('all');
const presetOptions: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'To do' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Done' },
];
const type = ref<string | null>(null);
const page = ref(1);
const limit = ref(20);
const activities = useRequest(crmApiService.getActivities);

function loadList() {
  const params: ActivityQueryParams = { type: type.value ?? undefined, assignedToId: filters.ownerId ?? undefined, page: page.value, limit: limit.value };
  if (preset.value === 'pending') params.status = 'PENDING';
  else if (preset.value === 'overdue') params.isOverdue = true;
  else if (preset.value === 'completed') params.status = 'COMPLETED';
  return activities.run(params);
}

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Activity' },
  { key: 'type', label: 'Type', width: '150px' },
  { key: 'crmRecordTitle', label: 'Related to', width: '220px' },
  { key: 'assignedToName', label: 'Assigned to', width: '200px' },
  { key: 'dueAt', label: 'Due', width: '160px' },
  { key: 'status', label: 'Status', width: '110px' },
];
const OVERDUE_TONE = { label: 'Overdue', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
const formatDue = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function openRecord(a: CrmActivityDto) {
  if (a.crmRecordType === 'LEAD') open(`/crm/leads/${a.crmRecordId}`, a.crmRecordTitle || 'Lead', 'mdi-account-filter-outline', 'lead-detail', a.crmRecordId);
  else open(`/crm/opportunities/${a.crmRecordId}`, a.crmRecordTitle || 'Opportunity', 'mdi-handshake-outline', 'opportunity-detail', a.crmRecordId);
}

// ----- graph
const chartType = ref<'bar' | 'line' | 'pie'>('bar');
const measure = ref<ActivityMeasure>('count');
const rowBy = ref<CrmActivitiesDimension>('type');
const colBy = ref<CrmActivitiesDimension | null>(null);
const colItems = computed(() => ACTIVITY_DIMENSIONS.filter((d) => d.value !== rowBy.value));
const analysis = useRequest(crmApiService.getActivitiesAnalysis);

function loadAnalysis() {
  return analysis.run({
    rowBy: rowBy.value,
    colBy: chartType.value === 'pie' ? undefined : (colBy.value ?? undefined),
    dateFrom: filters.dateFrom ?? undefined,
    dateTo: filters.dateTo ?? undefined,
    userId: filters.ownerId ?? undefined,
  });
}
const measureTitle = computed(() => ACTIVITY_MEASURES.find((m) => m.value === measure.value)?.title ?? '');
const matrix = computed(() => buildMatrix(analysis.data.value?.groups ?? [], (g) => g[measure.value], rowBy.value === 'month'));
const pieSeries = computed(() => {
  const { rows, cols, cells } = matrix.value;
  const total = (key: string) => (cols.length ? cols.reduce((a, c) => a + (cells[`${key}|${c.key}`] ?? 0), 0) : (cells[`${key}|`] ?? 0));
  return [{ name: measureTitle.value, values: rows.map((r) => total(r.key)) }];
});
const dimensionTitle = (v: string) => ACTIVITY_DIMENSIONS.find((d) => d.value === v)?.title ?? v;
const chartLabel = computed(
  () => `${measureTitle.value} by ${dimensionTitle(rowBy.value).toLowerCase()}${colBy.value && chartType.value !== 'pie' ? ` and ${dimensionTitle(colBy.value).toLowerCase()}` : ''}`,
);

function refresh() {
  if (mode.value === 'graph') loadAnalysis();
  else loadList();
}

onMounted(refresh);
watch([preset, type, () => filters.ownerId, () => filters.dateFrom, () => filters.dateTo, rowBy, colBy, chartType, mode], () => {
  page.value = 1;
  refresh();
});
watch(rowBy, (v) => {
  if (colBy.value === v) colBy.value = null;
});
</script>

<template>
  <div class="wp-page report-page">
    <PageHeader title="Activities" subtitle="Scheduled and completed activities by type, user and month.">
      <template #actions>
        <ViewSwitcher :model-value="mode" :available-views="['list', 'graph']" @update:model-value="setMode" />
      </template>
    </PageHeader>

    <FilterToolbar v-if="mode === 'list'" v-model="preset" :options="presetOptions" class="mb-3" />
    <CrmReportFilters v-model="filters" :date="mode === 'graph'" :team="false" owner-label="Assigned to" class="mb-3">
      <v-select v-if="mode === 'list'" v-model="type" :items="TYPE_ITEMS" label="Type" density="compact" hide-details clearable />
    </CrmReportFilters>

    <template v-if="mode === 'graph'">
      <div class="wp-toolbar mb-3">
        <v-select v-model="measure" :items="ACTIVITY_MEASURES" label="Measure" density="compact" hide-details />
        <v-select v-model="rowBy" :items="ACTIVITY_DIMENSIONS" label="Group by" density="compact" hide-details />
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
          :categories="matrix.rows.map((r) => r.label)"
          :series="chartType === 'pie' ? pieSeries : matrixSeries(matrix, measureTitle)"
          :stacked="matrix.cols.length > 0"
          :format="formatCount"
          integer
          :label="chartLabel"
        />
      </section>
    </template>

    <template v-else>
      <p v-if="activities.error.value" class="wp-negative" role="alert">{{ activities.error.value }}</p>
      <DataTable
        :columns="columns"
        :rows="activities.data.value?.data ?? []"
        :total="activities.data.value?.meta.total ?? 0"
        :page="page"
        :limit="limit"
        :loading="activities.loading.value"
        empty-icon="mdi-clock-check-outline"
        empty-title="No activities"
        empty-description="No activities match the current filters."
        @update:page="(p: number) => { page = p; loadList(); }"
        @update:limit="(l: number) => { limit = l; page = 1; loadList(); }"
        @row-click="openRecord"
      >
        <template #cell:title="{ item }">
          <div class="wp-strong">{{ item.title }}</div>
        </template>
        <template #cell:type="{ item }">
          <span class="type-cell"><v-icon :icon="TYPES[item.type]?.icon ?? 'mdi-clock-outline'" size="16" aria-hidden="true" />{{ TYPES[item.type]?.title ?? item.type }}</span>
        </template>
        <template #cell:crmRecordTitle="{ item }">{{ item.crmRecordTitle || '—' }}</template>
        <template #cell:assignedToName="{ item }">{{ item.assignedToName || '—' }}</template>
        <template #cell:dueAt="{ item }"><span class="wp-num">{{ formatDue(item.dueAt) }}</span></template>
        <template #cell:status="{ item }">
          <ToneChip v-if="item.isOverdue && item.status === 'PENDING'" :tone="OVERDUE_TONE" />
          <ErpStatusChip v-else :status="item.status" />
        </template>
      </DataTable>
    </template>
  </div>
</template>

<style scoped>
.report-page {
  padding: 20px var(--erp-page-pad);
}
.report-card {
  min-width: 0;
}
.type-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
