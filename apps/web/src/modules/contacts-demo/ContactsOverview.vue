<script setup lang="ts">
import { ref } from 'vue';

const contacts = ref([
  { id: 'CNT-001', name: 'PT Surya Gemilang Logistik', type: 'Perusahaan B2B', phone: '+62 21 555-0192', email: 'procurement@suryagemilang.co.id', city: 'Jakarta Selatan' },
  { id: 'CNT-002', name: 'Bambang Sudirman', type: 'Kontak Personal', phone: '+62 812 3456 7890', email: 'bambang.s@gmail.com', city: 'Surabaya' },
  { id: 'CNT-003', name: 'CV Maju Jaya Abadi', type: 'Vendor / Pemasok', phone: '+62 22 710-3344', email: 'sales@majujaya.id', city: 'Bandung' },
  { id: 'CNT-004', name: 'PT Digital Solusi Nusantara', type: 'Klien Korporat', phone: '+62 21 890-1122', email: 'finance@diginusantara.com', city: 'Tangerang' },
]);
</script>

<template>
  <div class="contacts-page pa-6">
    <div class="d-flex align-center justify-space-between mb-5">
      <div>
        <h1 class="page-title mb-1">Contacts & Directory</h1>
        <p class="page-subtitle mb-0">Direktori terpusat kontak pelanggan, rekan bisnis, dan vendor Nusa ERP</p>
      </div>
      <div class="d-flex ga-2">
        <v-btn color="var(--erp-primary)" class="text-white text-none font-weight-bold" prepend-icon="mdi-plus">
          Tambah Kontak
        </v-btn>
      </div>
    </div>

    <!-- Stats -->
    <v-row class="mb-5">
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">TOTAL KONTAK</span>
          <span class="stat-value d-block">148 Kontak</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">PERUSAHAAN B2B</span>
          <span class="stat-value d-block">62 Entitas</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">VENDOR / PEMASOK</span>
          <span class="stat-value d-block">34 Rekanan</span>
        </div>
      </v-col>
      <v-col cols="12" md="3">
        <div class="stat-card pa-4">
          <span class="stat-label mb-1 d-block">KOTA CAKUPAN</span>
          <span class="stat-value d-block text-success">18 Kota</span>
        </div>
      </v-col>
    </v-row>

    <!-- Table of Contacts -->
    <div class="contacts-table-card">
      <div class="table-header px-4 py-3 border-b">
        <h2 class="section-title mb-0">Daftar Kontak Utama</h2>
      </div>
      <v-table hover>
        <thead>
          <tr>
            <th>KODE</th>
            <th>NAMA KONTAK / ENTITAS</th>
            <th>KATEGORI</th>
            <th>NO. TELEPON</th>
            <th>EMAIL</th>
            <th>KOTA</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in contacts" :key="c.id">
            <td class="font-weight-medium">{{ c.id }}</td>
            <td class="font-weight-bold">{{ c.name }}</td>
            <td>
              <span class="type-chip">{{ c.type }}</span>
            </td>
            <td>{{ c.phone }}</td>
            <td>{{ c.email }}</td>
            <td>{{ c.city }}</td>
          </tr>
        </tbody>
      </v-table>
    </div>
  </div>
</template>

<style scoped>
.contacts-page {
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

.contacts-table-card {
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

.type-chip {
  font-size: 11px;
  font-weight: 500;
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  padding: 2px 8px;
  border-radius: 4px;
}
</style>
