<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import CancelOrderModal from './CancelOrderModal.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

type FilterPreset = 'all' | 'DRAFT' | 'SENT';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'DRAFT', label: 'Draf' },
  { id: 'SENT', label: 'Terkirim' },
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
  { key: 'documentNumber', label: 'Nomor', sortable: true, width: '160px' },
  { key: 'customerName', label: 'Pelanggan', sortable: true },
  { key: 'quotationDate', label: 'Tanggal', width: '130px', sortable: true },
  { key: 'expirationDate', label: 'Berlaku sampai', width: '140px' },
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
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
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
    title: `Ubah ${item.documentNumber}`,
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
    <PageHeader title="Penawaran" subtitle="Penawaran harga untuk pelanggan sebelum dikonfirmasi menjadi pesanan penjualan.">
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
      :rows="salesStore.quotations"
      :loading="salesStore.isLoading"
      :total="salesStore.quotationsMeta.total"
      :page="salesStore.quotationsMeta.page"
      :limit="salesStore.quotationsMeta.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-file-document-outline"
      :empty-title="searchQuery || activePreset !== 'all' ? 'Tidak ada penawaran yang cocok' : 'Belum ada penawaran'"
      :empty-description="searchQuery || activePreset !== 'all' ? 'Ubah filter atau kata pencarian.' : 'Buat penawaran pertama untuk memulai siklus penjualan.'"
      :empty-action-label="canCreate && !searchQuery && activePreset === 'all' ? 'Buat Penawaran' : undefined"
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
        <div>{{ value }}</div>
        <div v-if="item.opportunityTitle" class="wp-muted">Peluang: {{ item.opportunityTitle }}</div>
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
          <v-tooltip v-if="canUpdate && isOpen(item)" text="Ubah" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-pencil-outline" variant="text" size="small" aria-label="Ubah" @click.stop="openEdit(item)" />
            </template>
          </v-tooltip>
          <v-menu v-if="hasMenu(item)" location="bottom end">
            <template #activator="{ props: menu }">
              <v-tooltip text="Tindakan lain" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="{ ...menu, ...tip }" icon="mdi-dots-vertical" variant="text" size="small" aria-label="Tindakan lain" @click.stop />
                </template>
              </v-tooltip>
            </template>
            <v-list density="compact">
              <v-list-item v-if="canMarkSent(item)" prepend-icon="mdi-send-outline" title="Tandai terkirim" @click="executeMarkAsSent(item)" />
              <v-list-item v-if="canConfirmItem(item)" prepend-icon="mdi-check-decagram-outline" title="Konfirmasi menjadi pesanan" @click="promptConfirmOrder(item)" />
              <v-list-item v-if="canCancelItem(item)" prepend-icon="mdi-cancel" title="Batalkan" base-color="error" @click="promptCancelOrder(item)" />
            </v-list>
          </v-menu>
        </div>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isConfirmDialogOpen"
      title="Konfirmasi pesanan penjualan?"
      :message="`Penawaran ${selectedOrder?.documentNumber ?? ''} menjadi pesanan penjualan. Kuantitas dan harga terkunci setelah dikonfirmasi.`"
      confirm-text="Konfirmasi pesanan"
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
