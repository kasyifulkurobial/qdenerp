<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PurchaseOrderListItemDto, PurchaseOrderStatus, PurchaseBulkAction, PurchaseBulkActionResultDto } from '@nusa-erp/core-manifest';
import { usePurchaseStore } from '@/stores/purchase';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import CancelPurchaseOrderModal from './CancelPurchaseOrderModal.vue';

const route = useRoute();
const purchaseStore = usePurchaseStore();
const open = useTabNavigation('purchase');
const { openContact } = useMasterDataNavigation();
const authStore = useAuthStore();

const currentViewMode = ref<ViewMode>('list');

type FilterPreset = 'all' | 'rfq' | 'orders' | 'toReceive' | 'toBill' | 'DRAFT' | 'RFQ_SENT' | 'TO_APPROVE' | 'CONFIRMED' | 'CANCELLED';
const presetFromRoute = (): FilterPreset => (route.path.includes('/rfqs') ? 'rfq' : route.path.includes('/orders') ? 'orders' : 'all');
const activePreset = ref<FilterPreset>(presetFromRoute());

// "Purchase order" is the confirmed status; a separate "Confirmed" option would run the same query
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'rfq', label: 'RFQ' },
  { id: 'TO_APPROVE', label: 'To approve' },
  { id: 'orders', label: 'Purchase order' },
  { id: 'toReceive', label: 'To receive' },
  { id: 'toBill', label: 'To bill' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const searchQuery = ref('');
// Smart buttons elsewhere (vendor contact) open this list filtered to one vendor: /purchase/orders?vendorId=…
const vendorIdFilter = computed(() => (typeof route.query.vendorId === 'string' && route.query.vendorId) || undefined);
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const isCancelModalOpen = ref(false);
const selectedOrder = ref<PurchaseOrderListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canCancel = computed(() => authStore.hasPermission('purchase.cancel'));
const canSend = computed(() => authStore.hasPermission('purchase.update'));
const canConfirm = computed(() => authStore.hasPermission('purchase.confirm'));
const canApprove = computed(() => authStore.hasPermission('purchase.approve'));

// Mass actions (Odoo list "Actions"): checked rows, per-order result summary
const selectedIds = ref<string[]>([]);
const bulkBusy = ref(false);
const bulkResult = ref<PurchaseBulkActionResultDto | null>(null);
const isBulkCancelOpen = ref(false);
const bulkCancelReason = ref('');

const bulkActions = computed(() =>
  [
    { id: 'send' as const, label: 'Mark as sent', icon: 'mdi-send-outline', show: canSend.value },
    { id: 'confirm' as const, label: 'Confirm', icon: 'mdi-check-decagram-outline', show: canConfirm.value },
    { id: 'approve' as const, label: 'Approve', icon: 'mdi-shield-check-outline', show: canApprove.value },
    { id: 'cancel' as const, label: 'Cancel', icon: 'mdi-cancel', show: canCancel.value },
  ].filter((a) => a.show),
);

async function runBulk(action: PurchaseBulkAction, reason?: string) {
  bulkBusy.value = true;
  try {
    bulkResult.value = await purchaseApiService.bulkAction(action, selectedIds.value, reason);
    selectedIds.value = bulkResult.value.failed.map((f) => f.id).filter(Boolean);
    await loadData();
  } catch (e: any) {
    bulkResult.value = { action, succeeded: [], failed: [{ id: '', documentNumber: null, message: e?.message || 'The action failed' }] };
  } finally {
    bulkBusy.value = false;
  }
}

function onBulkAction(action: PurchaseBulkAction) {
  bulkResult.value = null;
  if (action === 'cancel') {
    bulkCancelReason.value = '';
    isBulkCancelOpen.value = true;
    return;
  }
  runBulk(action);
}

async function confirmBulkCancel() {
  if (bulkCancelReason.value.trim().length < 3) return;
  isBulkCancelOpen.value = false;
  await runBulk('cancel', bulkCancelReason.value.trim());
}

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', sortable: true, width: '160px' },
  { key: 'vendorName', label: 'Vendor', sortable: true },
  { key: 'vendorReference', label: 'Vendor reference', width: '140px' },
  { key: 'orderDate', label: 'Date', width: '130px', sortable: true },
  { key: 'expectedArrivalDate', label: 'Expected arrival', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
  { key: 'receiptStatus', label: 'Receipt', width: '130px' },
  { key: 'invoiceStatus', label: 'Billing', width: '130px' },
  { key: 'status', label: 'Status', width: '150px' },
];

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    vendorId: vendorIdFilter.value,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  if (activePreset.value === 'rfq') {
    params.isRfq = true;
  } else if (activePreset.value === 'orders') {
    params.status = 'CONFIRMED';
  } else if (activePreset.value === 'toReceive') {
    params.status = 'CONFIRMED';
    params.receiptStatus = 'PENDING,PARTIAL';
  } else if (activePreset.value === 'toBill') {
    params.status = 'CONFIRMED';
    params.invoiceStatus = 'TO_INVOICE';
  } else if (activePreset.value !== 'all') {
    params.status = activePreset.value;
  }

  return params;
}

