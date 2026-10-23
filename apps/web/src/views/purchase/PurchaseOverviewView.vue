<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import type { PurchaseOrderListItemDto, PurchaseOrderStatus } from '@nusa-erp/core-manifest';

const router = useRouter();
const purchaseStore = usePurchaseStore();
const workspaceStore = useWorkspaceStore();

onMounted(async () => {
  await purchaseStore.fetchKpis();
});

const kpis = computed(() => purchaseStore.kpis);
const authStore = useAuthStore();
const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canManagePrices = computed(() => authStore.hasPermission('purchase.pricelists.manage'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Nomor', width: '160px' },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'orderDate', label: 'Tanggal', width: '130px' },
  { key: 'status', label: 'Status', width: '150px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
];

const STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'Draf RFQ',
  RFQ_SENT: 'RFQ terkirim',
  CONFIRMED: 'Pesanan pembelian',
  CANCELLED: 'Dibatalkan',
};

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

function openOrderDetail(order: PurchaseOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-detail',
    recordId: order.id,
    title: order.documentNumber,
    icon: 'mdi-file-document-outline',
    path: `/purchase/orders/${order.id}`,
    closable: true,
  });
  router.push(`/purchase/orders/${order.id}`);
}

function navigateToRfqs() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'rfqs',
    title: 'Permintaan Penawaran (RFQ)',
    icon: 'mdi-file-document-edit-outline',
    path: '/purchase/rfqs',
    closable: true,
  });
  router.push('/purchase/rfqs');
}

function navigateToOrders() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'orders',
    title: 'Pesanan Pembelian (PO)',
    icon: 'mdi-shopping-outline',
    path: '/purchase/orders',
    closable: true,
  });
  router.push('/purchase/orders');
}

function navigateToPricelists() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'pricelists',
    title: 'Daftar Harga Vendor',
    icon: 'mdi-tag-multiple-outline',
    path: '/purchase/pricelists',
    closable: true,
  });
  router.push('/purchase/pricelists');
}

function createNewRfq() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'rfq-new',
    title: 'RFQ Baru',
    icon: 'mdi-plus-box',
    path: '/purchase/orders/new',
    closable: true,
  });
  router.push('/purchase/orders/new');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Ringkasan Pembelian" subtitle="Jumlah RFQ dan pesanan pembelian menurut status, serta dokumen yang terakhir diperbarui.">
      <template #actions>
        <v-btn v-if="canManagePrices" variant="text" color="primary" class="text-none" @click="navigateToPricelists">Daftar harga vendor</v-btn>
        <v-btn variant="outlined" class="text-none" @click="navigateToOrders">Pesanan pembelian</v-btn>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="createNewRfq">RFQ Baru</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>

    <div class="wp-stat-strip mb-6" :aria-busy="purchaseStore.isLoading">
      <template v-if="!kpis">
        <div v-for="n in 4" :key="n" class="wp-stat static" />
      </template>
      <template v-else>
        <button type="button" class="wp-stat" @click="navigateToRfqs">
          <span class="wp-stat-value">{{ kpis.draftCount }}</span>
          <span class="wp-stat-label">Draf RFQ</span>
          <span class="wp-stat-hint">Belum dikirim ke vendor</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToRfqs">
          <span class="wp-stat-value">{{ kpis.rfqSentCount }}</span>
          <span class="wp-stat-label">RFQ terkirim</span>
          <span class="wp-stat-hint">Menunggu penawaran vendor</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToOrders">
          <span class="wp-stat-value">{{ kpis.confirmedCount }}</span>
          <span class="wp-stat-label">Pesanan dikonfirmasi</span>
          <span class="wp-stat-hint">Pesanan pembelian resmi</span>
        </button>
        <div class="wp-stat static">
          <span class="wp-stat-value">{{ formatIdr(kpis.totalConfirmedAmount) }}</span>
          <span class="wp-stat-label">Nilai pesanan dikonfirmasi</span>
          <span class="wp-stat-hint">Jumlah total pesanan pembelian</span>
        </div>
      </template>
    </div>

    <div class="section-head">
      <h2 class="wp-section-title mb-0">Dokumen terbaru</h2>
      <v-btn variant="text" color="primary" size="small" class="text-none" @click="navigateToOrders">Semua pesanan</v-btn>
    </div>
    <DataTable
      :columns="columns"
      :rows="kpis?.recentOrders ?? []"
      :loading="purchaseStore.isLoading"
      hide-pagination
      empty-icon="mdi-cart-outline"
      empty-title="Belum ada dokumen pembelian"
      empty-description="RFQ dan pesanan pembelian yang dibuat akan muncul di sini."
      @row-click="openOrderDetail"
    >
      <template #cell:documentNumber="{ value }"><span class="wp-code">{{ value }}</span></template>
      <template #cell:orderDate="{ value }">{{ formatDate(value) }}</template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.status" :label="STATUS_LABELS[item.status as PurchaseOrderStatus]" /></template>
      <template #cell:totalAmount="{ value }"><span class="wp-num wp-strong">{{ formatIdr(value) }}</span></template>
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
