<script setup lang="ts">
import { ref, computed } from 'vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const searchQuery = ref('');

const quotations = ref([
  { id: 'SQ-001', code: 'SQ/2026/001', customer: 'PT Samudera Logistik Nusantara', date: '18 Okt 2026', total: 'Rp 28.400.000', status: 'Confirmed' },
  { id: 'SQ-002', code: 'SQ/2026/002', customer: 'CV Mega Perkasa Abadi', date: '17 Okt 2026', total: 'Rp 12.150.000', status: 'Pending' },
  { id: 'SQ-003', code: 'SQ/2026/003', customer: 'PT Sentosa Boga Raya', date: '16 Okt 2026', total: 'Rp 45.000.000', status: 'Draft' },
  { id: 'SQ-004', code: 'SQ/2026/004', customer: 'Toko Bangunan Sejahtera', date: '15 Okt 2026', total: 'Rp 7.800.000', status: 'Confirmed' },
]);

const filtered = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return quotations.value;
  return quotations.value.filter(
    (item) => item.code.toLowerCase().includes(q) || item.customer.toLowerCase().includes(q),
  );
});
</script>

<template>
  <div class="quotations-page pa-6">
    <div class="d-flex align-start justify-space-between mb-5">
      <div>
        <h2 class="page-title mb-1">Quotations (Penawaran Harga)</h2>
        <p class="page-subtitle mb-0">Kelola dokumen penawaran harga kepada calon klien</p>
      </div>

      <button type="button" class="btn-primary" disabled title="Tersedia pada fase berikutnya">
        + Buat Penawaran
      </button>
    </div>

    <div class="list-card">
      <div class="search-bar px-4 py-3 d-flex align-center">
        <v-icon icon="mdi-magnify" size="18" color="var(--erp-text-muted)" class="mr-2" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Cari nomor penawaran atau pelanggan..."
          class="search-input"
        />
      </div>

      <div class="table-divider" />

      <div class="table-responsive">
        <table class="erp-table w-100">
          <thead>
            <tr>
              <th class="text-start">Nomor SQ</th>
              <th class="text-start">Nama Pelanggan</th>
              <th class="text-start">Tanggal Dibuat</th>
              <th class="text-end">Total Penawaran</th>
              <th class="text-center" style="width: 140px;">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="q in filtered" :key="q.id">
              <td class="font-weight-bold text-primary">{{ q.code }}</td>
              <td class="font-weight-medium">{{ q.customer }}</td>
              <td class="text-muted">{{ q.date }}</td>
              <td class="text-end font-weight-semibold">{{ q.total }}</td>
              <td class="text-center">
                <ErpStatusChip :status="q.status" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.quotations-page {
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

.btn-primary {
  height: 38px;
  padding: 0 16px;
  background-color: var(--erp-primary);
  border: none;
  border-radius: var(--erp-radius-md);
  color: #FFFFFF;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  opacity: 0.7;
}

.btn-primary:focus-visible,
.search-input:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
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
