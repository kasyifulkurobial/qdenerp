<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { crmApiService, type CrmCustomerItem } from '@/features/crm/api/crm.service';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';

// Contacts that CRM works with (they have leads or opportunities). Opening one drills inside the CRM tab.
const open = useTabNavigation('crm');

const currentViewMode = ref<ViewMode>('list');
const searchQuery = ref('');
const sortBy = ref<'name' | 'opportunitiesCount' | 'expectedRevenue'>('name');
const sortOrder = ref<'asc' | 'desc'>('asc');
const currentPage = ref(1);
const pageSize = ref(20);

const rows = ref<CrmCustomerItem[]>([]);
const meta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });
const loading = ref(false);
const error = ref<string | null>(null);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Customer', sortable: true },
  { key: 'contact', label: 'Contact', width: '240px' },
  { key: 'city', label: 'City', width: '140px' },
  { key: 'leadsCount', label: 'Leads', width: '90px' },
  { key: 'opportunitiesCount', label: 'Opportunities', width: '130px', sortable: true },
  { key: 'wonCount', label: 'Won', width: '80px' },
  { key: 'expectedRevenue', label: 'Open revenue', width: '160px', sortable: true },
  { key: 'isActive', label: 'Status', width: '110px' },
];

// Table column keys that differ from the API sort keys
const SORT_KEYS: Record<string, 'name' | 'opportunitiesCount' | 'expectedRevenue'> = {
  name: 'name',
  opportunitiesCount: 'opportunitiesCount',
  expectedRevenue: 'expectedRevenue',
};

async function loadData() {
  loading.value = true;
  error.value = null;
  try {
    const res = await crmApiService.getCrmCustomers({
      search: searchQuery.value.trim() || undefined,
      sortBy: sortBy.value,
      sortOrder: sortOrder.value,
      page: currentPage.value,
      limit: pageSize.value,
    });
    rows.value = res.data;
    meta.value = res.meta;
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Customers could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(loadData);

function handleSearch() {
  currentPage.value = 1;
  loadData();
}

function handleSort(colKey: string) {
  const key = SORT_KEYS[colKey];
  if (!key) return;
  if (sortBy.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = key;
    sortOrder.value = key === 'name' ? 'asc' : 'desc';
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

function formatIdr(amount: number | null | undefined): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(amount || 0));
}

function openCustomer(item: CrmCustomerItem) {
  open(`/contacts/${item.id}`, item.name, 'mdi-card-account-phone-outline', 'contact-detail', item.id);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Customers" subtitle="Contacts you have leads or opportunities with, and what is open for each." />

    <div class="wp-toolbar mb-4">
      <SearchField v-model="searchQuery" placeholder="Search name, email or phone…" @search="handleSearch" />
      <v-spacer />
      <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'grid']" />
    </div>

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
      empty-icon="mdi-account-group-outline"
      :empty-title="searchQuery ? 'No matching customers' : 'No customers yet'"
      :empty-description="searchQuery ? 'Change the search term.' : 'Contacts appear here once they have a lead or an opportunity.'"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openCustomer"
    >
      <template #cell:name="{ item }">
        <div class="wp-strong">{{ item.name }}</div>
        <div class="wp-muted text-caption">{{ item.type === 'COMPANY' ? 'Company' : 'Person' }}</div>
      </template>
      <template #cell:contact="{ item }">
        <div v-if="item.email">{{ item.email }}</div>
        <div v-if="item.phone" class="wp-muted">{{ item.phone }}</div>
        <span v-if="!item.email && !item.phone" class="wp-muted">—</span>
      </template>
      <template #cell:city="{ item }">
        <span v-if="item.city">{{ item.city }}</span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:leadsCount="{ item }"><span class="wp-num">{{ item.leadsCount }}</span></template>
      <template #cell:opportunitiesCount="{ item }"><span class="wp-num">{{ item.opportunitiesCount }}</span></template>
      <template #cell:wonCount="{ item }"><span class="wp-num">{{ item.wonCount }}</span></template>
      <template #cell:expectedRevenue="{ item }"><span class="wp-num wp-strong">{{ formatIdr(item.openExpectedRevenue) }}</span></template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'archived'" /></template>
    </DataTable>

    <template v-else>
      <div v-if="rows.length" class="c-grid">
        <div v-for="item in rows" :key="item.id" class="c-card" tabindex="0" role="button" @click="openCustomer(item)" @keydown.enter="openCustomer(item)">
          <div class="c-card-top">
            <v-icon :icon="item.type === 'COMPANY' ? 'mdi-domain' : 'mdi-account-outline'" size="22" class="c-icon" />
            <span class="c-name" :title="item.name">{{ item.name }}</span>
            <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
          </div>
          <div class="wp-muted c-line" :title="item.email || item.phone || ''">{{ item.email || item.phone || 'No contact details' }}</div>
          <div v-if="item.city" class="wp-muted c-line">{{ item.city }}</div>
          <div class="c-card-bottom">
            <div>
              <div class="wp-num wp-strong">{{ formatIdr(item.openExpectedRevenue) }}</div>
              <div class="wp-muted text-caption">Open revenue</div>
            </div>
            <div class="wp-muted text-caption">
              {{ item.opportunitiesCount }} opp. · {{ item.leadsCount }} leads · {{ item.wonCount }} won
            </div>
          </div>
        </div>
      </div>
      <div v-else-if="!loading" class="wp-muted pa-6">
        {{ searchQuery ? 'No matching customers. Change the search term.' : 'No customers yet. Contacts appear here once they have a lead or an opportunity.' }}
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
.c-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
}

.c-card {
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

.c-card:hover,
.c-card:focus-visible {
  border-color: var(--erp-primary);
}

.c-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
  min-width: 0;
}

.c-icon {
  flex: none;
  color: var(--erp-primary);
}

.c-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-line {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-card-bottom {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--erp-border);
}
</style>
