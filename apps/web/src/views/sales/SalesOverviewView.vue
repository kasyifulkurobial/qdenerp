<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';

const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();

onMounted(async () => {
  await salesStore.fetchDashboardMetrics();
});

const metrics = computed(() => salesStore.dashboardMetrics);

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
  <div class="sales-overview-view">
    <!-- TOP HEADER -->
    <div class="header-section d-flex align-center justify-space-between mb-5">
      <div>
        <h1 class="text-h5 font-weight-bold text-slate-800 mb-1">
          Ikhtisar Penjualan (Sales Overview)
        </h1>
        <p class="text-body-2 text-slate-500 mb-0">
          Ringkasan performa penawaran harga, pesanan penjualan aktif, dan omzet transaksi bisnis.
        </p>
      </div>
      <div class="d-flex align-center gap-2">
        <v-btn
          color="#79A88B"
          variant="flat"
          class="text-white text-none font-weight-bold"
          prepend-icon="mdi-plus"
          @click="navigateToNewQuotation"
        >
          Buat Penawaran Baru
        </v-btn>
        <v-btn
          variant="outlined"
          color="#79A88B"
          class="text-none font-weight-bold"
          prepend-icon="mdi-clipboard-list-outline"
          @click="navigateToOrders"
        >
          Lihat Semua Pesanan
        </v-btn>
      </div>
    </div>

    <!-- LOADING STATE -->
    <LoadingState v-if="salesStore.isLoading && !metrics" message="Memuat metrik penjualan..." />

    <template v-else-if="metrics">
      <!-- KPI CARDS GRID -->
      <v-row class="mb-5">
        <!-- Draft Quotations -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="kpi-card pa-4" elevation="0" @click="navigateToQuotations">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
                Draft Penawaran
              </span>
              <div class="kpi-icon-wrapper icon-amber">
                <v-icon color="#D97706" size="20">mdi-file-edit-outline</v-icon>
              </div>
            </div>
            <div class="text-h4 font-weight-bold text-slate-800 mb-1">
              {{ metrics.totalDraftQuotations }}
            </div>
            <div class="text-caption text-slate-500">
              Dokumen siap dikirim ke calon pelanggan
            </div>
          </v-card>
        </v-col>

        <!-- Sent Quotations -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="kpi-card pa-4" elevation="0" @click="navigateToQuotations">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
                Penawaran Terkirim
              </span>
              <div class="kpi-icon-wrapper icon-blue">
                <v-icon color="#0284C7" size="20">mdi-send-check-outline</v-icon>
              </div>
            </div>
            <div class="text-h4 font-weight-bold text-slate-800 mb-1">
              {{ metrics.totalSentQuotations }}
            </div>
            <div class="text-caption text-slate-500">
              Estimasi nilai: <strong>{{ formatIdr(metrics.totalSentQuotationsAmount) }}</strong>
            </div>
          </v-card>
        </v-col>

        <!-- Confirmed Orders -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="kpi-card pa-4 kpi-primary" elevation="0" @click="navigateToOrders">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
                Pesanan Terkonfirmasi
              </span>
              <div class="kpi-icon-wrapper icon-sage">
                <v-icon color="#344C40" size="20">mdi-check-decagram-outline</v-icon>
              </div>
            </div>
            <div class="text-h4 font-weight-bold text-primary-dark mb-1">
              {{ metrics.totalConfirmedOrders }}
            </div>
            <div class="text-caption font-weight-bold text-primary-dark">
              Total Omzet: {{ formatIdr(metrics.totalConfirmedAmount) }}
            </div>
          </v-card>
        </v-col>

        <!-- Cancelled Orders -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="kpi-card pa-4" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
                Dibatalkan
              </span>
              <div class="kpi-icon-wrapper icon-red">
                <v-icon color="#DC2626" size="20">mdi-cancel</v-icon>
              </div>
            </div>
            <div class="text-h4 font-weight-bold text-slate-800 mb-1">
              {{ metrics.totalCancelledOrders }}
            </div>
            <div class="text-caption text-slate-500">
              Pesanan / penawaran dibatalkan
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- RECENT DOCUMENTS SECTION -->
      <v-card class="recent-card pa-4" elevation="0">
        <div class="d-flex align-center justify-space-between mb-4">
          <div>
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-0">
              Dokumen Penjualan Terbaru
            </h2>
            <span class="text-caption text-slate-500">
              Transaksi penawaran dan pesanan yang terakhir diperbarui
            </span>
          </div>
          <v-btn
            variant="text"
            color="#79A88B"
            size="small"
            class="text-none font-weight-bold"
            append-icon="mdi-arrow-right"
            @click="navigateToOrders"
          >
            Lihat Semua Dokumen
          </v-btn>
        </div>

        <div v-if="metrics.recentOrders.length === 0" class="text-center py-6 text-slate-500">
          <v-icon size="36" color="#B4C7BC" class="mb-2">mdi-file-document-outline</v-icon>
          <p class="text-body-2 mb-0">Belum ada transaksi penjualan yang tercatat.</p>
        </div>

        <div v-else class="table-responsive">
          <table class="recent-table">
            <thead>
              <tr>
                <th>No. Dokumen</th>
                <th>Pelanggan</th>
                <th>Tanggal</th>
                <th class="text-right">Total Nilai</th>
                <th class="text-center">Status</th>
                <th class="text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="order in metrics.recentOrders" :key="order.id" class="table-row">
                <td class="font-weight-bold text-slate-800">
                  <a href="javascript:void(0)" class="doc-link" @click="openOrderDetail(order)">
                    {{ order.documentNumber }}
                  </a>
                </td>
                <td class="text-slate-700">
                  <div class="font-weight-medium">{{ order.customerName }}</div>
                  <div v-if="order.opportunityTitle" class="text-caption text-slate-500">
                    <v-icon size="12" class="mr-1">mdi-handshake-outline</v-icon>
                    {{ order.opportunityTitle }}
                  </div>
                </td>
                <td class="text-slate-600 text-caption">
                  {{ formatDate(order.quotationDate) }}
                </td>
                <td class="text-right font-weight-bold text-slate-800">
                  {{ formatIdr(order.totalAmount) }}
                </td>
                <td class="text-center">
                  <v-chip
                    size="x-small"
                    class="font-weight-bold text-uppercase"
                    :color="
                      order.status === 'CONFIRMED'
                        ? '#344C40'
                        : order.status === 'SENT'
                        ? '#0284C7'
                        : order.status === 'CANCELLED'
                        ? '#DC2626'
                        : '#D97706'
                    "
                    :variant="order.status === 'CONFIRMED' ? 'flat' : 'tonal'"
                    :class="{ 'text-white': order.status === 'CONFIRMED' }"
                  >
                    {{ order.status }}
                  </v-chip>
                </td>
                <td class="text-center">
                  <v-btn
                    size="x-small"
                    variant="tonal"
                    color="#79A88B"
                    class="text-none font-weight-bold"
                    @click="openOrderDetail(order)"
                  >
                    Buka
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </v-card>
    </template>
  </div>
</template>

<style scoped>
.sales-overview-view {
  padding: 16px;
}

.kpi-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s ease-in-out;
}

.kpi-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}

.kpi-primary {
  background-color: #EAF3EB;
  border: 1px solid #79A88B;
}

.kpi-icon-wrapper {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-amber {
  background-color: #FEF3C7;
}

.icon-blue {
  background-color: #E0F2FE;
}

.icon-sage {
  background-color: #D3E6D7;
}

.icon-red {
  background-color: #FEE2E2;
}

.text-primary-dark {
  color: #344C40;
}

.recent-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 10px;
}

.recent-table {
  width: 100%;
  border-collapse: collapse;
}

.recent-table th {
  background-color: #FAFAF6;
  color: #344C40;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  padding: 10px 12px;
  border-bottom: 2px solid #E5E9E4;
}

.recent-table td {
  padding: 10px 12px;
  border-bottom: 1px solid #F0F4F1;
  vertical-align: middle;
  font-size: 0.875rem;
}

.table-row:hover {
  background-color: #FAFCFA;
}

.doc-link {
  color: #79A88B;
  text-decoration: none;
}

.doc-link:hover {
  text-decoration: underline;
  color: #344C40;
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

.gap-2 {
  gap: 8px;
}
</style>
