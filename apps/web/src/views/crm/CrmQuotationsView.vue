<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { salesApiService, type SalesQueryParams } from '@/features/sales/api/sales.service';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';

// Quotations made from CRM opportunities. Everything opens inside the current tab, so the app stays CRM.
const route = useRoute();
const open = useTabNavigation('crm');

const currentViewMode = ref<ViewMode>('list');

type FilterPreset = 'all' | 'DRAFT' | 'SENT';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'SENT', label: 'Sent' },
];

const searchQuery = ref('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const rows = ref<SalesOrderListItemDto[]>([]);
const meta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });
const loading = ref(false);
const error = ref<string | null>(null);

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Customer', sortable: true },
  { key: 'opportunityTitle', label: 'Opportunity' },
  { key: 'quotationDate', label: 'Quotation date', width: '130px', sortable: true },
  { key: 'expirationDate', label: 'Expiration', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', width: '120px' },
];

const isFiltered = computed(() => !!searchQuery.value || activePreset.value !== 'all' || typeof route.query.opportunityId === 'string');

function buildQueryParams(): SalesQueryParams {
  const params: SalesQueryParams = {
    fromOpportunity: true,
    search: searchQuery.value.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };
  if (activePreset.value !== 'all') params.status = activePreset.value;
  if (typeof route.query.opportunityId === 'string') params.opportunityId = route.query.opportunityId;
  return params;
}

async function loadData() {
  loading.value = true;
  error.value = null;
  try {
    const res = await salesApiService.getQuotations(buildQueryParams());
    rows.value = res.data;
    meta.value = res.meta;
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Quotations could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(loadData);

function handlePresetChange() {
  currentPage.value = 1;
  loadData();
}

function handleSearch() {
  currentPage.value = 1;
  loadData();
}

function handleSort(colKey: string) {
  if (sortBy.value === colKey) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = colKey;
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

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

function openQuotation(item: SalesOrderListItemDto) {
  open(`/sales/orders/${item.id}`, item.documentNumber, 'mdi-file-document-outline', 'order-detail', item.id);
}

function openOpportunity(item: SalesOrderListItemDto) {
  if (!item.opportunityId) return;
  open(`/crm/opportunities/${item.opportunityId}`, item.opportunityTitle || 'Opportunity', 'mdi-handshake-outline', 'opportunity-detail', item.opportunityId);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="My Quotations" subtitle="Quotations made from your opportunities. Create new ones from an opportunity." />

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="handlePresetChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Search number or customer…" @search="handleSearch" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'grid']" />
      </template>
    </FilterToolbar>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
      {{ error }}
      <template #append>
        <v-btn variant="text" size="small" class="text-none" @click="loadData">Try again</v-btn>
      </template>
    </v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="rows"
      :loading="loading"
      :total="meta.total"
      :page="meta.page"
      :limit="meta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-file-document-outline"
      :empty-title="isFiltered ? 'No matching quotations' : 'No quotations yet'"
      :empty-description="isFiltered ? 'Change the filter or search term.' : 'Open an opportunity and create a quotation from it.'"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openQuotation"
    >
      <template #cell:documentNumber="{ value }">
        <span class="wp-code">{{ value }}</span>
      </template>
      <template #cell:opportunityTitle="{ item }">
        <button v-if="item.opportunityId" type="button" class="link-btn" @click.stop="openOpportunity(item)">
          {{ item.opportunityTitle || 'Opportunity' }}
        </button>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:quotationDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:expirationDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:totalAmount="{ value }">
        <span class="wp-num wp-strong">{{ formatIdr(value) }}</span>
      </template>
      <template #cell:status="{ value }">
        <ErpStatusChip :status="value" />
      </template>
    </DataTable>

    <template v-else>
      <div v-if="rows.length" class="q-grid">
        <div v-for="item in rows" :key="item.id" class="q-card" tabindex="0" role="button" @click="openQuotation(item)" @keydown.enter="openQuotation(item)">
          <div class="q-card-top">
            <span class="wp-code">{{ item.documentNumber }}</span>
            <v-spacer />
            <ErpStatusChip :status="item.status" />
          </div>
          <div class="q-customer" :title="item.customerName">{{ item.customerName }}</div>
          <div v-if="item.opportunityTitle" class="q-opp wp-muted" :title="item.opportunityTitle">
            <v-icon icon="mdi-handshake-outline" size="14" class="mr-1" />
            <span>{{ item.opportunityTitle }}</span>
          </div>
          <div class="q-card-bottom">
            <span class="wp-muted text-caption">{{ formatDate(item.quotationDate) }}</span>
            <span class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</span>
          </div>
        </div>
      </div>
      <div v-else-if="!loading" class="wp-muted pa-6">
        {{ isFiltered ? 'No matching quotations. Change the filter or search term.' : 'No quotations yet. Open an opportunity and create a quotation from it.' }}
      </div>
      <PaginationControl
        v-if="meta.total > 0"
        class="mt-4"
        :total="meta.total"
        :page="meta.page"
        :limit="meta.limit"
        :disabled="loading"
        @update:page="handlePageChange"
        @update:limit="handleLimitChange"
      />
    </template>
  </div>
</template>

<style scoped>
.q-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
}

.q-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px;
  min-width: 0;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
}

.q-card:hover,
.q-card:focus-visible {
  border-color: var(--erp-primary);
}

.q-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.q-customer {
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.q-opp {
  display: flex;
  align-items: center;
  font-size: 12px;
  min-width: 0;
}

.q-opp span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.q-card-bottom {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--erp-border);
}
</style>
