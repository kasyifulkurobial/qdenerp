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
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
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
  { key: 'DRAFT', label: 'Draft', tone: 'var(--erp-text-secondary)' },
  { key: 'SENT', label: 'Quotation sent', tone: 'var(--erp-status-info)' },
  { key: 'CANCELLED', label: 'Cancelled', tone: 'var(--erp-status-error)' },
];
const columnOf = (o: SalesOrderListItemDto) => o.status;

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

const isConfirmDialogOpen = ref(false);
const isCancelModalOpen = ref(false);
const selectedOrder = ref<SalesOrderListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('sales.create'));
const canUpdate = computed(() => authStore.hasPermission('sales.update'));
const canConfirm = computed(() => authStore.hasPermission('sales.confirm'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Customer', sortable: true },
  { key: 'quotationDate', label: 'Quotation date', width: '130px', sortable: true },
  { key: 'expirationDate', label: 'Expiration', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', width: '120px' },
];

const isOpen = (item: SalesOrderListItemDto) => item.status === 'DRAFT' || item.status === 'SENT';
const canMarkSent = (item: SalesOrderListItemDto) => canUpdate.value && item.status === 'DRAFT';
const canConfirmItem = (item: SalesOrderListItemDto) => canConfirm.value && isOpen(item);
const canCancelItem = (item: SalesOrderListItemDto) => canCancel.value && isOpen(item);
const hasMenu = (item: SalesOrderListItemDto) => canMarkSent(item) || canConfirmItem(item) || canCancelItem(item);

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
  await salesStore.fetchQuotations(buildQueryParams());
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

function openQuotationDetail(item: SalesOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: item.id,
    title: item.documentNumber,
    icon: 'mdi-file-document-outline',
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

function openEdit(item: SalesOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-edit',
    recordId: item.id,
    title: `Edit ${item.documentNumber}`,
    icon: 'mdi-file-edit-outline',
    path: `/sales/orders/${item.id}/edit`,
    closable: true,
  });
  router.push(`/sales/orders/${item.id}/edit`);
}

function promptConfirmOrder(item: SalesOrderListItemDto) {
  selectedOrder.value = item;
  isConfirmDialogOpen.value = true;
}

async function executeConfirmOrder() {
  if (!selectedOrder.value) return;
  try {
    await salesStore.confirmOrder(selectedOrder.value.id);
    isConfirmDialogOpen.value = false;
    selectedOrder.value = null;
    await loadData();
  } catch {
    // Handled in store
  }
}

function promptCancelOrder(item: SalesOrderListItemDto) {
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

async function executeMarkAsSent(item: SalesOrderListItemDto) {
  try {
    await salesStore.markAsSent(item.id);
    await loadData();
  } catch {
    // Handled in store
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Quotations" subtitle="Price offers to customers, before they are confirmed as sales orders.">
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
      :rows="salesStore.quotations"
      :loading="salesStore.isLoading"
      :total="salesStore.quotationsMeta.total"
      :page="salesStore.quotationsMeta.page"
      :limit="salesStore.quotationsMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-file-document-outline"
      :empty-title="searchQuery || activePreset !== 'all' ? 'No matching quotations' : 'No quotations yet'"
      :empty-description="searchQuery || activePreset !== 'all' ? 'Change the filter or search term.' : 'Create the first quotation to start selling.'"
      :empty-action-label="canCreate && !searchQuery && activePreset === 'all' ? 'New quotation' : undefined"
      @empty-action="navigateToNew"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openQuotationDetail"
    >
      <template #cell:documentNumber="{ value }">
        <span class="wp-code">{{ value }}</span>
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
      <template #cell:expirationDate="{ value }">{{ formatDate(value) }}</template>

      <template #cell:totalAmount="{ value }">
        <span class="wp-num wp-strong">{{ formatIdr(value) }}</span>
      </template>

      <template #cell:status="{ value }">
        <ErpStatusChip :status="value" />
      </template>

      <template #actions="{ item }">
        <div class="d-flex align-center ga-1">
          <v-tooltip v-if="canUpdate && isOpen(item)" text="Edit" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-pencil-outline" variant="text" size="small" aria-label="Edit" @click.stop="openEdit(item)" />
            </template>
          </v-tooltip>
          <v-menu v-if="hasMenu(item)" location="bottom end">
            <template #activator="{ props: menu }">
              <v-tooltip text="More actions" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="{ ...menu, ...tip }" icon="mdi-dots-vertical" variant="text" size="small" aria-label="More actions" @click.stop />
                </template>
              </v-tooltip>
            </template>
            <v-list density="compact">
              <v-list-item v-if="canMarkSent(item)" prepend-icon="mdi-send-outline" title="Mark as sent" @click="executeMarkAsSent(item)" />
              <v-list-item v-if="canConfirmItem(item)" prepend-icon="mdi-check-decagram-outline" title="Confirm" @click="promptConfirmOrder(item)" />
              <v-list-item v-if="canCancelItem(item)" prepend-icon="mdi-cancel" title="Cancel order" base-color="error" @click="promptCancelOrder(item)" />
            </v-list>
          </v-menu>
        </div>
      </template>
    </DataTable>

    <template v-else>
      <KanbanBoard :columns="kanbanColumns" :items="salesStore.quotations" :column-of="columnOf" disabled @open="openQuotationDetail">
        <template #card="{ item }">
          <div class="kcard" @click="openQuotationDetail(item)">
            <div class="kcard-row">
              <span class="wp-code">{{ item.documentNumber }}</span>
              <span class="wp-muted">{{ formatDate(item.quotationDate) }}</span>
            </div>
            <div class="kcard-customer">{{ item.customerName }}</div>
            <div v-if="item.opportunityTitle" class="kcard-sub">
              <v-icon icon="mdi-lightbulb-outline" size="13" class="mr-1 text-muted" />
              <span>{{ item.opportunityTitle }}</span>
            </div>
            <div class="kcard-row mt-1">
              <span v-if="item.expirationDate" class="wp-muted text-caption">Exp: {{ formatDate(item.expirationDate) }}</span>
              <span v-else class="wp-muted text-caption">No expiry</span>
              <span class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</span>
            </div>
          </div>
        </template>
      </KanbanBoard>
      <PaginationControl
        v-if="salesStore.quotationsMeta.total > 0"
        class="mt-2"
        :total="salesStore.quotationsMeta.total"
        :page="salesStore.quotationsMeta.page"
        :limit="salesStore.quotationsMeta.limit"
        :disabled="salesStore.isLoading"
        @update:page="handlePageChange"
        @update:limit="handleLimitChange"
      />
    </template>

    <ConfirmDialog
      v-model="isConfirmDialogOpen"
      title="Confirm this quotation?"
      :message="`${selectedOrder?.documentNumber ?? ''} becomes a sales order. Quantities and prices are locked once it is confirmed.`"
      confirm-text="Confirm"
      icon="mdi-check-decagram-outline"
      :loading="salesStore.isLoading"
      @confirm="executeConfirmOrder"
    />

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
