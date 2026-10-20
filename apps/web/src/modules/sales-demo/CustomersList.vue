<script setup lang="ts">
import { ref, computed } from 'vue';

const searchQuery = ref('');

const customers = ref([
  { id: 'CUST-001', name: 'PT Maju Bersama', contact: 'Budi Santoso', email: 'procurement@majubersama.co.id', phone: '+62 21 8976-5432', city: 'Jakarta Timur', ordersCount: 14 },
  { id: 'CUST-002', name: 'CV Sinar Abadi', contact: 'Siti Rahmawati', email: 'admin@sinarabadi.com', phone: '+62 31 5678-1234', city: 'Surabaya', ordersCount: 8 },
  { id: 'CUST-003', name: 'PT Nusantara Jaya', contact: 'Hendro Wijaya', email: 'finance@nusantarajaya.id', phone: '+62 22 7654-3210', city: 'Bandung', ordersCount: 22 },
  { id: 'CUST-004', name: 'Toko Berkah Mandiri', contact: 'Haji Ahmad', email: 'berkahmandiri@gmail.com', phone: '+62 24 8456-7890', city: 'Semarang', ordersCount: 5 },
  { id: 'CUST-005', name: 'UD Bintang Timur', contact: 'Made Suastika', email: 'bintangtimur@balinet.id', phone: '+62 361 234-567', city: 'Denpasar', ordersCount: 11 },
]);

const filtered = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return customers.value;
  return customers.value.filter(
    (c) => c.name.toLowerCase().includes(q) || c.contact.toLowerCase().includes(q) || c.city.toLowerCase().includes(q),
  );
});
</script>

<template>
  <div class="customers-page pa-6">
    <div class="d-flex align-start justify-space-between mb-5">
      <div>
        <h2 class="page-title mb-1">Daftar Pelanggan & Mitra Usaha</h2>
        <p class="page-subtitle mb-0">Kelola direktori kontak pelanggan dan rekam jejak pesanan</p>
      </div>
    </div>

    <div class="list-card">
      <div class="search-bar px-4 py-3 d-flex align-center">
        <v-icon icon="mdi-magnify" size="18" color="var(--erp-text-muted)" class="mr-2" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Cari pelanggan, nama kontak, atau kota..."
          class="search-input"
        />
      </div>

      <div class="table-divider" />

      <div class="table-responsive">
        <table class="erp-table w-100">
          <thead>
            <tr>
              <th class="text-start">Nama Badan Usaha</th>
              <th class="text-start">Kontak Person</th>
              <th class="text-start">Email & Telepon</th>
              <th class="text-start">Kota / Wilayah</th>
              <th class="text-center" style="width: 120px;">Total Pesanan</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in filtered" :key="c.id">
              <td class="font-weight-bold text-primary">{{ c.name }}</td>
              <td class="font-weight-medium">{{ c.contact }}</td>
              <td class="text-caption">
                <div>{{ c.email }}</div>
                <div class="text-muted">{{ c.phone }}</div>
              </td>
              <td class="text-muted">{{ c.city }}</td>
              <td class="text-center font-weight-semibold">{{ c.ordersCount }} PO</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.customers-page {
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

.list-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
  overflow: hidden;
}

.search-input {
  width: 100%;
  border: none;
  background: transparent;
  outline: none;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.search-input:focus,
.search-input:focus-visible {
  outline: none !important;
  border: none !important;
  box-shadow: none !important;
}

.table-divider {
  height: 1px;
  background-color: var(--erp-divider);
}

.erp-table th {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--erp-text-muted);
  padding: 10px 16px;
  border-bottom: 1px solid var(--erp-divider);
}

.erp-table td {
  font-size: 13px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
}

.erp-table tr:hover {
  background-color: var(--erp-hover);
}
</style>
