<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import type { PurchaseOrderListItemDto, PurchaseOrderStatus } from '@nusa-erp/core-manifest';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import CancelPurchaseOrderModal from './CancelPurchaseOrderModal.vue';

const router = useRouter();
const route = useRoute();
const purchaseStore = usePurchaseStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const currentViewMode = ref<ViewMode>('list');

type FilterPreset = 'all' | 'rfq' | 'orders' | 'DRAFT' | 'RFQ_SENT' | 'CONFIRMED' | 'CANCELLED';
const presetFromRoute = (): FilterPreset => (route.path.includes('/rfqs') ? 'rfq' : route.path.includes('/orders') ? 'orders' : 'all');
const activePreset = ref<FilterPreset>(presetFromRoute());

// "Pesanan pembelian" is the confirmed status; a separate "Dikonfirmasi" option would run the same query
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'rfq', label: 'RFQ' },
  { id: 'orders', label: 'Pesanan pembelian' },
  { id: 'CANCELLED', label: 'Dibatalkan' },
];

const searchQuery = ref('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

const isCancelModalOpen = ref(false);
const selectedOrder = ref<PurchaseOrderListItemDto | null>(null);

const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canCancel = computed(() => authStore.hasPermission('purchase.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Nomor', sortable: true, width: '160px' },
  { key: 'vendorName', label: 'Vendor', sortable: true },
  { key: 'vendorReference', label: 'Ref. vendor', width: '140px' },
  { key: 'orderDate', label: 'Tanggal', width: '130px', sortable: true },
  { key: 'expectedArrivalDate', label: 'Perkiraan tiba', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', width: '150px' },
];

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  if (activePreset.value === 'rfq') {
    params.isRfq = true;
  } else if (activePreset.value === 'orders') {
    params.status = 'CONFIRMED';
  } else if (activePreset.value !== 'all') {
    params.status = activePreset.value;
  }

  return params;
}

const pageTitle = computed(() =>
  activePreset.value === 'rfq' ? 'Permintaan Penawaran (RFQ)' : activePreset.value === 'orders' ? 'Pesanan Pembelian' : 'Dokumen Pembelian',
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

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
}

function getStatusLabel(status: PurchaseOrderStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Pesanan pembelian';
    case 'RFQ_SENT':
      return 'RFQ terkirim';
    case 'CANCELLED':
      return 'Dibatalkan';
    case 'DRAFT':
    default:
      return 'Draf RFQ';
  }
}

function openDetail(item: PurchaseOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-detail',
    recordId: item.id,
    title: item.documentNumber,
    icon: 'mdi-file-document-outline',
    path: `/purchase/orders/${item.id}`,
    closable: true,
  });
  router.push(`/purchase/orders/${item.id}`);
}

function openCreateForm() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-new',
    title: 'RFQ Baru',
    icon: 'mdi-plus-box',
    path: '/purchase/orders/new',
    closable: true,
  });
  router.push('/purchase/orders/new');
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
  { key: 'DRAFT', label: 'Draf RFQ', tone: 'var(--erp-text-secondary)' },
  { key: 'RFQ_SENT', label: 'RFQ terkirim', tone: 'var(--erp-status-info)' },
  { key: 'CONFIRMED', label: 'Pesanan pembelian', tone: 'var(--erp-status-success)' },
  { key: 'CANCELLED', label: 'Dibatalkan', tone: 'var(--erp-status-error)' },
];
const columnOf = (o: PurchaseOrderListItemDto) => o.status;

const hasFilter = computed(() => Boolean(searchQuery.value) || activePreset.value !== 'all');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="pageTitle" subtitle="Permintaan penawaran ke vendor dan pesanan pembelian yang sudah dikonfirmasi.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openCreateForm">RFQ Baru</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="handlePresetChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Cari nomor, vendor, atau referensi…" @search="handleSearch" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </template>
    </FilterToolbar>

    <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      :rows="purchaseStore.orders"
      :columns="columns"
      :loading="purchaseStore.isLoading"
      :total="purchaseStore.ordersMeta.total"
      :page="currentPage"
      :limit="pageSize"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-cart-outline"
      :empty-title="hasFilter ? 'Tidak ada dokumen yang cocok' : 'Belum ada dokumen pembelian'"
      :empty-description="hasFilter ? 'Ubah filter atau kata pencarian.' : 'Buat RFQ untuk meminta penawaran harga dari vendor.'"
      :empty-action-label="canCreate && !hasFilter ? 'Buat RFQ' : undefined"
      @empty-action="openCreateForm"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="onSort"
      @row-click="openDetail"
    >
      <template #cell:documentNumber="{ item }">
        <span class="wp-code">{{ item.documentNumber }}</span>
      </template>
      <template #cell:orderDate="{ item }">{{ formatDate(item.orderDate) }}</template>
      <template #cell:expectedArrivalDate="{ item }">{{ formatDate(item.expectedArrivalDate) }}</template>
      <template #cell:totalAmount="{ item }">
        <span class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</span>
      </template>
      <template #cell:status="{ item }">
        <ErpStatusChip :status="item.status" :label="getStatusLabel(item.status)" />
      </template>
      <template #actions="{ item }">
        <v-tooltip v-if="canCancel && item.status !== 'CANCELLED'" text="Batalkan dokumen" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-cancel" variant="text" size="small" color="error" aria-label="Batalkan dokumen" @click.stop="openCancelDialog(item)" />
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
              <span class="wp-muted">{{ item.lineCount || 0 }} baris</span>
              <span class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</span>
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
</style>
