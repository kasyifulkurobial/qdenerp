<script setup lang="ts">
import { useWorkspaceStore } from '@/stores/workspace';
import { useRouter } from 'vue-router';

const workspaceStore = useWorkspaceStore();
const router = useRouter();

function openOrders() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'orders',
    title: 'Orders',
    icon: 'mdi-clipboard-list-outline',
    path: '/sales/orders',
  });
  router.push('/sales/orders');
}

function openQuotations() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotations',
    title: 'Quotations',
    icon: 'mdi-file-document-outline',
    path: '/sales/quotations',
  });
  router.push('/sales/quotations');
}

function openCustomers() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'customers',
    title: 'Customers',
    icon: 'mdi-account-group-outline',
    path: '/sales/customers',
  });
  router.push('/sales/customers');
}
</script>

<template>
  <div class="sales-overview-page pa-6">
    <!-- Header -->
    <div class="mb-5">
      <h2 class="overview-title mb-1">Ringkasan Operasional Penjualan</h2>
      <p class="overview-subtitle mb-0">Pantau pergerakan omzet, penawaran harga, dan aktivitas klien UMKM</p>
    </div>

    <!-- Quick Navigation Cards -->
    <v-row class="mb-6">
      <v-col cols="12" md="4">
        <div class="quick-nav-card pa-4 cursor-pointer" @click="openOrders">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="card-tag">PESANAN AKTIF</span>
            <v-icon icon="mdi-clipboard-list-outline" color="var(--erp-primary)" size="20" />
          </div>
          <div class="card-metric mb-1">128 Pesanan</div>
          <p class="card-desc mb-0">24 pesanan menunggu konfirmasi pembayaran</p>
        </div>
      </v-col>

      <v-col cols="12" md="4">
        <div class="quick-nav-card pa-4 cursor-pointer" @click="openQuotations">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="card-tag">PENAWARAN HARGA</span>
            <v-icon icon="mdi-file-document-outline" color="var(--erp-primary)" size="20" />
          </div>
          <div class="card-metric mb-1">35 Penawaran</div>
          <p class="card-desc mb-0">Estimasi pipeline Rp 142.500.000</p>
        </div>
      </v-col>

      <v-col cols="12" md="4">
        <div class="quick-nav-card pa-4 cursor-pointer" @click="openCustomers">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="card-tag">DATABASE PELANGGAN</span>
            <v-icon icon="mdi-account-group-outline" color="var(--erp-primary)" size="20" />
          </div>
          <div class="card-metric mb-1">86 Mitra Usaha</div>
          <p class="card-desc mb-0">Tersebar di Jabodetabek, Surabaya, Bandung</p>
        </div>
      </v-col>
    </v-row>

    <!-- Indonesian SME Sales Pipeline Highlights -->
    <div class="pipeline-card pa-5">
      <h3 class="section-title mb-3">Distribusi Status Pesanan Bulan Ini</h3>
      <div class="d-flex flex-wrap ga-4">
        <div class="status-summary-item pa-3">
          <span class="status-badge-dot bg-success mr-2" />
          <span class="text-caption font-weight-semibold">Confirmed: 82 Pesanan</span>
          <span class="text-caption text-muted ml-2">(64%)</span>
        </div>
        <div class="status-summary-item pa-3">
          <span class="status-badge-dot bg-warning mr-2" />
          <span class="text-caption font-weight-semibold">Pending: 24 Pesanan</span>
          <span class="text-caption text-muted ml-2">(19%)</span>
        </div>
        <div class="status-summary-item pa-3">
          <span class="status-badge-dot bg-info mr-2" />
          <span class="text-caption font-weight-semibold">Delivered: 18 Pesanan</span>
          <span class="text-caption text-muted ml-2">(14%)</span>
        </div>
        <div class="status-summary-item pa-3">
          <span class="status-badge-dot bg-draft mr-2" />
          <span class="text-caption font-weight-semibold">Draft: 4 Pesanan</span>
          <span class="text-caption text-muted ml-2">(3%)</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sales-overview-page {
  max-width: 1200px;
  margin: 0 auto;
}

.overview-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.overview-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.quick-nav-card,
.pipeline-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
  transition: all 0.15s ease-in-out;
}

.quick-nav-card:hover {
  background-color: var(--erp-hover);
  border-color: #CBD5CD;
  box-shadow: var(--erp-shadow-md);
}

.card-tag {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--erp-text-muted);
}

.card-metric {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.card-desc {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.status-summary-item {
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  display: flex;
  align-items: center;
}

.status-badge-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.bg-success { background-color: var(--erp-status-success); }
.bg-warning { background-color: var(--erp-status-warning); }
.bg-info { background-color: var(--erp-status-info); }
.bg-draft { background-color: var(--erp-text-muted); }
</style>
