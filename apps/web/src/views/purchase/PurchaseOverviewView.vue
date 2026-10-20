<script setup lang="ts">
import { onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';
import type { PurchaseOrderListItemDto } from '@nusa-erp/core-manifest';

const router = useRouter();
const purchaseStore = usePurchaseStore();
const workspaceStore = useWorkspaceStore();

onMounted(async () => {
  await purchaseStore.fetchKpis();
});

const kpis = computed(() => purchaseStore.kpis);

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

function openOrderDetail(order: PurchaseOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-detail',
    recordId: order.id,
    title: order.documentNumber,
    icon: 'mdi-file-document-outline',
    path: `/purchase/orders/${order.id}`,
    closable: true,
  });
  router.push(`/purchase/orders/${order.id}`);
}

function navigateToRfqs() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'rfqs',
    title: 'Permintaan Penawaran (RFQ)',
    icon: 'mdi-file-document-edit-outline',
    path: '/purchase/rfqs',
    closable: true,
  });
  router.push('/purchase/rfqs');
}

function navigateToOrders() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'orders',
    title: 'Pesanan Pembelian (PO)',
    icon: 'mdi-shopping-outline',
    path: '/purchase/orders',
    closable: true,
  });
  router.push('/purchase/orders');
}

function navigateToPricelists() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'pricelists',
    title: 'Daftar Harga Vendor',
    icon: 'mdi-tag-multiple-outline',
    path: '/purchase/pricelists',
    closable: true,
  });
  router.push('/purchase/pricelists');
}

function createNewRfq() {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'rfq-new',
    title: 'RFQ Baru',
    icon: 'mdi-plus-box',
    path: '/purchase/orders/new',
    closable: true,
  });
  router.push('/purchase/orders/new');
}
</script>