const pageTitle = computed(() =>
  activePreset.value === 'rfq' ? 'Requests for Quotation' : activePreset.value === 'orders' ? 'Purchase Orders' : 'Purchase Documents',
);

async function loadData() {
  await purchaseStore.fetchOrders(buildQueryParams());
}

onMounted(loadData);

// /purchase/rfqs and /purchase/orders share this view; following the menu between them switches the filter
watch(
  () => route.path,
  (path, old) => {
    if (path === old || !/^\/purchase\/(rfqs|orders)\/?$/.test(path)) return;
    activePreset.value = presetFromRoute();
    currentPage.value = 1;
    loadData();
  },
);

// The same list reached again with another vendor filter (smart button of a different vendor)
watch(vendorIdFilter, (v, old) => {
  if (v === old || !/^\/purchase\/(rfqs|orders)\/?$/.test(route.path)) return;
  currentPage.value = 1;
  loadData();
});

function handlePresetChange() {
  currentPage.value = 1;
  loadData();
}

function handleSearch() {
  currentPage.value = 1;
  loadData();
}

function onSort(columnKey: string) {
  if (sortBy.value === columnKey) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = columnKey;
    sortOrder.value = 'asc';
  }
  currentPage.value = 1;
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

function formatMoney(amount: string | number | undefined | null, currencyCode = 'IDR'): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  const curr = (currencyCode || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: curr, maximumFractionDigits: curr === 'IDR' ? 0 : 2 }).format(num);
  } catch {
    return `${curr} ${num.toLocaleString('id-ID')}`;
  }
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getStatusLabel(status: PurchaseOrderStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Purchase order';
    case 'RFQ_SENT':
      return 'RFQ sent';
    case 'TO_APPROVE':
      return 'To approve';
    case 'CANCELLED':
      return 'Cancelled';
    case 'DRAFT':
    default:
      return 'Draft RFQ';
  }
}

function openDetail(item: PurchaseOrderListItemDto) {
  open(`/purchase/orders/${item.id}`, item.documentNumber, 'mdi-file-document-outline', 'order-detail', item.id);
}

function openCreateForm() {
  open('/purchase/orders/new', 'New RFQ', 'mdi-plus-box', 'order-new');
}

function openCancelDialog(item: PurchaseOrderListItemDto) {
  selectedOrder.value = item;
  isCancelModalOpen.value = true;
}

async function handleConfirmCancel(reason: string) {
  if (!selectedOrder.value) return;
  try {
    await purchaseStore.cancelOrder(selectedOrder.value.id, reason);
    isCancelModalOpen.value = false;
    selectedOrder.value = null;
    await loadData();
  } catch {
    // Error handled in store
  }
}

