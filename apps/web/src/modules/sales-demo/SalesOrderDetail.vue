<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const route = useRoute();
const router = useRouter();
const workspaceStore = useWorkspaceStore();

const orderId = computed(() => (route.params.id as string) || 'SO-001');

const orderData = computed(() => {
  if (orderId.value === 'SO-002') {
    return {
      orderNo: 'SO/2026/002',
      customer: 'CV Sinar Abadi',
      address: 'Jl. Pemuda No. 12, Surabaya, Jawa Timur',
      date: '18 Oktober 2026',
      paymentTerm: 'COD / Tunai Saat Terima',
      status: 'Draft',
      items: [
        { name: 'Kertas HVS A4 80gr PaperOne', qty: 50, price: 'Rp 58.000', subtotal: 'Rp 2.900.000' },
        { name: 'Tinta Printer Epson L3110 003 Set', qty: 10, price: 'Rp 380.000', subtotal: 'Rp 3.800.000' },
        { name: 'Buku Agenda Kerja Eksklusif A5', qty: 30, price: 'Rp 50.000', subtotal: 'Rp 1.500.000' },
      ],
      subtotal: 'Rp 8.200.000',
      tax: 'Rp 902.000',
      total: 'Rp 9.102.000',
    };
  }

  // Default SO-001
  return {
    orderNo: 'SO/2026/001',
    customer: 'PT Maju Bersama',
    address: 'Kawasan Industri Pulogadung Blok B No. 4, Jakarta Timur',
    date: '18 Oktober 2026',
    paymentTerm: 'Termin Net 30 Hari',
    status: 'Confirmed',
    items: [
      { name: 'Workstation Desktop Core i7 16GB SSD 512GB', qty: 1, price: 'Rp 12.000.000', subtotal: 'Rp 12.000.000' },
      { name: 'UPS APC 650VA Back-UPS', qty: 1, price: 'Rp 1.250.000', subtotal: 'Rp 1.250.000' },
      { name: 'Jasa Instalasi Jaringan & Konfigurasi OS', qty: 1, price: 'Rp 1.250.000', subtotal: 'Rp 1.250.000' },
    ],
    subtotal: 'Rp 14.500.000',
    tax: 'Rp 1.595.000',
    total: 'Rp 16.095.000',
  };
});

function backToOrders() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'orders',
    title: 'Orders',
    icon: 'mdi-clipboard-list-outline',
    path: '/sales/orders',
  });
  router.push('/sales/orders');
}
</script>

