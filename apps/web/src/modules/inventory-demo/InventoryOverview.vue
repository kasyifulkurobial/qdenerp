<script setup lang="ts">
// Inventory Overview Demo
</script>

<template>
  <div class="inventory-overview-page pa-6">
    <div class="mb-5">
      <h2 class="page-title mb-1">Manajemen Persediaan & Pergudangan</h2>
      <p class="page-subtitle mb-0">Pantau pergerakan stok multi-gudang dan reorder point produk</p>
    </div>

    <!-- Stock KPI Cards -->
    <v-row class="mb-5">
      <v-col cols="12" md="4">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">TOTAL SKU TERDAFTAR</span>
          <span class="stat-value d-block">412 Barang</span>
          <span class="stat-hint text-caption text-muted">98% stok dalam batas aman</span>
        </div>
      </v-col>
      <v-col cols="12" md="4">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">PERINGATAN STOK MINIMUM</span>
          <span class="stat-value d-block text-warning">8 Produk</span>
          <span class="stat-hint text-caption text-muted">Perlu reorder minggu ini</span>
        </div>
      </v-col>
      <v-col cols="12" md="4">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">VALUASI STOK AKTIF</span>
          <span class="stat-value d-block">Rp 318,4 Jt</span>
          <span class="stat-hint text-caption text-muted">Gudang Utama & Cabang</span>
        </div>
      </v-col>
    </v-row>
  </div>
</template>

<style scoped>
.inventory-overview-page {
  max-width: 1200px;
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

.stat-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
}

.stat-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--erp-text-muted);
}

.stat-value {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.text-warning {
  color: var(--erp-status-warning);
}
</style>