// Kanban columns by status (the current page of results); read-only, status changes happen on the document
const kanbanColumns = [
  { key: 'DRAFT', label: 'Draft RFQ', tone: 'var(--erp-text-secondary)' },
  { key: 'RFQ_SENT', label: 'RFQ sent', tone: 'var(--erp-status-info)' },
  { key: 'TO_APPROVE', label: 'To approve', tone: 'var(--erp-status-warning)' },
  { key: 'CONFIRMED', label: 'Purchase order', tone: 'var(--erp-status-success)' },
  { key: 'CANCELLED', label: 'Cancelled', tone: 'var(--erp-status-error)' },
];
const columnOf = (o: PurchaseOrderListItemDto) => o.status;

const hasFilter = computed(() => Boolean(searchQuery.value) || Boolean(vendorIdFilter.value) || activePreset.value !== 'all');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="pageTitle" subtitle="Requests for quotation sent to vendors and confirmed purchase orders.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openCreateForm">New RFQ</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="handlePresetChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Search PO, vendor, ref…" @search="handleSearch" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </template>
    </FilterToolbar>

    <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>

    <div v-if="selectedIds.length" class="bulk-bar mb-3" role="toolbar" aria-label="Mass actions">
      <span class="bulk-count">{{ selectedIds.length }} selected</span>
      <v-btn
        v-for="a in bulkActions"
        :key="a.id"
        size="small"
        variant="tonal"
        class="text-none"
        :prepend-icon="a.icon"
        :loading="bulkBusy"
        @click="onBulkAction(a.id)"
      >
        {{ a.label }}
      </v-btn>
      <v-btn size="small" variant="text" class="text-none" @click="selectedIds = []">Clear</v-btn>
    </div>

    <v-alert
      v-if="bulkResult"
      :type="bulkResult.failed.length ? (bulkResult.succeeded.length ? 'warning' : 'error') : 'success'"
      variant="tonal"
      density="compact"
      closable
      class="mb-3"
      @click:close="bulkResult = null"
    >
      <div>{{ bulkResult.succeeded.length }} done<span v-if="bulkResult.failed.length">, {{ bulkResult.failed.length }} skipped</span>.</div>
      <ul v-if="bulkResult.failed.length" class="bulk-failures">
        <li v-for="(f, i) in bulkResult.failed" :key="i">{{ f.documentNumber || f.id || 'Request' }}: {{ f.message }}</li>
      </ul>
    </v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      v-model:selected="selectedIds"
      selectable
      :rows="purchaseStore.orders"
      :columns="columns"
      :loading="purchaseStore.isLoading"
      :total="purchaseStore.ordersMeta.total"
      :page="currentPage"
      :limit="pageSize"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-cart-outline"
      :empty-title="hasFilter ? 'No matching documents' : 'No purchase documents yet'"
      :empty-description="hasFilter ? 'Change the filter or search term.' : 'Create an RFQ to request prices from a vendor.'"
      :empty-action-label="canCreate && !hasFilter ? 'New RFQ' : undefined"
      @empty-action="openCreateForm"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="onSort"
      @row-click="openDetail"
    >
      <template #cell:documentNumber="{ item }">
        <span class="wp-code">{{ item.documentNumber }}</span>
      </template>
      <template #cell:vendorName="{ item }">
        <button
          v-if="item.vendorId"
          type="button"
          class="link-btn"
          @click.stop="openContact(item.vendorId, item.vendorName)"
        >
          {{ item.vendorName }}
        </button>
        <span v-else>{{ item.vendorName }}</span>
      </template>
      <template #cell:orderDate="{ item }">{{ formatDate(item.orderDate) }}</template>
      <template #cell:expectedArrivalDate="{ item }">{{ formatDate(item.expectedArrivalDate) }}</template>
      <template #cell:totalAmount="{ item }">
        <span class="wp-num wp-strong">{{ formatMoney(item.totalAmount, item.currencyCode) }}</span>
      </template>
      <template #cell:receiptStatus="{ item }">
        <v-chip v-if="item.receiptStatus === 'PENDING'" size="small" color="warning" variant="flat" prepend-icon="mdi-truck-delivery-outline">Waiting</v-chip>
        <v-chip v-else-if="item.receiptStatus === 'PARTIAL'" size="small" color="info" variant="flat" prepend-icon="mdi-package-variant">Partially received</v-chip>
        <v-chip v-else-if="item.receiptStatus === 'FULL'" size="small" color="success" variant="flat" prepend-icon="mdi-check-circle-outline">Received</v-chip>
        <span v-else class="text-caption text-muted">-</span>
      </template>
      <template #cell:invoiceStatus="{ item }">
        <v-chip v-if="item.invoiceStatus === 'TO_INVOICE'" size="small" color="warning" variant="flat" prepend-icon="mdi-receipt-text-outline">To bill</v-chip>
        <v-chip v-else-if="item.invoiceStatus === 'INVOICED'" size="small" color="success" variant="flat" prepend-icon="mdi-check-circle-outline">Billed</v-chip>
        <span v-else class="text-caption text-muted">-</span>
      </template>
      <template #cell:status="{ item }">
        <span class="d-inline-flex align-center ga-1">
          <ErpStatusChip :status="item.status" :label="getStatusLabel(item.status)" />
          <v-icon v-if="item.isLocked" icon="mdi-lock-outline" size="15" color="medium-emphasis" aria-label="Locked" />
        </span>
      </template>
      <template #actions="{ item }">
        <v-tooltip v-if="canCancel && item.status !== 'CANCELLED' && !item.isLocked" text="Cancel document" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-cancel" variant="text" size="small" color="error" aria-label="Cancel document" @click.stop="openCancelDialog(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <template v-else>
      <KanbanBoard :columns="kanbanColumns" :items="purchaseStore.orders" :column-of="columnOf" disabled @open="openDetail">
        <template #card="{ item }">
          <div class="kcard" @click="openDetail(item)">
            <div class="kcard-row">
              <span class="wp-code">{{ item.documentNumber }}</span>
              <span class="wp-muted">{{ formatDate(item.orderDate) }}</span>
            </div>
            <div class="kcard-vendor">{{ item.vendorName }}</div>
            <div class="kcard-row">
              <span class="wp-muted">{{ item.lineCount || 0 }} lines</span>
              <span class="wp-num wp-strong">{{ formatMoney(item.totalAmount, item.currencyCode) }}</span>
            </div>
          </div>
        </template>
      </KanbanBoard>
      <PaginationControl
        v-if="purchaseStore.ordersMeta.total > 0"
        class="mt-2"
        :total="purchaseStore.ordersMeta.total"
        :page="currentPage"
        :limit="pageSize"
        :disabled="purchaseStore.isLoading"
        @update:page="handlePageChange"
        @update:limit="handleLimitChange"
      />
    </template>

    <v-dialog v-model="isBulkCancelOpen" max-width="440">
      <v-card>
        <v-card-title class="text-subtitle-1">Cancel {{ selectedIds.length }} document(s)</v-card-title>
        <v-card-text>
          <v-textarea v-model="bulkCancelReason" label="Reason" rows="2" auto-grow hide-details="auto" :rules="[(v: string) => (v || '').trim().length >= 3 || 'At least 3 characters']" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" class="text-none" @click="isBulkCancelOpen = false">Keep</v-btn>
          <v-btn color="error" variant="flat" class="text-none" :disabled="bulkCancelReason.trim().length < 3" @click="confirmBulkCancel">Cancel documents</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <CancelPurchaseOrderModal
      v-if="selectedOrder"
      v-model="isCancelModalOpen"
      :document-number="selectedOrder.documentNumber"
      :is-loading="purchaseStore.isLoading"
      @confirm="handleConfirmCancel"
    />
  </div>
</template>

<style scoped>
.bulk-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.bulk-count {
  font-weight: 600;
  margin-right: 4px;
}

.bulk-failures {
  margin: 4px 0 0;
  padding-left: 18px;
}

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
  gap: 4px 8px;
}

.kcard-vendor {
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-btn:focus-visible,
.kcard:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>
