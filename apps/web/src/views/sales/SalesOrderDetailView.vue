<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import SalesStatusBar from './SalesStatusBar.vue';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import CancelOrderModal from './CancelOrderModal.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => salesStore.currentOrder);

// Dialogs
const isConfirmDialogOpen = ref(false);
const isCancelModalOpen = ref(false);

// Permissions
const canUpdate = computed(() => authStore.hasPermission('sales.update'));
const canConfirm = computed(() => authStore.hasPermission('sales.confirm'));
const canCancel = computed(() => authStore.hasPermission('sales.cancel'));

onMounted(async () => {
  await loadOrder();
});

async function loadOrder() {
  if (orderId.value) {
    const res = await salesStore.fetchOrderById(orderId.value);
    if (res) {
      // Ensure tab title matches document number
      workspaceStore.openTab({
        moduleId: 'sales',
        viewId: 'order-detail',
        recordId: res.id,
        title: res.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/sales/orders/${res.id}`,
        closable: true,
      });
    }
  }
}

const readonlyLines = computed<EditableOrderLine[]>(() => {
  if (!order.value?.lines) return [];
  return order.value.lines.map((l) => ({
    id: l.id,
    productId: l.productId,
    productNameSnapshot: l.productNameSnapshot,
    productSkuSnapshot: l.productSkuSnapshot,
    description: l.description || '',
    quantity: Number(l.quantity),
    uomId: l.uomId,
    uomNameSnapshot: l.uomNameSnapshot,
    unitPrice: Number(l.unitPrice),
    discountPercent: Number(l.discountPercent),
  }));
});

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
    month: 'long',
    day: 'numeric',
  });
}

function formatDateTime(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function navigateToEdit() {
  if (!order.value) return;
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-edit',
    recordId: order.value.id,
    title: `Edit ${order.value.documentNumber}`,
    icon: 'mdi-file-edit-outline',
    path: `/sales/orders/${order.value.id}/edit`,
    closable: true,
  });
  router.push(`/sales/orders/${order.value.id}/edit`);
}

function openCustomerContact() {
  if (!order.value?.customerId) return;
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-detail',
    recordId: order.value.customerId,
    title: `Kontak: ${order.value.customerName}`,
    icon: 'mdi-card-account-phone-outline',
    path: `/contacts/${order.value.customerId}`,
    closable: true,
  });
  router.push(`/contacts/${order.value.customerId}`);
}

function openOpportunity() {
  if (!order.value?.opportunityId) return;
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-detail',
    recordId: order.value.opportunityId,
    title: `Peluang: ${order.value.opportunityTitle || 'Detail'}`,
    icon: 'mdi-handshake-outline',
    path: `/crm/opportunities/${order.value.opportunityId}`,
    closable: true,
  });
  router.push(`/crm/opportunities/${order.value.opportunityId}`);
}

async function handleMarkAsSent() {
  if (!order.value) return;
  await salesStore.markAsSent(order.value.id);
  await loadOrder();
}

function promptConfirmOrder() {
  isConfirmDialogOpen.value = true;
}

async function executeConfirmOrder() {
  if (!order.value) return;
  await salesStore.confirmOrder(order.value.id);
  isConfirmDialogOpen.value = false;
  await loadOrder();
}

function promptCancelOrder() {
  isCancelModalOpen.value = true;
}

async function executeCancelOrder(reason: string) {
  if (!order.value) return;
  await salesStore.cancelOrder(order.value.id, reason);
  isCancelModalOpen.value = false;
  await loadOrder();
}
</script>

<template>
  <div class="sales-detail-container pa-4">
    <!-- LOADING -->
    <LoadingState v-if="salesStore.isLoading && !order" message="Memuat dokumen penjualan..." />

    <template v-else-if="order">
      <!-- TOP ACTION BAR -->
      <div class="d-flex flex-wrap align-center justify-space-between mb-4 gap-3">
        <div class="d-flex align-center gap-3">
          <div>
            <div class="d-flex align-center gap-2">
              <h1 class="text-h5 font-weight-bold text-slate-800 mb-0">
                {{ order.documentNumber }}
              </h1>
              <v-chip size="x-small" variant="outlined" color="#79A88B" class="font-weight-bold">
                Versi {{ order.version }}
              </v-chip>
            </div>
            <p class="text-caption text-slate-500 mb-0">
              Dibuat pada {{ formatDate(order.createdAt) }} oleh
              <span class="font-weight-medium">{{ order.creatorName || 'Sistem' }}</span>
            </p>
          </div>
        </div>

        <!-- ACTION BUTTONS -->
        <div class="d-flex align-center gap-2">
          <!-- Edit button -->
          <v-btn
            v-if="canUpdate && (order.status === 'DRAFT' || order.status === 'SENT')"
            variant="outlined"
            color="#79A88B"
            prepend-icon="mdi-pencil-outline"
            class="text-none font-weight-bold"
            @click="navigateToEdit"
          >
            Edit Dokumen
          </v-btn>

          <!-- Mark as Sent button -->
          <v-btn
            v-if="canUpdate && order.status === 'DRAFT'"
            variant="tonal"
            color="sky-darken-3"
            prepend-icon="mdi-send-outline"
            class="text-none font-weight-bold"
            :loading="salesStore.isLoading"
            @click="handleMarkAsSent"
          >
            Tandai Terkirim
          </v-btn>

          <!-- Confirm Order button -->
          <v-btn
            v-if="canConfirm && (order.status === 'DRAFT' || order.status === 'SENT')"
            variant="flat"
            color="#344C40"
            prepend-icon="mdi-check-decagram-outline"
            class="text-white text-none font-weight-bold"
            :loading="salesStore.isLoading"
            @click="promptConfirmOrder"
          >
            Konfirmasi Pesanan Resmi
          </v-btn>

          <!-- Cancel button -->
          <v-btn
            v-if="canCancel && order.status !== 'CANCELLED'"
            variant="text"
            color="red-darken-1"
            prepend-icon="mdi-cancel"
            class="text-none font-weight-medium"
            @click="promptCancelOrder"
          >
            Batalkan
          </v-btn>
        </div>
      </div>

      <!-- STATUS RIBBON -->
      <div class="mb-4">
        <SalesStatusBar
          :status="order.status"
          :cancel-reason="order.cancelReason"
          :cancelled-at="order.cancelledAt"
        />
      </div>

      <v-row>
        <!-- LEFT: DOCUMENT CARDS -->
        <v-col cols="12" md="8">
          <!-- CUSTOMER SNAPSHOT CARD -->
          <v-card class="detail-card pa-4 mb-4" elevation="0">
            <div class="d-flex align-center justify-space-between mb-3">
              <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-0">
                Data Pembeli / Pelanggan
              </h2>
              <v-btn
                v-if="order.customerId"
                variant="text"
                color="#79A88B"
                size="small"
                class="text-none font-weight-bold"
                append-icon="mdi-open-in-new"
                @click="openCustomerContact"
              >
                Lihat Kontak Master
              </v-btn>
            </div>

            <v-row dense>
              <v-col cols="12" sm="6">
                <div class="info-group mb-2">
                  <span class="info-label">Nama Pelanggan</span>
                  <span class="info-value font-weight-bold text-slate-800">
                    {{ order.customerName }}
                  </span>
                </div>
                <div class="info-group mb-2">
                  <span class="info-label">Email</span>
                  <span class="info-value text-slate-700">
                    {{ order.customerEmailSnapshot || '—' }}
                  </span>
                </div>
                <div class="info-group">
                  <span class="info-label">Telepon</span>
                  <span class="info-value text-slate-700">
                    {{ order.customerPhoneSnapshot || '—' }}
                  </span>
                </div>
              </v-col>

              <v-col cols="12" sm="6">
                <div class="info-group mb-2">
                  <span class="info-label">Alamat Penagihan & Pengiriman</span>
                  <p class="info-value text-slate-700 mb-0" style="white-space: pre-line;">
                    {{ order.customerAddressSnapshot || 'Alamat tidak dicatat.' }}
                  </p>
                </div>

                <!-- Opportunity Link -->
                <div v-if="order.opportunityId" class="mt-3 pa-2 rounded opp-banner">
                  <div class="text-caption font-weight-bold text-slate-600 mb-1">
                    Terkait Peluang CRM:
                  </div>
                  <div class="d-flex align-center justify-space-between">
                    <span class="text-body-2 font-weight-bold text-slate-800">
                      {{ order.opportunityTitle || order.opportunity?.title || 'Peluang CRM' }}
                    </span>
                    <v-btn
                      variant="text"
                      color="#79A88B"
                      size="x-small"
                      class="text-none font-weight-bold"
                      @click="openOpportunity"
                    >
                      Buka
                    </v-btn>
                  </div>
                </div>
              </v-col>
            </v-row>
          </v-card>

          <!-- ORDER LINES (READONLY) -->
          <div class="mb-4">
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-2">
              Daftar Barang & Layanan
            </h2>
            <SalesOrderLines :model-value="readonlyLines" readonly />
          </div>

          <!-- NOTES & TERMS -->
          <v-card class="detail-card pa-4 mb-4" elevation="0">
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3">
              Catatan & Syarat Ketentuan
            </h2>

            <v-row dense>
              <v-col cols="12" sm="6">
                <div class="info-group">
                  <span class="info-label">Catatan Pesanan</span>
                  <p class="text-body-2 text-slate-700 mb-0" style="white-space: pre-line;">
                    {{ order.notes || 'Tidak ada catatan khusus.' }}
                  </p>
                </div>
              </v-col>
              <v-col cols="12" sm="6">
                <div class="info-group">
                  <span class="info-label">Syarat & Ketentuan</span>
                  <p class="text-body-2 text-slate-700 mb-0" style="white-space: pre-line;">
                    {{ order.termsAndConditions || 'Tidak ada syarat khusus.' }}
                  </p>
                </div>
              </v-col>
            </v-row>
          </v-card>
        </v-col>

        <!-- RIGHT: FINANCIAL & AUDIT SIDEBAR -->
        <v-col cols="12" md="4">
          <!-- FINANCIAL SUMMARY -->
          <v-card class="detail-card pa-4 mb-4" elevation="0">
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3 pb-2 border-b">
              Ringkasan Pembayaran
            </h2>

            <div class="d-flex justify-space-between mb-2">
              <span class="text-body-2 text-slate-600">Subtotal Kotor</span>
              <span class="text-body-2 font-weight-medium text-slate-800">
                {{ formatIdr(order.subtotal) }}
              </span>
            </div>

            <div class="d-flex justify-space-between mb-2">
              <span class="text-body-2 text-slate-600">Total Potongan Diskon</span>
              <span class="text-body-2 font-weight-medium text-rose-600">
                - {{ formatIdr(order.discountTotal) }}
              </span>
            </div>

            <v-divider class="my-3" />

            <div class="d-flex justify-space-between align-center mb-1">
              <div>
                <span class="text-h6 font-weight-bold text-primary-dark d-block">
                  Total Tagihan
                </span>
                <span class="text-caption text-slate-500">Mata Uang {{ order.currencyCode }}</span>
              </div>
              <span class="text-h5 font-weight-bold text-primary-dark">
                {{ formatIdr(order.totalAmount) }}
              </span>
            </div>
          </v-card>

          <!-- METADATA & AUDIT HISTORY -->
          <v-card class="detail-card pa-4" elevation="0">
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3 pb-2 border-b">
              Informasi Audit & Dokumen
            </h2>

            <div class="info-group mb-2">
              <span class="info-label">Tanggal Penawaran</span>
              <span class="info-value text-slate-700">{{ formatDate(order.quotationDate) }}</span>
            </div>

            <div class="info-group mb-2">
              <span class="info-label">Tanggal Kedaluwarsa</span>
              <span class="info-value text-slate-700">{{ formatDate(order.expirationDate) }}</span>
            </div>

            <div v-if="order.confirmedAt" class="info-group mb-2">
              <span class="info-label">Waktu Konfirmasi</span>
              <span class="info-value text-emerald-700 font-weight-medium">
                {{ formatDateTime(order.confirmedAt) }}
              </span>
            </div>

            <div v-if="order.cancelledAt" class="info-group mb-2">
              <span class="info-label">Waktu Pembatalan</span>
              <span class="info-value text-rose-700 font-weight-medium">
                {{ formatDateTime(order.cancelledAt) }}
              </span>
            </div>

            <div v-if="order.cancelReason" class="info-group mb-2">
              <span class="info-label">Alasan Pembatalan</span>
              <span class="info-value text-rose-700 italic">"{{ order.cancelReason }}"</span>
            </div>

            <div class="info-group mb-2">
              <span class="info-label">Terakhir Diperbarui</span>
              <span class="info-value text-slate-700">{{ formatDateTime(order.updatedAt) }}</span>
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- CONFIRM ORDER DIALOG -->
      <ConfirmDialog
        v-model="isConfirmDialogOpen"
        title="Konfirmasi Pesanan Penjualan"
        :message="`Apakah Anda yakin ingin mengonfirmasi dokumen ${order.documentNumber} menjadi Pesanan Penjualan resmi?`"
        confirm-text="Konfirmasi Sekarang"
        confirm-color="#344C40"
        @confirm="executeConfirmOrder"
      />

      <!-- CANCEL ORDER MODAL -->
      <CancelOrderModal
        v-model="isCancelModalOpen"
        :document-number="order.documentNumber"
        :loading="salesStore.isLoading"
        @confirm="executeCancelOrder"
      />
    </template>
  </div>
</template>

<style scoped>
.sales-detail-container {
  background-color: #FAFAF6;
  min-height: 100%;
}

.detail-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
}

.opp-banner {
  background-color: #F8FAF9;
  border: 1px dashed #79A88B;
}

.info-label {
  display: block;
  font-size: 0.75rem;
  font-weight: 600;
  color: #64748B;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 2px;
}

.info-value {
  font-size: 0.875rem;
}

.text-slate-800 {
  color: #1E293B;
}

.text-slate-700 {
  color: #334155;
}

.text-slate-600 {
  color: #475569;
}

.text-slate-500 {
  color: #64748B;
}

.text-rose-600 {
  color: #E11D48;
}

.text-rose-700 {
  color: #BE123C;
}

.text-emerald-700 {
  color: #047857;
}

.text-primary-dark {
  color: #344C40;
}

.border-b {
  border-bottom: 1px solid #E5E9E4;
}

.gap-2 {
  gap: 8px;
}

.gap-3 {
  gap: 12px;
}
</style>
