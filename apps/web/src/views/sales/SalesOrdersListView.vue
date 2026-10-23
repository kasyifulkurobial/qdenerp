<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CancelOrderModal from './CancelOrderModal.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

type FilterPreset = 'all' | 'CONFIRMED' | 'CANCELLED';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'CONFIRMED', label: 'Dikonfirmasi' },
  { id: 'CANCELLED', label: 'Dibatalkan' },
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
  { key: 'documentNumber', label: 'Nomor', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Pelanggan', sortable: true },
  { key: 'quotationDate', label: 'Tanggal', width: '130px', sortable: true },
  { key: 'confirmedAt', label: 'Dikonfirmasi', width: '140px' },
  { key: 'totalAmount', label: 'Total', sortable: true, width: '160px' },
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
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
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
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Pesanan Penjualan" subtitle="Penawaran yang sudah dikonfirmasi pelanggan. Pesanan menjadi dasar pengiriman dan faktur.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="navigateToNew">Penawaran Baru</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="handlePresetChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Cari nomor atau pelanggan…" @search="handleSearch" />
      </template>
    </FilterToolbar>

    <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="salesStore.orders"
      :loading="salesStore.isLoading"
      :total="salesStore.ordersMeta.total"
      :page="salesStore.ordersMeta.page"
      :limit="salesStore.ordersMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-clipboard-list-outline"
      :empty-title="searchQuery || activePreset !== 'all' ? 'Tidak ada pesanan yang cocok' : 'Belum ada pesanan penjualan'"
      :empty-description="searchQuery || activePreset !== 'all' ? 'Ubah filter atau kata pencarian.' : 'Pesanan muncul di sini setelah penawaran dikonfirmasi.'"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @sort="handleSort"
      @row-click="openOrderDetail"
    >
      <template #cell:documentNumber="{ value }">
        <span class="wp-code">{{ value }}</span>
      </template>

      <template #cell:customerName="{ item, value }">
        <div>{{ value }}</div>
        <div v-if="item.opportunityTitle" class="wp-muted">Peluang: {{ item.opportunityTitle }}</div>
      </template>

      <template #cell:quotationDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:confirmedAt="{ value }">{{ formatDate(value) }}</template>

      <template #cell:totalAmount="{ value }">
        <span class="wp-num wp-strong">{{ formatIdr(value) }}</span>
      </template>

      <template #cell:status="{ value }">
        <ErpStatusChip :status="value" />
      </template>

      <template #actions="{ item }">
        <v-tooltip v-if="canCancel && item.status === 'CONFIRMED'" text="Batalkan pesanan" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-cancel" variant="text" size="small" color="error" aria-label="Batalkan pesanan" @click.stop="promptCancel(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <CancelOrderModal
      v-model="isCancelModalOpen"
      :document-number="selectedOrder?.documentNumber"
      :loading="salesStore.isLoading"
      @confirm="executeCancelOrder"
    />
  </div>
</template>
