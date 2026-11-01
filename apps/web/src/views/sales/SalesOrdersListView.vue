<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CancelOrderModal from './CancelOrderModal.vue';

const route = useRoute();

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();
const { openContact } = useMasterDataNavigation();

const currentViewMode = ref<ViewMode>('list');

const kanbanColumns = [
  { key: 'TO_INVOICE', label: 'To invoice', tone: 'var(--erp-status-warning)' },
  { key: 'NOTHING', label: 'Nothing to invoice', tone: 'var(--erp-text-secondary)' },
  { key: 'INVOICED', label: 'Invoiced', tone: 'var(--erp-status-success)' },
  { key: 'CANCELLED', label: 'Cancelled', tone: 'var(--erp-status-error)' },
];
const columnOf = (o: SalesOrderListItemDto) => (o.status === 'CANCELLED' ? 'CANCELLED' : (o.invoiceStatus || 'NOTHING'));

type FilterPreset = 'all' | 'CONFIRMED' | 'CANCELLED';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'CONFIRMED', label: 'Confirmed' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const searchQuery = ref('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const isCancelModalOpen = ref(false);
const selectedOrder = ref<SalesOrderListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('sales.create'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Customer', sortable: true },
  { key: 'quotationDate', label: 'Quotation date', width: '130px', sortable: true },
  { key: 'confirmedAt', label: 'Confirmed', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
  { key: 'invoiceStatus', label: 'Invoice Status', width: '140px' },
  { key: 'status', label: 'Status', width: '130px' },
];

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };
  if (activePreset.value !== 'all') params.status = activePreset.value;
  // Opened from a related record (e.g. an opportunity's smart button): only its documents
  for (const key of ['opportunityId', 'customerId'] as const) if (typeof route.query[key] === 'string') params[key] = route.query[key];
  return params;
}

async function loadData() {
  await salesStore.fetchOrders(buildQueryParams());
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

function openOrderDetail(item: SalesOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: item.id,
    title: item.documentNumber,
    icon: 'mdi-clipboard-list-outline',
    path: `/sales/orders/${item.id}`,
    closable: true,
  });
  router.push(`/sales/orders/${item.id}`);
}

function navigateToNew() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotation-new',
    title: 'New quotation',
    icon: 'mdi-plus-circle-outline',
    path: '/sales/quotations/new',
    closable: true,
  });
  router.push('/sales/quotations/new');
}

function promptCancel(item: SalesOrderListItemDto) {
  selectedOrder.value = item;
  isCancelModalOpen.value = true;
}

