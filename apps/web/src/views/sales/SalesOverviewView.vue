<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

onMounted(async () => {
  await salesStore.fetchDashboardMetrics();
});

const metrics = computed(() => salesStore.dashboardMetrics);
const canCreate = computed(() => authStore.hasPermission('sales.create'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Nomor', width: '160px' },
  { key: 'customerName', label: 'Pelanggan' },
  { key: 'quotationDate', label: 'Tanggal', width: '130px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
];

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
}

function openOrderDetail(order: SalesOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: order.id,
    title: order.documentNumber,
    icon: 'mdi-file-document-outline',
    path: `/sales/orders/${order.id}`,
    closable: true,
  });
  router.push(`/sales/orders/${order.id}`);
}

function navigateToQuotations() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotations',
    title: 'Penawaran',
    icon: 'mdi-file-document-outline',
    path: '/sales/quotations',
    closable: true,
  });
  router.push('/sales/quotations');
}

function navigateToOrders() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'orders',
    title: 'Pesanan Penjualan',
    icon: 'mdi-clipboard-list-outline',
    path: '/sales/orders',
    closable: true,
  });
  router.push('/sales/orders');
}

function navigateToNewQuotation() {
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
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Ringkasan Penjualan" subtitle="Jumlah penawaran dan pesanan menurut status, serta dokumen yang terakhir diperbarui.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" @click="navigateToOrders">Pesanan Penjualan</v-btn>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="navigateToNewQuotation">Penawaran Baru</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>

    <div class="wp-stat-strip mb-6" :aria-busy="salesStore.isLoading">
      <template v-if="!metrics">
        <div v-for="n in 4" :key="n" class="wp-stat static" />
      </template>
      <template v-else>
        <button type="button" class="wp-stat" @click="navigateToQuotations">
          <span class="wp-stat-value">{{ metrics.totalDraftQuotations }}</span>
          <span class="wp-stat-label">Draf penawaran</span>
          <span class="wp-stat-hint">Belum dikirim ke pelanggan</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToQuotations">
          <span class="wp-stat-value">{{ metrics.totalSentQuotations }}</span>
          <span class="wp-stat-label">Penawaran terkirim</span>
          <span class="wp-stat-hint">Nilai {{ formatIdr(metrics.totalSentQuotationsAmount) }}</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToOrders">
          <span class="wp-stat-value">{{ metrics.totalConfirmedOrders }}</span>
          <span class="wp-stat-label">Pesanan dikonfirmasi</span>
          <span class="wp-stat-hint">Nilai {{ formatIdr(metrics.totalConfirmedAmount) }}</span>
        </button>
        <div class="wp-stat static">
          <span class="wp-stat-value">{{ metrics.totalCancelledOrders }}</span>
          <span class="wp-stat-label">Dibatalkan</span>
          <span class="wp-stat-hint">Penawaran dan pesanan</span>
        </div>
      </template>
    </div>

    <div class="section-head">
      <h2 class="wp-section-title mb-0">Dokumen terbaru</h2>
      <v-btn variant="text" color="primary" size="small" class="text-none" @click="navigateToOrders">Semua pesanan</v-btn>
    </div>
    <DataTable
      :columns="columns"
      :rows="metrics?.recentOrders ?? []"
      :loading="salesStore.isLoading"
      hide-pagination
      empty-icon="mdi-file-document-outline"
      empty-title="Belum ada dokumen penjualan"
      empty-description="Penawaran dan pesanan yang dibuat akan muncul di sini."
      @row-click="openOrderDetail"
    >
      <template #cell:documentNumber="{ value }"><span class="wp-code">{{ value }}</span></template>
      <template #cell:customerName="{ item, value }">
        <div>{{ value }}</div>
        <div v-if="item.opportunityTitle" class="wp-muted">Peluang: {{ item.opportunityTitle }}</div>
      </template>
      <template #cell:quotationDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:totalAmount="{ value }"><span class="wp-num wp-strong">{{ formatIdr(value) }}</span></template>
      <template #cell:status="{ value }"><ErpStatusChip :status="value" /></template>
    </DataTable>
  </div>
</template>

<style scoped>
.wp-stat.static {
  cursor: default;
}

.wp-stat.static:hover {
  background: none;
}

.wp-stat:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
</style>
