<script setup lang="ts">
import { ref } from 'vue';

const metrics = ref([
  { title: 'PROYEKSI PENDAPATAN Q4', val: 'Rp 1.450.000.000', change: '+18.4% vs target' },
  { title: 'ACCURACY PREDIKSI AI', val: '94.2%', change: 'Machine Learning Model v2' },
  { title: 'CHURN RISK ACCOUNTS', val: '3 Akun', change: 'Perlu perhatian khusus' },
  { title: 'POTENSI CROSS-SELL', val: 'Rp 320.000.000', change: '8 Peluang teridentifikasi' },
]);
</script>

<template>
  <div class="analytics-page pa-6">
    <div class="d-flex align-center justify-space-between mb-5">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <h1 class="page-title mb-0">Advanced Analytics & AI Forecasting</h1>
          <span class="enterprise-chip">ENTERPRISE</span>
        </div>
        <p class="page-subtitle mb-0">Analitik prediktif bisnis, proyeksi pendapatan, dan konsolidasi dasbor eksekutif AI</p>
      </div>
      <div class="d-flex ga-2">
        <v-btn color="var(--erp-primary)" class="text-white text-none font-weight-bold" prepend-icon="mdi-export">
          Ekspor Analisis
        </v-btn>
      </div>
    </div>

    <!-- AI Metric Cards -->
    <v-row class="mb-5">
      <v-col v-for="m in metrics" :key="m.title" cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">{{ m.title }}</span>
          <span class="stat-value d-block mb-1">{{ m.val }}</span>
          <span class="stat-change text-caption text-success font-weight-medium">{{ m.change }}</span>
        </div>
      </v-col>
    </v-row>

    <!-- Forecast Insight Box -->
    <div class="insight-card pa-5">
      <div class="d-flex align-center ga-3 mb-3">
        <v-icon icon="mdi-chart-line" size="24" color="var(--erp-primary)" />
        <h2 class="section-title mb-0">Rangkuman Proyeksi Bisnis Cerdas</h2>
      </div>
      <p class="insight-text mb-0">
        Berdasarkan data histori pesanan penjualan (Sales) dan tren pesanan pembelian (Purchase) selama 6 bulan terakhir, sistem memprediksi peningkatan permintaan sebesar 22% pada kategori Produk Fast-Moving. Disarankan menambah kuota pengadaan vendor utama sebelum minggu ke-3 bulan depan.
      </p>
    </div>
  </div>
</template>

<style scoped>
.analytics-page {
  width: 100%;
}

.page-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.enterprise-chip {
  font-size: 11px;
  font-weight: 700;
  background-color: #EDE9FE;
  color: #6D28D9;
  padding: 2px 8px;
  border-radius: 9999px;
  letter-spacing: 0.04em;
}

.stat-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.stat-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-text-muted);
  letter-spacing: 0.04em;
}

.stat-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.insight-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.section-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.insight-text {
  font-size: 13px;
  color: var(--erp-text-secondary);
  line-height: 1.6;
}
</style>
