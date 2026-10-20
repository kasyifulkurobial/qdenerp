<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';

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

function openOrderDetail(id: string, docNum: string) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: id,
    title: docNum,
    icon: 'mdi-file-document-outline',
    path: `/sales/orders/${id}`,
    closable: true,
  });
  router.push(`/sales/orders/${id}`);
}
</script>

<template>
  <div class="sales-reports-view pa-4">
    <!-- PAGE HEADER -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold text-slate-800 mb-1">
          Laporan Kinerja Penjualan (Sales Reporting)
        </h1>
        <p class="text-body-2 text-slate-500 mb-0">
          Analisis metrik konversi penawaran, omzet penjualan terkonfirmasi, dan efektivitas tim komersial.
        </p>
      </div>
    </div>

    <!-- LOADING STATE -->
    <LoadingState v-if="salesStore.isLoading && !metrics" message="Menyiapkan data laporan penjualan..." />

    <template v-else-if="metrics">
      <!-- SUMMARY METRICS -->
      <v-row class="mb-4">
        <!-- Confirmed Revenue -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="stat-card pa-4" elevation="0">
            <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
              Total Omzet Penjualan
            </span>
            <div class="text-h5 font-weight-bold text-primary-dark mt-1">
              {{ formatIdr(metrics.totalConfirmedAmount) }}
            </div>
            <div class="text-caption text-slate-500 mt-1">
              Dari {{ metrics.totalConfirmedOrders }} pesanan terkonfirmasi
            </div>
          </v-card>
        </v-col>

        <!-- Pipeline Value -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="stat-card pa-4" elevation="0">
            <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
              Nilai Penawaran Terkirim
            </span>
            <div class="text-h5 font-weight-bold text-slate-800 mt-1">
              {{ formatIdr(metrics.totalSentQuotationsAmount) }}
            </div>
            <div class="text-caption text-slate-500 mt-1">
              {{ metrics.totalSentQuotations }} penawaran aktif menunggu konfirmasi
            </div>
          </v-card>
        </v-col>

        <!-- Conversion Rate -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="stat-card pa-4" elevation="0">
            <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
              Tingkat Konversi (Win Rate)
            </span>
            <div class="text-h5 font-weight-bold text-emerald-700 mt-1">
              {{ conversionRate }}%
            </div>
            <div class="text-caption text-slate-500 mt-1">
              Rasio penawaran yang berhasil dikonfirmasi
            </div>
          </v-card>
        </v-col>

        <!-- Cancellation Rate -->
        <v-col cols="12" sm="6" md="3">
          <v-card class="stat-card pa-4" elevation="0">
            <span class="text-caption font-weight-bold text-slate-500 text-uppercase">
              Tingkat Pembatalan
            </span>
            <div class="text-h5 font-weight-bold text-rose-700 mt-1">
              {{ cancellationRate }}%
            </div>
            <div class="text-caption text-slate-500 mt-1">
              {{ metrics.totalCancelledOrders }} dokumen dibatalkan
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- REPORT DETAILS -->
      <v-card class="stat-card pa-4" elevation="0">
        <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3">
          Transaksi Penjualan Terkini dalam Laporan
        </h2>

        <div v-if="metrics.recentOrders.length === 0" class="text-center py-6 text-slate-500">
          <p class="text-body-2 mb-0">Belum ada transaksi untuk dianalisis.</p>
        </div>

        <div v-else class="table-responsive">
          <table class="report-table">
            <thead>
              <tr>
                <th>No. Dokumen</th>
                <th>Nama Pelanggan</th>
                <th>Status</th>
                <th class="text-right">Total Transaksi</th>
                <th class="text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="order in metrics.recentOrders" :key="order.id">
                <td class="font-weight-bold text-slate-800">
                  {{ order.documentNumber }}
                </td>
                <td class="text-slate-700 font-weight-medium">
                  {{ order.customerName }}
                </td>
                <td>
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
                <td class="text-right font-weight-bold text-slate-800">
                  {{ formatIdr(order.totalAmount) }}
                </td>
                <td class="text-center">
                  <v-btn
                    size="x-small"
                    variant="tonal"
                    color="#79A88B"
                    class="text-none font-weight-bold"
                    @click="openOrderDetail(order.id, order.documentNumber)"
                  >
                    Rincian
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
.sales-reports-view {
  background-color: #FAFAF6;
  min-height: 100%;
}

.stat-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
}

.report-table {
  width: 100%;
  border-collapse: collapse;
}

.report-table th {
  background-color: #FAFAF6;
  color: #344C40;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  padding: 10px 12px;
  border-bottom: 2px solid #E5E9E4;
}

.report-table td {
  padding: 10px 12px;
  border-bottom: 1px solid #F0F4F1;
  vertical-align: middle;
  font-size: 0.875rem;
}

.text-slate-800 {
  color: #1E293B;
}

.text-slate-700 {
  color: #334155;
}

.text-slate-500 {
  color: #64748B;
}

.text-emerald-700 {
  color: #047857;
}

.text-rose-700 {
  color: #BE123C;
}

.text-primary-dark {
  color: #344C40;
}
</style>
