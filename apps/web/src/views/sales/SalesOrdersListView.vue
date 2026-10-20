<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CancelOrderModal from './CancelOrderModal.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// Filter Presets
type FilterPreset = 'all' | 'CONFIRMED' | 'CANCELLED';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Pesanan', icon: 'mdi-clipboard-list-outline' },
  { id: 'CONFIRMED', label: 'Terkonfirmasi', icon: 'mdi-check-decagram-outline' },
  { id: 'CANCELLED', label: 'Dibatalkan', icon: 'mdi-cancel' },
];

const searchQuery = ref('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

// Dialogs & Actions
const isCancelModalOpen = ref(false);
const selectedOrder = ref<SalesOrderListItemDto | null>(null);

// Permissions
const canCreate = computed(() => authStore.hasPermission('sales.create'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'No. Pesanan', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Pelanggan', sortable: true },
  { key: 'quotationDate', label: 'Tgl Dokumen', width: '130px', sortable: true },
  { key: 'confirmedAt', label: 'Tgl Konfirmasi', width: '140px' },
  { key: 'totalAmount', label: 'Total Nilai', align: 'right', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', align: 'center', width: '130px' },
];

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  if (activePreset.value !== 'all') {
    params.status = activePreset.value;
  }

  return params;
}

async function loadData() {
  await salesStore.fetchOrders(buildQueryParams());
}

onMounted(() => {
  loadData();
});

function handlePresetChange(presetId: string) {
  activePreset.value = presetId as FilterPreset;
  currentPage.value = 1;
  loadData();
}

function handleSearch(query: string) {
  searchQuery.value = query;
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
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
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
    title: 'Penawaran Baru',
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
  <div class="sales-orders-view pa-4">
    <!-- PAGE HEADER -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold text-slate-800 mb-1">
          Pesanan Penjualan (Sales Orders)
        </h1>
        <p class="text-body-2 text-slate-500 mb-0">
          Daftar pesanan pelanggan resmi yang telah disetujui dan transaksi penjualan yang mengikat.
        </p>
      </div>
      <v-btn
        v-if="canCreate"
        color="#79A88B"
        variant="flat"
        class="text-white text-none font-weight-bold"
        prepend-icon="mdi-plus"
        @click="navigateToNew"
      >
        Buat Penawaran / Pesanan
      </v-btn>
    </div>

    <!-- FILTER & SEARCH BAR -->
    <v-card class="filter-card pa-3 mb-4" elevation="0">
      <div class="d-flex flex-wrap align-center justify-space-between gap-3">
        <FilterToolbar
          :options="filterOptions"
          :model-value="activePreset"
          @update:model-value="handlePresetChange"
        />

        <div class="search-box">
          <SearchField
            :model-value="searchQuery"
            placeholder="Cari no. pesanan / nama pelanggan..."
            @update:model-value="handleSearch"
          />
        </div>
      </div>
    </v-card>

    <!-- DATA TABLE -->
    <DataTable
      :columns="columns"
      :rows="salesStore.orders"
      :loading="salesStore.isLoading"
      :total="salesStore.ordersMeta.total"
      :page="salesStore.ordersMeta.page"
      :limit="salesStore.ordersMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-title="Belum Ada Pesanan Penjualan"
      empty-description="Konfirmasikan penawaran harga Anda menjadi pesanan penjualan resmi untuk melihatnya di sini."
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openOrderDetail"
    >
      <!-- Cell: Document Number -->
      <template #cell:documentNumber="{ item, value }">
        <div class="font-weight-bold text-slate-800">
          <span class="text-sage font-weight-bold">{{ value }}</span>
        </div>
      </template>

      <!-- Cell: Customer Name -->
      <template #cell:customerName="{ item, value }">
        <div class="customer-cell">
          <div class="font-weight-medium text-slate-800">{{ value }}</div>
          <div v-if="item.opportunityTitle" class="text-caption text-slate-500">
            <v-icon size="12" class="mr-1">mdi-handshake-outline</v-icon>
            {{ item.opportunityTitle }}
          </div>
        </div>
      </template>

      <!-- Cell: Quotation Date -->
      <template #cell:quotationDate="{ value }">
        <span class="text-caption text-slate-600">{{ formatDate(value) }}</span>
      </template>

      <!-- Cell: Confirmed At -->
      <template #cell:confirmedAt="{ value }">
        <span class="text-caption text-slate-600">{{ formatDate(value) }}</span>
      </template>

      <!-- Cell: Total Amount -->
      <template #cell:totalAmount="{ value }">
        <span class="font-weight-bold text-slate-800">{{ formatIdr(value) }}</span>
      </template>

      <!-- Cell: Status -->
      <template #cell:status="{ value }">
        <v-chip
          size="x-small"
          class="font-weight-bold text-uppercase"
          :color="value === 'CONFIRMED' ? '#344C40' : '#DC2626'"
          :variant="value === 'CONFIRMED' ? 'flat' : 'tonal'"
          :class="{ 'text-white': value === 'CONFIRMED' }"
        >
          {{ value }}
        </v-chip>
      </template>

      <!-- Actions -->
      <template #actions="{ item }">
        <div class="d-flex align-center justify-end gap-1">
          <v-btn
            icon="mdi-eye-outline"
            variant="text"
            size="small"
            color="#79A88B"
            title="Lihat Rincian"
            @click.stop="openOrderDetail(item)"
          />
          <v-btn
            v-if="canCancel && item.status === 'CONFIRMED'"
            icon="mdi-cancel"
            variant="text"
            size="small"
            color="red-darken-1"
            title="Batalkan Pesanan"
            @click.stop="promptCancel(item)"
          />
        </div>
      </template>
    </DataTable>

    <!-- CANCEL ORDER MODAL -->
    <CancelOrderModal
      v-model="isCancelModalOpen"
      :document-number="selectedOrder?.documentNumber"
      :loading="salesStore.isLoading"
      @confirm="executeCancelOrder"
    />
  </div>
</template>

<style scoped>
.sales-orders-view {
  background-color: #FAFAF6;
  min-height: 100%;
}

.filter-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
}

.search-box {
  min-width: 280px;
}

.text-slate-800 {
  color: #1E293B;
}

.text-slate-700 {
  color: #334155;
}

.text-slate-600 {
  color: #475569;
}

.text-slate-500 {
  color: #64748B;
}

.text-sage {
  color: #79A88B;
}

.gap-1 {
  gap: 4px;
}

.gap-3 {
  gap: 12px;
}
</style>