async function executeCancelOrder(reason: string) {
  if (!selectedOrder.value) return;
  try {
    await salesStore.cancelOrder(selectedOrder.value.id, reason);
    isCancelModalOpen.value = false;
    selectedOrder.value = null;
    await loadData();
  } catch {
    // Handled in store
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Sales Orders" subtitle="Quotations the customer has confirmed. Orders are the basis for deliveries and invoices.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="navigateToNew">New quotation</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="handlePresetChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Search number or customer…" @search="handleSearch" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </template>
    </FilterToolbar>

    <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="salesStore.orders"
      :loading="salesStore.isLoading"
      :total="salesStore.ordersMeta.total"
      :page="salesStore.ordersMeta.page"
      :limit="salesStore.ordersMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-clipboard-list-outline"
      :empty-title="searchQuery || activePreset !== 'all' ? 'No matching sales orders' : 'No sales orders yet'"
      :empty-description="searchQuery || activePreset !== 'all' ? 'Change the filter or search term.' : 'Orders appear here once a quotation is confirmed.'"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openOrderDetail"
    >
      <template #cell:documentNumber="{ item, value }">
        <div class="d-flex align-center gap-1">
          <span class="wp-code">{{ value }}</span>
          <v-icon v-if="item.isLocked" icon="mdi-lock" size="14" color="grey" title="Locked order" />
        </div>
      </template>

      <template #cell:customerName="{ item, value }">
        <div>
          <button
            v-if="item.customerId"
            type="button"
            class="link-btn"
            @click.stop="openContact(item.customerId, value)"
          >
            {{ value }}
          </button>
          <span v-else>{{ value }}</span>
        </div>
        <div v-if="item.opportunityTitle" class="wp-muted">Opportunity: {{ item.opportunityTitle }}</div>
      </template>

      <template #cell:quotationDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:confirmedAt="{ value }">{{ formatDate(value) }}</template>

      <template #cell:totalAmount="{ value }">
        <span class="wp-num wp-strong">{{ formatIdr(value) }}</span>
      </template>

      <template #cell:invoiceStatus="{ item }">
        <v-chip v-if="item.invoiceStatus === 'TO_INVOICE'" size="small" color="warning" variant="flat" prepend-icon="mdi-receipt-text-outline">
          To Invoice
        </v-chip>
        <v-chip v-else-if="item.invoiceStatus === 'INVOICED'" size="small" color="success" variant="flat" prepend-icon="mdi-check-circle-outline">
          Invoiced
        </v-chip>
        <v-chip v-else-if="item.invoiceStatus === 'UPSELLING'" size="small" color="info" variant="flat">
          Upselling
        </v-chip>
        <span v-else class="text-caption text-muted">Nothing</span>
      </template>

      <template #cell:status="{ value }">
        <ErpStatusChip :status="value" />
      </template>

      <template #actions="{ item }">
        <v-tooltip v-if="canCancel && item.status === 'CONFIRMED'" text="Cancel order" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-cancel" variant="text" size="small" color="error" aria-label="Cancel order" @click.stop="promptCancel(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <template v-else>
      <KanbanBoard :columns="kanbanColumns" :items="salesStore.orders" :column-of="columnOf" disabled @open="openOrderDetail">
        <template #card="{ item }">
          <div class="kcard" @click="openOrderDetail(item)">
            <div class="kcard-row">
              <div class="d-flex align-center gap-1">
                <span class="wp-code">{{ item.documentNumber }}</span>
                <v-icon v-if="item.isLocked" icon="mdi-lock" size="13" color="grey" title="Locked order" />
              </div>
              <span class="wp-muted">{{ formatDate(item.quotationDate) }}</span>
            </div>
            <div class="kcard-customer">{{ item.customerName }}</div>
            <div v-if="item.opportunityTitle" class="kcard-sub">
              <v-icon icon="mdi-lightbulb-outline" size="13" class="mr-1 text-muted" />
              <span>{{ item.opportunityTitle }}</span>
            </div>
            <div class="kcard-row mt-1">
              <v-chip v-if="item.invoiceStatus === 'TO_INVOICE'" size="x-small" color="warning" variant="flat">To Invoice</v-chip>
              <v-chip v-else-if="item.invoiceStatus === 'INVOICED'" size="x-small" color="success" variant="flat">Invoiced</v-chip>
              <v-chip v-else-if="item.invoiceStatus === 'UPSELLING'" size="x-small" color="info" variant="flat">Upselling</v-chip>
              <span v-else class="wp-muted text-caption">No invoice</span>
              <span class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</span>
            </div>
          </div>
        </template>
      </KanbanBoard>
      <PaginationControl
        v-if="salesStore.ordersMeta.total > 0"
        class="mt-2"
        :total="salesStore.ordersMeta.total"
        :page="salesStore.ordersMeta.page"
        :limit="salesStore.ordersMeta.limit"
        :disabled="salesStore.isLoading"
        @update:page="handlePageChange"
        @update:limit="handleLimitChange"
      />
    </template>

    <CancelOrderModal
      v-model="isCancelModalOpen"
      :document-number="selectedOrder?.documentNumber"
      :loading="salesStore.isLoading"
      @confirm="executeCancelOrder"
    />
  </div>
</template>

<style scoped>
.kcard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
}

.kcard-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 4px 8px;
}

.kcard-customer {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kcard-sub {
  font-size: 11px;
  color: var(--erp-text-secondary);
  display: flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
