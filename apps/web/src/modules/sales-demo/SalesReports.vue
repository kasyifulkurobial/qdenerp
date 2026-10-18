<script setup lang="ts">
// Reports demonstration view
</script>

<template>
  <div class="reports-page pa-6">
    <div class="mb-5">
      <h2 class="page-title mb-1">Laporan Penjualan & Performa</h2>
      <p class="page-subtitle mb-0">Analisis kinerja penjualan, tren pendapatan kotor, dan rekapitulasi PPN</p>
    </div>

    <div class="report-box pa-6 text-center">
      <v-icon icon="mdi-chart-box-outline" size="48" color="var(--erp-primary)" class="mb-3" />
      <h3 class="box-title mb-1">Laporan Rekapitulasi Q4 2026</h3>
      <p class="box-desc mb-4">
        Total Transaksi Terverifikasi: <strong>Rp 148.500.000</strong> · Rata-rata Nilai Pesanan: <strong>Rp 1.160.000</strong>
      </p>
      <div class="d-inline-flex align-center ga-2">
        <button type="button" class="btn-report" disabled>Export Excel</button>
        <button type="button" class="btn-report" disabled>Export PDF</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reports-page {
  max-width: 1000px;
  margin: 0 auto;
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

.report-box {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-sm);
}

.box-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.box-desc {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.btn-report {
  padding: 6px 14px;
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
  color: var(--erp-text-muted);
  cursor: not-allowed;
}

.btn-report:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