<template>
  <div class="order-detail-page pa-6">
    <!-- Breadcrumb & Back Link -->
    <div class="d-flex align-center ga-2 mb-4">
      <button
        type="button"
        class="back-btn d-flex align-center ga-1"
        @click="backToOrders"
      >
        <v-icon icon="mdi-arrow-left" size="16" />
        <span>Daftar Pesanan</span>
      </button>
      <span class="text-muted">/</span>
      <span class="font-weight-medium text-caption text-muted">{{ orderData.orderNo }}</span>
    </div>

    <!-- Header Actions Card -->
    <div class="detail-header-card pa-5 mb-5 d-flex flex-wrap align-center justify-space-between ga-3">
      <div>
        <div class="d-flex align-center ga-3 mb-1">
          <h2 class="order-title mb-0">{{ orderData.orderNo }}</h2>
          <ErpStatusChip :status="orderData.status" />
        </div>
        <p class="customer-subtitle mb-0">{{ orderData.customer }} · {{ orderData.date }}</p>
      </div>

      <div class="d-flex align-center ga-2">
        <button type="button" class="action-btn-secondary">
          <v-icon icon="mdi-printer-outline" size="16" class="mr-1" />
          <span>Cetak Surat Jalan</span>
        </button>
        <button type="button" class="action-btn-primary">
          <v-icon icon="mdi-email-send-outline" size="16" class="mr-1" />
          <span>Kirim Faktur</span>
        </button>
      </div>
    </div>

    <!-- 2-Column Info Grid -->
    <v-row class="mb-5">
      <v-col cols="12" md="6">
        <div class="info-card pa-4 h-100">
          <h3 class="section-title mb-3">Informasi Pelanggan</h3>
          <div class="info-row d-flex justify-space-between mb-2">
            <span class="info-label">Nama Badan Usaha:</span>
            <span class="info-value font-weight-semibold">{{ orderData.customer }}</span>
          </div>
          <div class="info-row d-flex justify-space-between mb-2">
            <span class="info-label">Alamat Pengiriman:</span>
            <span class="info-value text-end">{{ orderData.address }}</span>
          </div>
        </div>
      </v-col>

      <v-col cols="12" md="6">
        <div class="info-card pa-4 h-100">
          <h3 class="section-title mb-3">Ketentuan Pembayaran & Pajak</h3>
          <div class="info-row d-flex justify-space-between mb-2">
            <span class="info-label">Termin Pembayaran:</span>
            <span class="info-value">{{ orderData.paymentTerm }}</span>
          </div>
          <div class="info-row d-flex justify-space-between mb-2">
            <span class="info-label">Mata Uang Transaksi:</span>
            <span class="info-value">IDR (Rupiah Indonesia)</span>
          </div>
          <div class="info-row d-flex justify-space-between mb-2">
            <span class="info-label">Status Faktur Pajak:</span>
            <span class="info-value text-primary font-weight-medium">PPN 11% Faktur Standar</span>
          </div>
        </div>
      </v-col>
    </v-row>

    <!-- Product Line Items Table -->
    <div class="line-items-card pa-4 mb-5">
      <h3 class="section-title mb-3">Daftar Barang & Layanan</h3>
      <div class="table-responsive">
        <table class="line-items-table w-100">
          <thead>
            <tr>
              <th class="text-start">Nama Produk / Deskripsi</th>
              <th class="text-center" style="width: 100px;">Kuantitas</th>
              <th class="text-end" style="width: 160px;">Harga Satuan</th>
              <th class="text-end" style="width: 160px;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, idx) in orderData.items" :key="idx">
              <td class="font-weight-medium text-primary">{{ item.name }}</td>
              <td class="text-center">{{ item.qty }}</td>
              <td class="text-end">{{ item.price }}</td>
              <td class="text-end font-weight-semibold">{{ item.subtotal }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Financial Totals -->
      <div class="d-flex justify-end mt-4 pt-3 border-top-divider">
        <div class="totals-block" style="min-width: 260px;">
          <div class="d-flex justify-space-between mb-1 text-caption">
            <span class="text-muted">Subtotal:</span>
            <span>{{ orderData.subtotal }}</span>
          </div>
          <div class="d-flex justify-space-between mb-2 text-caption">
            <span class="text-muted">PPN (11%):</span>
            <span>{{ orderData.tax }}</span>
          </div>
          <div class="d-flex justify-space-between total-row pt-2">
            <span class="font-weight-bold">Total Pembayaran:</span>
            <span class="font-weight-bold text-primary">{{ orderData.total }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.order-detail-page {
  max-width: 1100px;
  margin: 0 auto;
}

.back-btn {
  background: transparent;
  border: none;
  font-size: 13px;
  color: var(--erp-text-secondary);
  cursor: pointer;
  padding: 0;
}

.back-btn:hover {
  color: var(--erp-primary);
  text-decoration: underline;
}

.back-btn:focus-visible,
.action-btn-secondary:focus-visible,
.action-btn-primary:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.detail-header-card,
.info-card,
.line-items-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
}

.order-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.customer-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.info-label {
  font-size: 13px;
  color: var(--erp-text-muted);
}

.info-value {
  font-size: 13px;
  color: var(--erp-text-primary);
  max-width: 60%;
}

.line-items-table th {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--erp-text-muted);
  padding: 8px 12px;
  border-bottom: 1px solid var(--erp-divider);
}

.line-items-table td {
  font-size: 13px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
}

.table-responsive {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.line-items-table {
  min-width: 540px;
}

.border-top-divider {
  border-top: 1px solid var(--erp-divider);
}

.total-row {
  border-top: 1px solid var(--erp-border);
  font-size: 14px;
}

@media (max-width: 600px) {
  .order-detail-page {
    padding: 12px !important;
  }
  .info-row {
    flex-direction: column !important;
    gap: 2px;
  }
  .info-value {
    max-width: 100% !important;
    text-align: start !important;
  }
}

.action-btn-secondary {
  height: 34px;
  padding: 0 14px;
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}

.action-btn-secondary:hover {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
}

.action-btn-primary {
  height: 34px;
  padding: 0 16px;
  background-color: var(--erp-primary);
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}

.action-btn-primary:hover {
  background-color: var(--erp-primary-hover);
}
</style>
