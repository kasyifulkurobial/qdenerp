<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();

onMounted(async () => {
  await salesStore.fetchDashboardMetrics();
});

const metrics = computed(() => salesStore.dashboardMetrics);

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Nomor', width: '160px' },
  { key: 'customerName', label: 'Pelanggan' },
  { key: 'status', label: 'Status', width: '130px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
];

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

const conversionRate = computed(() => {
  if (!metrics.value) return 0;
  const totalQuotations = metrics.value.totalDraftQuotations + metrics.value.totalSentQuotations;
  const total = totalQuotations + metrics.value.totalConfirmedOrders;
  if (total === 0) return 0;
  return Math.round((metrics.value.totalConfirmedOrders / total) * 100);
});

const cancellationRate = computed(() => {
  if (!metrics.value) return 0;
  const total =
    metrics.value.totalDraftQuotations +
    metrics.value.totalSentQuotations +
    metrics.value.totalConfirmedOrders +
    metrics.value.totalCancelledOrders;
  if (total === 0) return 0;
  return Math.round((metrics.value.totalCancelledOrders / total) * 100);
});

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
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Laporan Penjualan" subtitle="Nilai pesanan dikonfirmasi, penawaran terbuka, serta rasio konversi dan pembatalan dari semua dokumen penjualan." />

    <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>

    <LoadingState v-if="salesStore.isLoading && !metrics" :rows="2" :columns="4" />

    <template v-else-if="metrics">
      <section class="wp-card mb-6" aria-label="Ringkasan">
        <dl class="wp-facts">
          <div>
            <dt>Omzet pesanan dikonfirmasi</dt>
            <dd>{{ formatIdr(metrics.totalConfirmedAmount) }}</dd>
            <dd class="wp-muted">{{ metrics.totalConfirmedOrders }} pesanan</dd>
          </div>
          <div>
            <dt>Nilai penawaran terkirim</dt>
            <dd>{{ formatIdr(metrics.totalSentQuotationsAmount) }}</dd>
            <dd class="wp-muted">{{ metrics.totalSentQuotations }} penawaran menunggu konfirmasi</dd>
          </div>
          <div>
            <dt>Tingkat konversi</dt>
            <dd>{{ conversionRate }}%</dd>
            <dd class="wp-muted">Pesanan dikonfirmasi dibanding semua draf, penawaran terkirim, dan pesanan</dd>
          </div>
          <div>
            <dt>Tingkat pembatalan</dt>
            <dd>{{ cancellationRate }}%</dd>
            <dd class="wp-muted">{{ metrics.totalCancelledOrders }} dokumen dibatalkan</dd>
          </div>
        </dl>
      </section>

      <h2 class="wp-section-title">Transaksi terbaru</h2>
      <DataTable
        :columns="columns"
        :rows="metrics.recentOrders"
        hide-pagination
        empty-icon="mdi-chart-box-outline"
        empty-title="Belum ada transaksi"
        empty-description="Transaksi penjualan muncul di sini setelah penawaran dibuat."
        @row-click="openOrderDetail"
      >
        <template #cell:documentNumber="{ value }"><span class="wp-code">{{ value }}</span></template>
        <template #cell:status="{ value }"><ErpStatusChip :status="value" /></template>
        <template #cell:totalAmount="{ value }"><span class="wp-num wp-strong">{{ formatIdr(value) }}</span></template>
      </DataTable>
    </template>
  </div>
</template>
