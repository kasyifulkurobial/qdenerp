<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';
import type { CrmQueryParams } from '@/features/crm/api/crm.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConvertLeadModal from './ConvertLeadModal.vue';
import LeadCards from './LeadCards.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');
const route = useRoute();
const switchMode = useViewModeSwitch();

// View mode lives in the query (?view=grid) and switches inside the active tab.
const viewMode = computed<ViewMode>(() => (route.query.view === 'grid' ? 'grid' : 'list'));
function onViewChange(mode: ViewMode) {
  switchMode(mode === 'grid' ? `${route.path}?view=grid` : route.path);
}

type FilterPreset = 'all' | 'high_priority' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Active' },
  { id: 'high_priority', label: 'High priority' },
  { id: 'archived', label: 'Archived' },
];

const PRIORITY_ITEMS = [
  { value: 'LOW', title: 'Low' },
  { value: 'MEDIUM', title: 'Medium' },
  { value: 'HIGH', title: 'High' },
  { value: 'URGENT', title: 'Urgent' },
];
const SOURCE_ITEMS = ['Website', 'Referral', 'Exhibition', 'Cold Call', 'Social Media'];

const searchQuery = ref('');
const selectedPriority = ref<string | null>(null);
const selectedSource = ref<string | null>(null);
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const isConvertOpen = ref(false);
const leadToConvert = ref<CrmRecordListItemDto | null>(null);
const isArchiveOpen = ref(false);
const leadToArchive = ref<CrmRecordListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('crm.create'));
const canUpdate = computed(() => authStore.hasPermission('crm.update'));
const canArchive = computed(() => authStore.hasPermission('crm.archive'));

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Lead', sortable: true },
  { key: 'contactName', label: 'Contact', width: '200px' },
  { key: 'source', label: 'Source', width: '130px' },
  { key: 'expectedRevenue', label: 'Expected revenue', sortable: true, width: '160px' },
  { key: 'priority', label: 'Priority', width: '110px' },
  { key: 'createdAt', label: 'Created', width: '120px' },
];

function buildQueryParams() {
  const params: CrmQueryParams = {
    search: searchQuery.value.trim() || undefined,
    priority: selectedPriority.value || undefined,
    source: selectedSource.value || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };
  if (activePreset.value === 'high_priority') {
    params.priority = 'HIGH';
    params.status = 'ACTIVE';
  } else {
    params.status = activePreset.value === 'archived' ? 'ARCHIVED' : 'ACTIVE';
  }
  return params;
}

async function loadData() {
  await crmStore.fetchLeads(buildQueryParams());
}

onMounted(loadData);

