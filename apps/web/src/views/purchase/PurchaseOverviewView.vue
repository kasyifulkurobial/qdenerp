<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { usePurchaseStore } from '@/stores/purchase';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import type { PurchaseOrderListItemDto, PurchaseOrderStatus } from '@nusa-erp/core-manifest';

const purchaseStore = usePurchaseStore();
const open = useTabNavigation('purchase');

onMounted(async () => {
  await purchaseStore.fetchKpis();
});

const kpis = computed(() => purchaseStore.kpis);
const authStore = useAuthStore();
const canCreate = computed(() => authStore.hasPermission('purchase.create'));
const canManagePrices = computed(() => authStore.hasPermission('purchase.pricelists.manage'));

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', width: '160px' },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'orderDate', label: 'Date', width: '130px' },
  { key: 'status', label: 'Status', width: '150px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
];

const STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'Draft RFQ',
  RFQ_SENT: 'RFQ sent',
  TO_APPROVE: 'To approve',
  CONFIRMED: 'Purchase order',
  CANCELLED: 'Cancelled',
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
  return new Date(dateStr).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function openOrderDetail(order: PurchaseOrderListItemDto) {
  open(`/purchase/orders/${order.id}`, order.documentNumber, 'mdi-file-document-outline', 'order-detail', order.id);
}

function navigateToRfqs() {
  open('/purchase/rfqs', 'Requests for Quotation', 'mdi-file-document-edit-outline', 'rfqs');
}

function navigateToOrders() {
  open('/purchase/orders', 'Purchase Orders', 'mdi-shopping-outline', 'orders');
}

function navigateToPricelists() {
  open('/purchase/pricelists', 'Vendor Pricelists', 'mdi-tag-multiple-outline', 'pricelists');
}

function createNewRfq() {
  open('/purchase/orders/new', 'New RFQ', 'mdi-plus-box', 'order-new');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Purchase overview" subtitle="RFQs and purchase orders by status, and the most recently updated documents.">
      <template #actions>
        <v-btn v-if="canManagePrices" variant="text" color="primary" class="text-none" @click="navigateToPricelists">Vendor Pricelists</v-btn>
        <v-btn variant="outlined" class="text-none" @click="navigateToOrders">Purchase Orders</v-btn>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="createNewRfq">New RFQ</v-btn>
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
          <span class="wp-stat-label">Draft RFQs</span>
          <span class="wp-stat-hint">Not sent to the vendor yet</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToRfqs">
          <span class="wp-stat-value">{{ kpis.rfqSentCount }}</span>
          <span class="wp-stat-label">RFQs sent</span>
          <span class="wp-stat-hint">Waiting for the vendor quotation</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToRfqs">
          <span class="wp-stat-value">{{ kpis.toApproveCount }}</span>
          <span class="wp-stat-label">To approve</span>
          <span class="wp-stat-hint">Above approval threshold</span>
        </button>
        <button type="button" class="wp-stat" @click="navigateToOrders">
          <span class="wp-stat-value">{{ kpis.confirmedCount }}</span>
          <span class="wp-stat-label">Confirmed orders</span>
          <span class="wp-stat-hint">Binding purchase orders</span>
        </button>
        <div class="wp-stat static">
          <span class="wp-stat-value">{{ formatIdr(kpis.totalConfirmedAmount) }}</span>
          <span class="wp-stat-label">Confirmed order value</span>
          <span class="wp-stat-hint">Untaxed total of confirmed POs</span>
        </div>
      </template>
    </div>

    <div class="section-head">
      <h2 class="wp-section-title mb-0">Recent documents</h2>
      <v-btn variant="text" color="primary" size="small" class="text-none" @click="navigateToOrders">All orders</v-btn>
    </div>
    <DataTable
      :columns="columns"
      :rows="kpis?.recentOrders ?? []"
      :loading="purchaseStore.isLoading"
      hide-pagination
      empty-icon="mdi-cart-outline"
      empty-title="No purchase documents yet"
      empty-description="RFQs and purchase orders you create appear here."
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
