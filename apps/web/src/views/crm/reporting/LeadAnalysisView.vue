<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { crmApiService } from '@/features/crm/api/crm.service';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import CrmReportFilters, { type CrmReportFilterState } from './CrmReportFilters.vue';
import LeadCards from '../LeadCards.vue';
import { formatDate, formatIdr } from './analysis';
import { useReportMode } from './useReportMode';

/** CRM > Reporting > Lead Analysis: every lead (active, lost, archived) as a list or as cards. Read only. */
const open = useTabNavigation('crm');
const { mode, setMode } = useReportMode<ViewMode>(['list', 'grid'], 'list');

const filters = reactive<CrmReportFilterState>({ dateFrom: null, dateTo: null, teamId: null, ownerId: null, stageId: null });
const status = ref<string | null>(null);
const priority = ref<string | null>(null);
const source = ref<string | null>(null);
const search = ref('');
const page = ref(1);
const limit = ref(20);

const STATUS_ITEMS = [
  { value: 'ACTIVE', title: 'Active' },
  { value: 'LOST', title: 'Lost' },
  { value: 'ARCHIVED', title: 'Archived' },
];
const PRIORITY_ITEMS = [
  { value: 'LOW', title: 'Low' },
  { value: 'MEDIUM', title: 'Medium' },
  { value: 'HIGH', title: 'High' },
  { value: 'URGENT', title: 'Urgent' },
];
const SOURCE_ITEMS = ['Website', 'Referral', 'Exhibition', 'Cold Call', 'Social Media'];

const leads = useRequest(crmApiService.getLeads);

function load() {
  return leads.run({
    search: search.value.trim() || undefined,
    status: status.value ?? undefined,
    priority: priority.value ?? undefined,
    source: source.value ?? undefined,
    teamId: filters.teamId ?? undefined,
    ownerId: filters.ownerId ?? undefined,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: page.value,
    limit: limit.value,
  });
}

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Lead' },
  { key: 'contactName', label: 'Contact', width: '180px' },
  { key: 'source', label: 'Source', width: '120px' },
  { key: 'ownerName', label: 'Salesperson', width: '200px' },
  { key: 'teamName', label: 'Sales team', width: '130px' },
  { key: 'expectedRevenue', label: 'Expected revenue', width: '160px' },
  { key: 'priority', label: 'Priority', width: '100px' },
  { key: 'status', label: 'Status', width: '100px' },
  { key: 'createdAt', label: 'Created', width: '120px' },
];

function openDetail(lead: CrmRecordListItemDto) {
  open(`/crm/leads/${lead.id}`, lead.title, 'mdi-account-filter-outline', 'lead-detail', lead.id);
}

onMounted(load);
watch([status, priority, source, () => filters.teamId, () => filters.ownerId], () => {
  page.value = 1;
  load();
});

function onSearch(q: string) {
  search.value = q;
  page.value = 1;
  load();
}
function onPage(p: number) {
  page.value = p;
  load();
}
function onLimit(l: number) {
  limit.value = l;
  page.value = 1;
  load();
}
</script>

<template>
  <div class="wp-page report-page">
    <PageHeader title="Lead Analysis" subtitle="Every lead with its source, salesperson and status.">
      <template #actions>
        <ViewSwitcher :model-value="mode" :available-views="['list', 'grid']" @update:model-value="setMode" />
      </template>
    </PageHeader>

    <CrmReportFilters v-model="filters" :date="false" class="mb-3">
      <v-select v-model="status" :items="STATUS_ITEMS" label="Status" density="compact" hide-details clearable />
      <v-select v-model="priority" :items="PRIORITY_ITEMS" label="Priority" density="compact" hide-details clearable />
      <v-select v-model="source" :items="SOURCE_ITEMS" label="Source" density="compact" hide-details clearable />
      <SearchField v-model="search" class="wp-grow" placeholder="Search leads, contacts, email, phone…" @search="onSearch" />
    </CrmReportFilters>

    <p v-if="leads.error.value" class="wp-negative" role="alert">{{ leads.error.value }}</p>

    <template v-if="mode === 'grid'">
      <EmptyState
        v-if="!leads.loading.value && (leads.data.value?.data.length ?? 0) === 0"
        icon="mdi-account-filter-outline"
        title="No leads"
        description="No leads match the current filters."
      />
      <LeadCards v-else :leads="leads.data.value?.data ?? []" :loading="leads.loading.value" @open="openDetail" />
      <PaginationControl
        v-if="(leads.data.value?.meta.total ?? 0) > 0"
        class="mt-4"
        :total="leads.data.value?.meta.total ?? 0"
        :page="page"
        :limit="limit"
        :disabled="leads.loading.value"
        @update:page="onPage"
        @update:limit="onLimit"
      />
    </template>

    <DataTable
      v-else
      :columns="columns"
      :rows="leads.data.value?.data ?? []"
      :total="leads.data.value?.meta.total ?? 0"
      :page="page"
      :limit="limit"
      :loading="leads.loading.value"
      empty-icon="mdi-account-filter-outline"
      empty-title="No leads"
      empty-description="No leads match the current filters."
      @update:page="onPage"
      @update:limit="onLimit"
      @row-click="openDetail"
    >
      <template #cell:title="{ item }">
        <div class="wp-strong">{{ item.title }}</div>
        <div v-if="item.email || item.phone" class="wp-muted">{{ [item.email, item.phone].filter(Boolean).join(' · ') }}</div>
      </template>
      <template #cell:contactName="{ item }">{{ item.contactName || '—' }}</template>
      <template #cell:source="{ item }">{{ item.source || '—' }}</template>
      <template #cell:ownerName="{ item }">{{ item.ownerName || '—' }}</template>
      <template #cell:teamName="{ item }">{{ item.teamName || '—' }}</template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
      <template #cell:priority="{ item }"><ErpStatusChip :status="item.priority" /></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.status" /></template>
      <template #cell:createdAt="{ item }"><span class="wp-num wp-muted">{{ formatDate(item.createdAt) }}</span></template>
    </DataTable>
  </div>
</template>

<style scoped>
.report-page {
  padding: 20px var(--erp-page-pad);
}
</style>