watch([activePreset, selectedPriority, selectedSource], () => {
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

function openNew() {
  open('/crm/leads/new', 'New lead', 'mdi-account-plus-outline', 'lead-new');
}

function openEdit(lead: CrmRecordListItemDto) {
  open(`/crm/leads/${lead.id}/edit`, `Edit ${lead.title}`, 'mdi-account-edit-outline', 'lead-edit', lead.id);
}

function openDetail(lead: CrmRecordListItemDto) {
  open(`/crm/leads/${lead.id}`, lead.title, 'mdi-account-filter-outline', 'lead-detail', lead.id);
}

function askConvert(lead: CrmRecordListItemDto) {
  leadToConvert.value = lead;
  isConvertOpen.value = true;
}

function askArchive(lead: CrmRecordListItemDto) {
  leadToArchive.value = lead;
  isArchiveOpen.value = true;
}

async function confirmArchive() {
  if (!leadToArchive.value) return;
  await crmStore.archiveLead(leadToArchive.value.id);
  isArchiveOpen.value = false;
  leadToArchive.value = null;
  loadData();
}

const canConvertRow = (lead: CrmRecordListItemDto) => canUpdate.value && lead.status !== 'ARCHIVED';
const canArchiveRow = (lead: CrmRecordListItemDto) => canArchive.value && lead.status !== 'ARCHIVED';

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader title="Leads" subtitle="Potential customers to qualify before converting them to opportunities.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">New lead</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4">
      <template #append>
        <div class="wp-toolbar crm-toolbar">
          <v-select
            v-model="selectedPriority"
            :items="PRIORITY_ITEMS"
            label="Priority"
            density="compact"
            hide-details
            clearable
            :disabled="activePreset === 'high_priority'"
          />
          <v-select v-model="selectedSource" :items="SOURCE_ITEMS" label="Source" density="compact" hide-details clearable />
          <SearchField v-model="searchQuery" class="wp-grow" placeholder="Search leads, contacts…" @search="handleSearch" />
          <ViewSwitcher :model-value="viewMode" :available-views="['list', 'grid']" @update:model-value="onViewChange" />
        </div>
      </template>
    </FilterToolbar>

    <template v-if="viewMode === 'grid'">
      <EmptyState
        v-if="!crmStore.isLoading && crmStore.leads.length === 0"
        icon="mdi-account-filter-outline"
        :title="activePreset === 'archived' ? 'No archived leads' : 'No leads yet'"
        description="Leads that match the filter appear here."
        :action-label="canCreate && activePreset === 'all' && !searchQuery ? 'New lead' : undefined"
        @action="openNew"
      />
      <LeadCards
        v-else
        :leads="crmStore.leads"
        :loading="crmStore.isLoading"
        :can-convert="canConvertRow"
        :can-edit="canUpdate"
        :can-archive="canArchiveRow"
        @open="openDetail"
        @convert="askConvert"
        @edit="openEdit"
        @archive="askArchive"
      />
      <PaginationControl
        v-if="crmStore.leadsMeta.total > 0"
        class="mt-4"
        :total="crmStore.leadsMeta.total"
        :page="crmStore.leadsMeta.page"
        :limit="crmStore.leadsMeta.limit"
        :disabled="crmStore.isLoading"
        @update:page="handlePageChange"
        @update:limit="handleLimitChange"
      />
    </template>

    <DataTable
      v-else
      :columns="columns"
      :rows="crmStore.leads"
      :total="crmStore.leadsMeta.total"
      :page="crmStore.leadsMeta.page"
      :limit="crmStore.leadsMeta.limit"
      :loading="crmStore.isLoading"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-account-filter-outline"
      :empty-title="activePreset === 'archived' ? 'No archived leads' : 'No leads yet'"
      empty-description="Leads that match the filter appear here."
      :empty-action-label="canCreate && activePreset === 'all' && !searchQuery ? 'New lead' : undefined"
      @empty-action="openNew"
      @sort="handleSort"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @row-click="openDetail"
    >
      <template #cell:title="{ item }">
        <div class="wp-strong">{{ item.title }}</div>
        <div v-if="item.email || item.phone" class="wp-muted">{{ [item.email, item.phone].filter(Boolean).join(' · ') }}</div>
      </template>
      <template #cell:contactName="{ item }">{{ item.contactName || '—' }}</template>
      <template #cell:source="{ item }">{{ item.source || '—' }}</template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
      <template #cell:priority="{ item }"><ErpStatusChip :status="item.priority" /></template>
      <template #cell:createdAt="{ item }"><span class="wp-num wp-muted">{{ formatDate(item.createdAt) }}</span></template>

      <template v-if="canUpdate || canArchive" #actions="{ item }">
        <v-tooltip v-if="canConvertRow(item)" text="Convert to opportunity" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-transit-connection-variant" size="small" variant="text" aria-label="Convert to opportunity" @click="askConvert(item)" />
          </template>
        </v-tooltip>
        <v-menu v-if="canUpdate || canArchiveRow(item)" location="bottom end">
          <template #activator="{ props: menu }">
            <v-btn v-bind="menu" icon="mdi-dots-vertical" size="small" variant="text" aria-label="More actions" title="More actions" />
          </template>
          <v-list density="compact">
            <v-list-item v-if="canUpdate" prepend-icon="mdi-pencil-outline" title="Edit" @click="openEdit(item)" />
            <v-list-item v-if="canArchiveRow(item)" prepend-icon="mdi-archive-outline" title="Archive" @click="askArchive(item)" />
          </v-list>
        </v-menu>
      </template>
    </DataTable>

    <ConvertLeadModal v-model="isConvertOpen" :lead="leadToConvert" @converted="loadData" />

    <ConfirmDialog
      v-model="isArchiveOpen"
      title="Archive lead?"
      :message="`The lead '${leadToArchive?.title}' will be hidden from the active list. You can still find it under the Archived filter.`"
      confirm-text="Archive"
      color="secondary"
      @confirm="confirmArchive"
    />
  </div>
</template>

<style scoped>
.crm-page {
  padding: 20px var(--erp-page-pad);
}

.crm-toolbar {
  justify-content: flex-end;
}

/* One row on wide screens; the toolbar only wraps where it would overflow */
@media (min-width: 721px) {
  .crm-toolbar {
    flex-wrap: nowrap;
  }
}
</style>