<template>
  <div class="purchase-overview pa-6">
    <!-- Header -->
    <div class="d-flex align-center justify-space-between mb-6">
      <div>
        <h1 class="text-h5 font-weight-bold deep-sage--text mb-1">
          Ikhtisar Pengadaan & Pembelian
        </h1>
        <p class="text-body-2 text-medium-emphasis">
          Kelola permintaan penawaran (RFQ), konfirmasi pesanan (PO), dan referensi harga vendor
        </p>
      </div>
      <div class="d-flex gap-3">
        <v-btn
          color="primary"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium shadow-sm"
          @click="createNewRfq"
        >
          Buat RFQ Baru
        </v-btn>
      </div>
    </div>

    <LoadingState v-if="purchaseStore.isLoading && !kpis" message="Memuat metrik pengadaan..." />

    <template v-else-if="kpis">
      <!-- KPI Cards Row -->
      <v-row class="mb-6">
        <v-col cols="12" sm="6" md="3">
          <v-card
            class="kpi-card pa-4 rounded-lg cursor-pointer"
            elevation="0"
            border
            @click="navigateToRfqs"
          >
            <div class="d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold text-uppercase text-medium-emphasis">
                Draf RFQ
              </span>
              <v-avatar size="36" color="soft-sage" rounded="lg">
                <v-icon color="primary" size="20">mdi-file-document-edit-outline</v-icon>
              </v-avatar>
            </div>
            <div class="text-h4 font-weight-bold deep-sage--text mb-1">
              {{ kpis.draftCount }}
            </div>
            <div class="text-caption text-medium-emphasis">
              Permintaan harga belum dikirim
            </div>
          </v-card>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <v-card
            class="kpi-card pa-4 rounded-lg cursor-pointer"
            elevation="0"
            border
            @click="navigateToRfqs"
          >
            <div class="d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold text-uppercase text-medium-emphasis">
                RFQ Terkirim
              </span>
              <v-avatar size="36" color="blue-lighten-5" rounded="lg">
                <v-icon color="blue-darken-2" size="20">mdi-send-check-outline</v-icon>
              </v-avatar>
            </div>
            <div class="text-h4 font-weight-bold deep-sage--text mb-1">
              {{ kpis.rfqSentCount }}
            </div>
            <div class="text-caption text-medium-emphasis">
              Menunggu penawaran vendor
            </div>
          </v-card>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <v-card
            class="kpi-card pa-4 rounded-lg cursor-pointer"
            elevation="0"
            border
            @click="navigateToOrders"
          >
            <div class="d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold text-uppercase text-medium-emphasis">
                PO Terkonfirmasi
              </span>
              <v-avatar size="36" color="green-lighten-5" rounded="lg">
                <v-icon color="green-darken-2" size="20">mdi-check-decagram</v-icon>
              </v-avatar>
            </div>
            <div class="text-h4 font-weight-bold deep-sage--text mb-1">
              {{ kpis.confirmedCount }}
            </div>
            <div class="text-caption text-medium-emphasis">
              Pesanan resmi disetujui
            </div>
          </v-card>
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <v-card
            class="kpi-card pa-4 rounded-lg"
            elevation="0"
            border
          >
            <div class="d-flex justify-space-between align-center mb-2">
              <span class="text-caption font-weight-bold text-uppercase text-medium-emphasis">
                Total Belanja PO
              </span>
              <v-avatar size="36" color="amber-lighten-5" rounded="lg">
                <v-icon color="amber-darken-3" size="20">mdi-cash-multiple</v-icon>
              </v-avatar>
            </div>
            <div class="text-h5 font-weight-bold deep-sage--text mb-1">
              {{ formatIdr(kpis.totalConfirmedAmount) }}
            </div>
            <div class="text-caption text-medium-emphasis">
              Akumulasi PO terkonfirmasi
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- Quick Navigation & Recent Orders -->
      <v-row>
        <!-- Recent Purchase Documents -->
        <v-col cols="12" md="8">
          <v-card elevation="0" border rounded="lg" class="pa-4">
            <div class="d-flex align-center justify-space-between mb-4">
              <h2 class="text-subtitle-1 font-weight-bold deep-sage--text">
                Aktivitas Dokumen Terbaru
              </h2>
              <v-btn
                variant="text"
                size="small"
                color="primary"
                class="text-none font-weight-medium"
                @click="navigateToOrders"
              >
                Lihat Semua
              </v-btn>
            </div>

            <v-table v-if="kpis.recentOrders.length > 0" density="comfortable" hover>
              <thead>
                <tr>
                  <th class="text-left font-weight-bold">Nomor</th>
                  <th class="text-left font-weight-bold">Vendor</th>
                  <th class="text-left font-weight-bold">Tanggal</th>
                  <th class="text-left font-weight-bold">Status</th>
                  <th class="text-right font-weight-bold">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in kpis.recentOrders"
                  :key="item.id"
                  class="cursor-pointer"
                  @click="openOrderDetail(item)"
                >
                  <td class="font-weight-medium primary--text">
                    {{ item.documentNumber }}
                  </td>
                  <td>{{ item.vendorName }}</td>
                  <td class="text-medium-emphasis">{{ formatDate(item.orderDate) }}</td>
                  <td>
                    <v-chip
                      size="small"
                      :color="
                        item.status === 'CONFIRMED'
                          ? 'success'
                          : item.status === 'RFQ_SENT'
                          ? 'info'
                          : item.status === 'CANCELLED'
                          ? 'error'
                          : 'default'
                      "
                      variant="flat"
                      class="text-caption font-weight-medium"
                    >
                      {{
                        item.status === 'CONFIRMED'
                          ? 'Pesanan (PO)'
                          : item.status === 'RFQ_SENT'
                          ? 'RFQ Terkirim'
                          : item.status === 'CANCELLED'
                          ? 'Dibatalkan'
                          : 'Draf RFQ'
                      }}
                    </v-chip>
                  </td>
                  <td class="text-right font-weight-medium">
                    {{ formatIdr(item.totalAmount) }}
                  </td>
                </tr>
              </tbody>
            </v-table>

            <div v-else class="text-center py-8 text-medium-emphasis text-body-2">
              Belum ada riwayat dokumen pengadaan.
            </div>
          </v-card>
        </v-col>

        <!-- Procurement Short-cuts -->
        <v-col cols="12" md="4">
          <v-card elevation="0" border rounded="lg" class="pa-4 mb-4">
            <h2 class="text-subtitle-1 font-weight-bold deep-sage--text mb-3">
              Navigasi Cepat Pengadaan
            </h2>

            <v-list density="compact" nav class="pa-0">
              <v-list-item
                prepend-icon="mdi-file-document-edit-outline"
                title="Permintaan Penawaran (RFQ)"
                subtitle="Daftar draft dan pengajuan harga ke pemasok"
                rounded="lg"
                class="mb-2"
                @click="navigateToRfqs"
              />
              <v-list-item
                prepend-icon="mdi-shopping-outline"
                title="Pesanan Pembelian Resmi (PO)"
                subtitle="Daftar kontrak pengadaan yang telah disahkan"
                rounded="lg"
                class="mb-2"
                @click="navigateToOrders"
              />
              <v-list-item
                prepend-icon="mdi-tag-multiple-outline"
                title="Daftar Harga & Rekanan Vendor"
                subtitle="Katalog harga referensi dan ketentuan kuantitas minimal"
                rounded="lg"
                class="mb-2"
                @click="navigateToPricelists"
              />
            </v-list>
          </v-card>

          <!-- Integration Notice (Future Invoicing & Inventory) -->
          <v-card elevation="0" border rounded="lg" class="pa-4 bg-soft-sage">
            <div class="d-flex align-start gap-3">
              <v-icon color="primary" class="mt-1">mdi-information-outline</v-icon>
              <div>
                <div class="text-subtitle-2 font-weight-bold deep-sage--text">
                  Kesiapan Integrasi Fase Lanjutan
                </div>
                <div class="text-caption text-medium-emphasis mt-1">
                  Kontrak data terstandarisasi untuk <strong>Penerimaan Barang (Goods Receipt)</strong> dan <strong>Tagihan Vendor (3-Way Matching)</strong> telah dipersiapkan tanpa simulasi palsu.
                </div>
              </div>
            </div>
          </v-card>
        </v-col>
      </v-row>
    </template>
  </div>
</template>

<style scoped>
.purchase-overview {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.kpi-card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  background-color: #ffffff;
}

.kpi-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(52, 76, 64, 0.08) !important;
}

.deep-sage--text {
  color: #344c40;
}

.bg-soft-sage {
  background-color: #eaf3eb !important;
}

.gap-3 {
  gap: 12px;
}
</style>
