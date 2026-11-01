<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';
import type { CrmQueryParams } from '@/features/crm/api/crm.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import OpportunityLostModal from './OpportunityLostModal.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');
// Kanban and list are two modes of the Pipeline menu: switching stays in this tab
const switchMode = useViewModeSwitch();

type FilterPreset = 'all' | 'won' | 'lost' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Active' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
  { id: 'archived', label: 'Archived' },
];

const PRIORITY_ITEMS = [
  { value: 'LOW', title: 'Low' },
  { value: 'MEDIUM', title: 'Medium' },
  { value: 'HIGH', title: 'High' },
  { value: 'URGENT', title: 'Urgent' },
];

const searchQuery = ref('');
const selectedStageId = ref<string | null>(null);
const selectedPriority = ref<string | null>(null);
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const isLostOpen = ref(false);
const oppForLost = ref<CrmRecordListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('crm.create'));
const canUpdate = computed(() => authStore.hasPermission('crm.update'));

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Opportunity', sortable: true },
  { key: 'stageName', label: 'Stage', width: '160px' },
  { key: 'expectedRevenue', label: 'Expected revenue', sortable: true, width: '160px' },
  { key: 'probability', label: 'Probability', width: '110px' },
  { key: 'expectedClosingDate', label: 'Expected closing', width: '140px' },
  { key: 'status', label: 'Status', width: '110px' },
];

const stageItems = computed(() => crmStore.stages.map((s) => ({ value: s.id, title: s.name })));

const STATUS_BY_PRESET: Record<FilterPreset, string> = { all: 'ACTIVE', won: 'WON', lost: 'LOST', archived: 'ARCHIVED' };

function buildQueryParams(): CrmQueryParams {
  return {
    search: searchQuery.value.trim() || undefined,
    stageId: selectedStageId.value || undefined,
    priority: selectedPriority.value || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
    status: STATUS_BY_PRESET[activePreset.value],
  };
}

async function loadData() {
  if (crmStore.stages.length === 0) await crmStore.fetchStages();
  await crmStore.fetchOpportunities(buildQueryParams());
}

onMounted(loadData);

watch([activePreset, selectedStageId, selectedPriority], () => {
  currentPage.value = 1;
  loadData();
});

function handleSearch(q: string) {
  searchQuery.value = q;
  currentPage.value = 1;
  loadData();
}

function handleSort(columnKey: string) {
  if (sortBy.value === columnKey) sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  else {
    sortBy.value = columnKey;
    sortOrder.value = 'asc';
  }
  loadData();
}

function handlePageChange(page: number) {
  currentPage.value = page;
  loadData();
}

function handleLimitChange(limit: number) {
  pageSize.value = limit;
  currentPage.value = 1;
  loadData();
}

function switchView(mode: ViewMode) {
  if (mode === 'kanban') switchMode('/crm/pipeline');
}

function openNew() {
  open('/crm/opportunities/new', 'New opportunity', 'mdi-plus-circle-outline', 'opportunity-new');
}

function openEdit(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}/edit`, `Edit ${opp.title}`, 'mdi-pencil-outline', 'opportunity-edit', opp.id);
}

function openDetail(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, opp.title, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}

function askLost(opp: CrmRecordListItemDto) {
  oppForLost.value = opp;
  isLostOpen.value = true;
}

async function markWon(opp: CrmRecordListItemDto) {
  await crmStore.markOpportunityWon(opp.id);
  loadData();
}

async function reopen(opp: CrmRecordListItemDto) {
  await crmStore.reopenOpportunity(opp.id);
  loadData();
}

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader title="Pipeline" subtitle="Sales deals from qualification to won or lost.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" variant="flat" prepend-icon="mdi-plus" class="text-none new-opportunity-btn" @click="openNew">New opportunity</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4">
      <template #append>
        <div class="wp-toolbar crm-toolbar">
          <v-select v-model="selectedStageId" :items="stageItems" label="Stage" density="compact" hide-details clearable />
          <v-select v-model="selectedPriority" :items="PRIORITY_ITEMS" label="Priority" density="compact" hide-details clearable />
          <SearchField v-model="searchQuery" class="wp-grow" placeholder="Search opportunities, customers, email, phone…" @search="handleSearch" />
          <ViewSwitcher model-value="list" @update:model-value="switchView" />
        </div>
      </template>
    </FilterToolbar>

    <DataTable
      :columns="columns"
      :rows="crmStore.opportunities"
      :total="crmStore.oppsMeta.total"
      :page="crmStore.oppsMeta.page"
      :limit="crmStore.oppsMeta.limit"
      :loading="crmStore.isLoading"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-handshake-outline"
      empty-title="No opportunities yet"
      empty-description="Create an opportunity or convert a qualified lead."
      :empty-action-label="canCreate && activePreset === 'all' && !searchQuery ? 'New opportunity' : undefined"
      @empty-action="openNew"
      @sort="handleSort"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @row-click="openDetail"
    >
      <template #cell:title="{ item }">
        <div class="wp-strong">{{ item.title }}</div>
        <div class="wp-muted">{{ item.contactName || 'No contact' }}</div>
      </template>
      <template #cell:stageName="{ item }">{{ item.stageName || '—' }}</template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
      <template #cell:probability="{ item }"><span class="wp-num">{{ item.probability }}%</span></template>
      <template #cell:expectedClosingDate="{ item }"><span class="wp-num">{{ formatDate(item.expectedClosingDate) }}</span></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.status" /></template>

      <template v-if="canUpdate" #actions="{ item }">
        <v-tooltip v-if="item.status === 'ACTIVE'" text="Mark as won" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-trophy-outline" size="small" variant="text" aria-label="Mark as won" @click="markWon(item)" />
          </template>
        </v-tooltip>
        <v-tooltip v-else-if="item.status === 'WON' || item.status === 'LOST'" text="Reopen" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-refresh" size="small" variant="text" aria-label="Reopen" @click="reopen(item)" />
          </template>
        </v-tooltip>
        <v-menu location="bottom end">
          <template #activator="{ props: menu }">
            <v-btn v-bind="menu" icon="mdi-dots-vertical" size="small" variant="text" aria-label="More actions" title="More actions" />
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-pencil-outline" title="Edit" @click="openEdit(item)" />
            <v-list-item v-if="item.status === 'ACTIVE'" prepend-icon="mdi-close-circle-outline" title="Mark as lost" @click="askLost(item)" />
          </v-list>
        </v-menu>
      </template>
    </DataTable>

    <OpportunityLostModal v-model="isLostOpen" :opportunity="oppForLost" @confirmed="loadData" />
  </div>
</template>

<style scoped>
.crm-page {
  padding: 20px var(--erp-page-pad);
}

.crm-toolbar {
  justify-content: flex-end;
}

.new-opportunity-btn {
  width: 170px !important;
  min-width: 170px !important;
  height: 40px !important;
  justify-content: center;
}

.crm-toolbar :deep(.view-switcher-group) {
  width: 170px;
}

/* One row on wide screens; the toolbar only wraps where it would overflow */
@media (min-width: 721px) {
  .crm-toolbar {
    flex-wrap: nowrap;
  }
}
</style>
