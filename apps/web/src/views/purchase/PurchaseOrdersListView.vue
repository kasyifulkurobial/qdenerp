<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import type { PurchaseOrderListItemDto, PurchaseOrderStatus } from '@nusa-erp/core-manifest';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CancelPurchaseOrderModal from './CancelPurchaseOrderModal.vue';

const router = useRouter();
const route = useRoute();
const purchaseStore = usePurchaseStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// View Mode
const currentViewMode = ref<ViewMode>('list');

// Filter Presets
type FilterPreset = 'all' | 'rfq' | 'orders' | 'DRAFT' | 'RFQ_SENT' | 'CONFIRMED' | 'CANCELLED';
const activePreset = ref<FilterPreset>(
  route.path.includes('/rfqs') ? 'rfq' : route.path.includes('/orders') ? 'orders' : 'all'
);

const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Dokumen', icon: 'mdi-clipboard-list-outline' },
  { id: 'rfq', label: 'Permintaan Penawaran (RFQ)', icon: 'mdi-file-document-edit-outline' },
  { id: 'orders', label: 'Pesanan Pembelian (PO)', icon: 'mdi-shopping-outline' },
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
const selectedOrder = ref<PurchaseOrderListItemDto | null>(null);

// Permissions
const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canCancel = computed(() => authStore.hasPermission('purchase.cancel'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'No. Dokumen', sortable: true, width: '160px' },
  { key: 'vendorName', label: 'Vendor / Pemasok', sortable: true },
  { key: 'vendorReference', label: 'Ref. Vendor', width: '140px' },
  { key: 'orderDate', label: 'Tgl Dokumen', width: '130px', sortable: true },
  { key: 'expectedArrivalDate', label: 'Perkiraan Tiba', width: '140px' },
  { key: 'totalAmount', label: 'Total Nilai', align: 'right', sortable: true, width: '160px' },
  { key: 'status', label: 'Status', align: 'center', width: '140px' },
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
    params.status = 'DRAFT,RFQ_SENT';
  } else if (activePreset.value === 'orders') {
    params.status = 'CONFIRMED';
  } else if (activePreset.value !== 'all') {
    params.status = activePreset.value;
  }

  return params;
}

async function loadData() {
  await purchaseStore.fetchOrders(buildQueryParams());
}

onMounted(() => {
  loadData();
});

watch([activePreset, searchQuery, sortBy, sortOrder, currentPage, pageSize], () => {
  loadData();
});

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

function getStatusColor(status: PurchaseOrderStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'success';
    case 'RFQ_SENT':
      return 'info';
    case 'CANCELLED':
      return 'error';
    case 'DRAFT':
    default:
      return 'default';
  }
}

