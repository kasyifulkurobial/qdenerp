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
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import CancelOrderModal from './CancelOrderModal.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// Filter Presets
type FilterPreset = 'all' | 'DRAFT' | 'SENT';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Penawaran', icon: 'mdi-file-document-outline' },
  { id: 'DRAFT', label: 'Draft', icon: 'mdi-file-edit-outline' },
  { id: 'SENT', label: 'Terkirim (Sent)', icon: 'mdi-send-check-outline' },
];

const searchQuery = ref('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

// Actions and dialogs
const isConfirmDialogOpen = ref(false);
const isCancelModalOpen = ref(false);
const selectedOrder = ref<SalesOrderListItemDto | null>(null);

// Permissions
const canCreate = computed(() => authStore.hasPermission('sales.create'));
const canUpdate = computed(() => authStore.hasPermission('sales.update'));
const canConfirm = computed(() => authStore.hasPermission('sales.confirm'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'No. Penawaran', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Pelanggan', sortable: true },
  { key: 'quotationDate', label: 'Tgl Penawaran', width: '130px', sortable: true },
  { key: 'expirationDate', label: 'Kedaluwarsa', width: '130px' },
  { key: 'totalAmount', label: 'Nilai Penawaran', align: 'right', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', align: 'center', width: '120px' },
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
  await salesStore.fetchQuotations(buildQueryParams());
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
    title: 'Penawaran Baru',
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
  <div class="quotations-view pa-4">
    <!-- PAGE HEADER -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold text-slate-800 mb-1">
          Penawaran Harga (Quotations)
        </h1>
        <p class="text-body-2 text-slate-500 mb-0">
          Kelola draf estimasi biaya dan penawaran komersial kepada calon pembeli sebelum disetujui.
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
        Buat Penawaran Baru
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
            placeholder="Cari no. penawaran / nama pelanggan..."
            @update:model-value="handleSearch"
          />
        </div>
      </div>
    </v-card>

    <!-- DATA TABLE -->
    <DataTable
      :columns="columns"
      :rows="salesStore.quotations"
      :loading="salesStore.isLoading"
      :total="salesStore.quotationsMeta.total"
      :page="salesStore.quotationsMeta.page"
      :limit="salesStore.quotationsMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-title="Belum Ada Penawaran Harga"
      empty-description="Buat penawaran harga pertama Anda untuk memulai siklus penjualan."
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openQuotationDetail"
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

      <!-- Cell: Expiration Date -->
      <template #cell:expirationDate="{ value }">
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
          :color="value === 'SENT' ? '#0284C7' : '#D97706'"
          variant="tonal"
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
            @click.stop="openQuotationDetail(item)"
          />
          <v-btn
            v-if="canUpdate && (item.status === 'DRAFT' || item.status === 'SENT')"
            icon="mdi-pencil-outline"
            variant="text"
            size="small"
            color="grey-darken-1"
            title="Edit Draft"
            @click.stop="openEdit(item)"
          />
          <v-btn
            v-if="canUpdate && item.status === 'DRAFT'"
            icon="mdi-send-outline"
            variant="text"
            size="small"
            color="sky-darken-2"
            title="Tandai Terkirim"
            @click.stop="executeMarkAsSent(item)"
          />
          <v-btn
            v-if="canConfirm && (item.status === 'DRAFT' || item.status === 'SENT')"
            icon="mdi-check-decagram-outline"
            variant="text"
            size="small"
            color="emerald-darken-2"
            title="Konfirmasi Menjadi Pesanan"
            @click.stop="promptConfirmOrder(item)"
          />
          <v-btn
            v-if="canCancel && (item.status === 'DRAFT' || item.status === 'SENT')"
            icon="mdi-cancel"
            variant="text"
            size="small"
            color="red-darken-1"
            title="Batalkan Penawaran"
            @click.stop="promptCancelOrder(item)"
          />
        </div>
      </template>
    </DataTable>

    <!-- CONFIRM ORDER DIALOG -->
    <ConfirmDialog
      v-model="isConfirmDialogOpen"
      title="Konfirmasi Pesanan Penjualan"
      :message="`Apakah Anda yakin ingin mengonfirmasi penawaran ${selectedOrder?.documentNumber} menjadi Pesanan Penjualan (Sales Order)? Tindakan ini mengunci kuantitas dan harga.`"
      confirm-text="Ya, Konfirmasi Pesanan"
      confirm-color="#344C40"
      @confirm="executeConfirmOrder"
    />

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
.quotations-view {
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
