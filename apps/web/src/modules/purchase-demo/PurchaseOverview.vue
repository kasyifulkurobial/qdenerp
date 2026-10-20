<script setup lang="ts">
import { ref } from 'vue';

const purchaseOrders = ref([
  { id: 'PO-2026-001', vendor: 'CV Maju Jaya Abadi', date: '18 Okt 2026', total: 'Rp 45.000.000', status: 'Diterima' },
  { id: 'PO-2026-002', vendor: 'PT Baja Prima Sakti', date: '16 Okt 2026', total: 'Rp 120.500.000', status: 'Proses Kirim' },
  { id: 'PO-2026-003', vendor: 'PT Surya Gemilang Logistik', date: '12 Okt 2026', total: 'Rp 18.250.000', status: 'Draft Tagihan' },
]);
</script>

<template>
  <div class="purchase-page pa-6">
    <div class="d-flex align-center justify-space-between mb-5">
      <div>
        <h1 class="page-title mb-1">Purchase & Procurement</h1>
        <p class="page-subtitle mb-0">Pengadaan barang operasional, purchase order vendor, dan tagihan masuk</p>
      </div>
      <div class="d-flex ga-2">
        <v-btn color="var(--erp-primary)" class="text-white text-none font-weight-bold" prepend-icon="mdi-plus">
          Buat PO Baru
        </v-btn>
      </div>
    </div>

    <!-- Stats -->
    <v-row class="mb-5">
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">PO AKTIF</span>
          <span class="stat-value d-block">12 Pesanan</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">MENUNGGU PENGIRIMAN</span>
          <span class="stat-value d-block">5 Kiriman</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">TOTAL PENGELUARAN BULAN INI</span>
          <span class="stat-value d-block text-primary">Rp 183.750.000</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">VENDOR AKTIF</span>
          <span class="stat-value d-block">24 Mitra</span>
        </div>
      </v-col>
    </v-row>

    <!-- PO Table -->
    <div class="purchase-table-card">
      <div class="table-header px-4 py-3 border-b">
        <h2 class="section-title mb-0">Pesanan Pembelian Terkini (Purchase Orders)</h2>
      </div>
      <v-table hover>
        <thead>
          <tr>
            <th>NO. PO</th>
            <th>VENDOR</th>
            <th>TANGGAL</th>
            <th>TOTAL NILAI</th>
            <th>STATUS</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="po in purchaseOrders" :key="po.id">
            <td class="font-weight-medium">{{ po.id }}</td>
            <td class="font-weight-bold">{{ po.vendor }}</td>
            <td>{{ po.date }}</td>
            <td class="font-weight-bold">{{ po.total }}</td>
            <td>
              <span class="status-chip">{{ po.status }}</span>
            </td>
          </tr>
        </tbody>
      </v-table>
    </div>
  </div>
</template>

<style scoped>
.purchase-page {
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

.purchase-table-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.status-chip {
  font-size: 11px;
  font-weight: 500;
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  padding: 2px 8px;
  border-radius: 4px;
}
</style>