function getStatusLabel(status: PurchaseOrderStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Pesanan (PO)';
    case 'RFQ_SENT':
      return 'RFQ Terkirim';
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

// Kanban Grouping
const kanbanStages = computed(() => {
  const groups: Record<PurchaseOrderStatus, PurchaseOrderListItemDto[]> = {
    DRAFT: [],
    RFQ_SENT: [],
    CONFIRMED: [],
    CANCELLED: [],
  };

  purchaseStore.orders.forEach((o) => {
    if (groups[o.status]) {
      groups[o.status].push(o);
    }
  });

  return [
    { key: 'DRAFT', title: 'Draf RFQ', items: groups.DRAFT, color: '#63776B' },
    { key: 'RFQ_SENT', title: 'RFQ Terkirim', items: groups.RFQ_SENT, color: '#1976D2' },
    { key: 'CONFIRMED', title: 'Pesanan (PO)', items: groups.CONFIRMED, color: '#2E7D32' },
    { key: 'CANCELLED', title: 'Dibatalkan', items: groups.CANCELLED, color: '#C62828' },
  ];
});
</script>

<template>
  <div class="purchase-orders-list pa-6">
    <!-- Topbar Header -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold deep-sage--text mb-1">
          {{
            activePreset === 'rfq'
              ? 'Permintaan Penawaran Harga (RFQ)'
              : activePreset === 'orders'
              ? 'Pesanan Pembelian (Purchase Orders)'
              : 'Daftar Dokumen Pengadaan'
          }}
        </h1>
        <p class="text-body-2 text-medium-emphasis">
          Kelola alur persetujuan, vendor, dan cetak dokumen resmi pengadaan barang
        </p>
      </div>

      <div class="d-flex align-center gap-3">
        <ViewSwitcher
          v-model="currentViewMode"
          :available-modes="['list', 'kanban']"
        />

        <v-btn
          v-if="canCreate"
          color="primary"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium shadow-sm"
          @click="openCreateForm"
        >
          Buat Baru
        </v-btn>
      </div>
    </div>

    <!-- Filter & Search Toolbar -->
    <v-card elevation="0" border rounded="lg" class="pa-4 mb-4">
      <div class="d-flex flex-wrap align-center justify-space-between gap-3">
        <FilterToolbar
          v-model="activePreset"
          :options="filterOptions"
        />

        <SearchField
          v-model="searchQuery"
          placeholder="Cari nomor PO, vendor, atau referensi..."
          class="search-width"
        />
      </div>
    </v-card>

    <!-- LIST VIEW MODE -->
    <template v-if="currentViewMode === 'list'">
      <DataTable
        :rows="purchaseStore.orders"
        :columns="columns"
        :loading="purchaseStore.isLoading"
        :total="purchaseStore.ordersMeta.total"
        :page="currentPage"
        :limit="pageSize"
        :sort-by="sortBy"
        :sort-order="sortOrder"
        empty-title="Belum Ada Dokumen Pembelian"
        empty-description="Buat permintaan penawaran (RFQ) baru untuk memulai transaksi pengadaan."
        @update:page="(p) => { currentPage = p; loadData(); }"
        @update:limit="(l) => { pageSize = l; loadData(); }"
        @sort="onSort"
        @row-click="openDetail"
      >
        <!-- Document Number Slot -->
        <template #cell:documentNumber="{ item }">
          <div class="d-flex align-center gap-2">
            <v-icon
              size="18"
              :color="item.status === 'CONFIRMED' ? 'success' : 'primary'"
            >
              {{ item.status === 'CONFIRMED' ? 'mdi-shopping-outline' : 'mdi-file-document-edit-outline' }}
            </v-icon>
            <span class="font-weight-medium primary--text">
              {{ item.documentNumber }}
            </span>
          </div>
        </template>

        <!-- Vendor Slot -->
        <template #cell:vendorName="{ item }">
          <div class="font-weight-medium">{{ item.vendorName }}</div>
        </template>

        <!-- Order Date Slot -->
        <template #cell:orderDate="{ item }">
          <span class="text-medium-emphasis">{{ formatDate(item.orderDate) }}</span>
        </template>

        <!-- Expected Arrival Date Slot -->
        <template #cell:expectedArrivalDate="{ item }">
          <span class="text-medium-emphasis">{{ formatDate(item.expectedArrivalDate) }}</span>
        </template>

        <!-- Total Amount Slot -->
        <template #cell:totalAmount="{ item }">
          <span class="font-weight-bold deep-sage--text">
            {{ formatIdr(item.totalAmount) }}
          </span>
        </template>

        <!-- Status Slot -->
        <template #cell:status="{ item }">
          <v-chip
            size="small"
            :color="getStatusColor(item.status)"
            variant="flat"
            class="text-caption font-weight-medium"
          >
            {{ getStatusLabel(item.status) }}
          </v-chip>
        </template>
      </DataTable>
    </template>

    <!-- KANBAN VIEW MODE -->
    <template v-else-if="currentViewMode === 'kanban'">
      <div class="kanban-board-container">
        <v-row class="kanban-row">
          <v-col
            v-for="stage in kanbanStages"
            :key="stage.key"
            cols="12"
            sm="6"
            md="3"
            class="kanban-column"
          >
            <!-- Stage Header -->
            <div
              class="kanban-header pa-3 rounded-t-lg d-flex align-center justify-space-between"
              :style="{ borderTop: `3px solid ${stage.color}` }"
            >
              <div class="font-weight-bold text-subtitle-2 deep-sage--text">
                {{ stage.title }}
              </div>
              <v-chip size="x-small" color="primary" variant="tonal">
                {{ stage.items.length }}
              </v-chip>
            </div>

            <!-- Stage Items Container -->
            <div class="kanban-items pa-2 rounded-b-lg">
              <v-card
                v-for="item in stage.items"
                :key="item.id"
                class="kanban-card pa-3 mb-2 rounded-lg cursor-pointer"
                elevation="1"
                @click="openDetail(item)"
              >
                <div class="d-flex justify-space-between align-center mb-1">
                  <span class="font-weight-bold text-caption primary--text">
                    {{ item.documentNumber }}
                  </span>
                  <span class="text-caption text-medium-emphasis">
                    {{ formatDate(item.orderDate) }}
                  </span>
                </div>

                <div class="font-weight-medium text-body-2 mb-2 line-clamp-1">
                  {{ item.vendorName }}
                </div>

                <div class="d-flex justify-space-between align-center text-caption">
                  <span class="text-medium-emphasis">
                    {{ item.lineCount || 0 }} Item
                  </span>
                  <span class="font-weight-bold deep-sage--text">
                    {{ formatIdr(item.totalAmount) }}
                  </span>
                </div>
              </v-card>

              <div
                v-if="stage.items.length === 0"
                class="empty-column text-center py-8 text-caption text-medium-emphasis"
              >
                Tidak ada dokumen
              </div>
            </div>
          </v-col>
        </v-row>
      </div>
    </template>

    <!-- Cancel Confirmation Modal -->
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
.purchase-orders-list {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.search-width {
  width: 320px;
}

.deep-sage--text {
  color: #344c40;
}

.gap-2 {
  gap: 8px;
}

.gap-3 {
  gap: 12px;
}

.kanban-board-container {
  overflow-x: auto;
  min-height: calc(100vh - 240px);
}

.kanban-row {
  flex-wrap: nowrap;
}

.kanban-column {
  min-width: 280px;
}

.kanban-header {
  background-color: #ffffff;
  border-bottom: 1px solid #e4eae3;
}

.kanban-items {
  background-color: #f1f4f0;
  min-height: 480px;
}

.kanban-card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  background-color: #ffffff;
}

.kanban-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(52, 76, 64, 0.08) !important;
}

.line-clamp-1 {
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
