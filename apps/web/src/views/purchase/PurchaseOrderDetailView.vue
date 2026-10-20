<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import RecordStatusBar, { type DocumentStage } from '@/components/common/RecordStatusBar.vue';
import RecordSmartButtons, { type SmartButtonConfig } from '@/components/common/RecordSmartButtons.vue';
import PurchaseOrderLines, { type EditablePurchaseOrderLine } from './PurchaseOrderLines.vue';
import CancelPurchaseOrderModal from './CancelPurchaseOrderModal.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => purchaseStore.currentOrder);

// Dialogs
const isConfirmDialogOpen = ref(false);
const isCancelModalOpen = ref(false);
const isAlternativeDialogOpen = ref(false);
const targetVendorId = ref('');
const alternativeNotes = ref('');

// Permissions
const canUpdate = computed(() => authStore.hasPermission('purchase.update'));
const canConfirm = computed(() => authStore.hasPermission('purchase.confirm'));
const canCancel = computed(() => authStore.hasPermission('purchase.cancel'));
const canCreate = computed(() => authStore.hasPermission('purchase.create'));

const documentStages: DocumentStage[] = [
  { key: 'DRAFT', label: 'Draf RFQ', icon: 'mdi-file-document-edit-outline' },
  { key: 'RFQ_SENT', label: 'RFQ Terkirim', icon: 'mdi-send-check-outline' },
  { key: 'CONFIRMED', label: 'Pesanan (PO)', icon: 'mdi-check-decagram-outline' },
  { key: 'CANCELLED', label: 'Dibatalkan', icon: 'mdi-cancel' },
];

onMounted(async () => {
  await loadOrder();
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  }
});

async function loadOrder() {
  if (orderId.value) {
    const res = await purchaseStore.fetchOrderById(orderId.value);
    if (res) {
      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: res.id,
        title: res.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/purchase/orders/${res.id}`,
        closable: true,
      });
    }
  }
}

const isRfq = computed(() => {
  return order.value?.status === 'DRAFT' || order.value?.status === 'RFQ_SENT';
});

const readonlyLines = computed<EditablePurchaseOrderLine[]>(() => {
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
    leadTimeDays: l.leadTimeDays ? Number(l.leadTimeDays) : undefined,
  }));
});

// Smart Buttons Integration Config
const smartButtons = computed<SmartButtonConfig[]>(() => {
  if (!order.value) return [];

  const buttons: SmartButtonConfig[] = [
    {
      id: 'vendor',
      label: 'Vendor',
      icon: 'mdi-domain',
      count: 1,
      targetPath: `/contacts?search=${encodeURIComponent(order.value.vendorNameSnapshot)}`,
      tooltip: 'Buka profil master data vendor',
    },
  ];

  if (order.value.alternativeGroupId) {
    buttons.push({
      id: 'alternatives',
      label: 'Alternatif RFQ',
      icon: 'mdi-compare-horizontal',
      count: 2, // Grouped comparison
      targetPath: `/purchase/comparison/${order.value.alternativeGroupId}`,
      tooltip: 'Bandingkan penawaran vendor side-by-side',
    });
  }

  // Future Integration Smart Buttons (Strictly per Phase 9 Guidelines: no fake records, clearly disabled)
  buttons.push({
    id: 'receipts',
    label: 'Penerimaan',
    icon: 'mdi-package-variant-closed',
    count: 0,
    disabled: true,
    disabledReason: 'Integrasi modul Inventori (Goods Receipt) akan hadir pada Fase 11',
    tooltip: 'Penerimaan barang fisik dari pemasok',
  });

  buttons.push({
    id: 'bills',
    label: 'Tagihan Vendor',
    icon: 'mdi-receipt-text-outline',
    count: 0,
    disabled: true,
    disabledReason: 'Integrasi modul Tagihan & Akuntansi (Vendor Bill) akan hadir pada Fase 10',
    tooltip: 'Faktur tagihan vendor dan pencocokan 3-way matching',
  });

  return buttons;
});

const vendorOptions = computed(() => {
  return contactsStore.contacts
    .filter((c) => c.isVendor && c.id !== order.value?.vendorId)
    .map((c) => ({
      id: c.id,
      name: c.name,
      displayName: c.email ? `${c.name} (${c.email})` : c.name,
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

function navigateToEdit() {
  if (!order.value) return;
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-edit',
    recordId: order.value.id,
    title: `Edit ${order.value.documentNumber}`,
    icon: 'mdi-pencil',
    path: `/purchase/orders/${order.value.id}/edit`,
    closable: true,
  });
  router.push(`/purchase/orders/${order.value.id}/edit`);
}

async function handleMarkAsSent() {
  if (!order.value) return;
  await purchaseStore.markAsSent(order.value.id);
}

async function handleConfirmOrder() {
  if (!order.value) return;
  await purchaseStore.confirmOrder(order.value.id);
  isConfirmDialogOpen.value = false;
}

function handleOpenCancel() {
  isCancelModalOpen.value = true;
}

async function handleConfirmCancel(reason: string) {
  if (!order.value) return;
  await purchaseStore.cancelOrder(order.value.id, reason);
  isCancelModalOpen.value = false;
}

function handleOpenAlternative() {
  targetVendorId.value = '';
  alternativeNotes.value = '';
  isAlternativeDialogOpen.value = true;
}

async function handleCreateAlternative() {
  if (!order.value || !targetVendorId.value) return;
  try {
    const newAlt = await purchaseStore.createAlternative({
      sourceRfqId: order.value.id,
      targetVendorId: targetVendorId.value,
      notes: alternativeNotes.value.trim() || undefined,
    });
    isAlternativeDialogOpen.value = false;

    workspaceStore.openTab({
      moduleId: 'purchase',
      viewId: 'order-detail',
      recordId: newAlt.id,
      title: newAlt.documentNumber,
      icon: 'mdi-file-document-outline',
      path: `/purchase/orders/${newAlt.id}`,
      closable: true,
    });
    router.push(`/purchase/orders/${newAlt.id}`);
  } catch {
    // Handled in store
  }
}

function navigateToComparison() {
  if (!order.value?.alternativeGroupId) return;
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'price-comparison',
    title: 'Perbandingan Harga Penawaran',
    icon: 'mdi-compare-horizontal',
    path: `/purchase/comparison/${order.value.alternativeGroupId}`,
    closable: true,
  });
  router.push(`/purchase/comparison/${order.value.alternativeGroupId}`);
}

function printDocumentPdf() {
  if (!order.value) return;
  const url = purchaseApiService.getPdfDownloadUrl(
    order.value.id,
    isRfq.value ? 'rfq' : 'po',
  );
  window.open(url, '_blank');
}
</script>

<template>
  <div class="purchase-order-detail pa-6">
    <LoadingState v-if="purchaseStore.isLoading && !order" message="Memuat dokumen pembelian..." />

    <template v-else-if="order">
      <!-- Top Action Ribbon -->
      <div class="d-flex flex-wrap align-center justify-space-between gap-3 mb-4 pb-4 border-b">
        <!-- Left: Action Buttons -->
        <div class="d-flex flex-wrap align-center gap-2">
          <!-- Edit Action -->
          <v-btn
            v-if="canUpdate && (order.status === 'DRAFT' || order.status === 'RFQ_SENT')"
            color="primary"
            variant="flat"
            prepend-icon="mdi-pencil-outline"
            class="text-none font-weight-medium shadow-sm"
            @click="navigateToEdit"
          >
            Edit Dokumen
          </v-btn>

          <!-- Mark As Sent Action -->
          <v-btn
            v-if="canUpdate && order.status === 'DRAFT'"
            color="info"
            variant="tonal"
            prepend-icon="mdi-send-outline"
            class="text-none font-weight-medium"
            :loading="purchaseStore.isLoading"
            @click="handleMarkAsSent"
          >
            Tandai RFQ Terkirim
          </v-btn>

          <!-- Confirm Order Action -->
          <v-btn
            v-if="canConfirm && (order.status === 'DRAFT' || order.status === 'RFQ_SENT')"
            color="success"
            variant="flat"
            prepend-icon="mdi-check-decagram-outline"
            class="text-none font-weight-medium shadow-sm"
            @click="isConfirmDialogOpen = true"
          >
            Konfirmasi Pesanan (PO)
          </v-btn>

          <!-- Create Alternative RFQ -->
          <v-btn
            v-if="canCreate && (order.status === 'DRAFT' || order.status === 'RFQ_SENT')"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-content-copy"
            class="text-none font-weight-medium"
            @click="handleOpenAlternative"
          >
            Buat Alternatif RFQ
          </v-btn>

          <!-- Compare Prices if in alternative group -->
          <v-btn
            v-if="order.alternativeGroupId"
            color="primary"
            variant="tonal"
            prepend-icon="mdi-compare-horizontal"
            class="text-none font-weight-medium"
            @click="navigateToComparison"
          >
            Bandingkan Penawaran
          </v-btn>

          <!-- Print PDF Action -->
          <v-btn
            variant="outlined"
            color="secondary"
            prepend-icon="mdi-printer-outline"
            class="text-none font-weight-medium"
            @click="printDocumentPdf"
          >
            Cetak {{ isRfq ? 'RFQ' : 'Purchase Order' }} (PDF)
          </v-btn>

          <!-- Cancel Action -->
          <v-btn
            v-if="canCancel && order.status !== 'CANCELLED'"
            color="error"
            variant="text"
            prepend-icon="mdi-cancel"
            class="text-none font-weight-medium"
            @click="handleOpenCancel"
          >
            Batalkan
          </v-btn>
        </div>

        <!-- Right: Status Bar -->
        <RecordStatusBar
          :status="order.status"
          :steps="documentStages"
          :cancel-reason="order.cancelReason"
          :cancelled-at="order.cancelledAt"
        />
      </div>

      <!-- Main Document Paper -->
      <v-card elevation="0" border rounded="lg" class="pa-6 document-paper mb-6">
        <!-- Smart Buttons Bar -->
        <div class="d-flex justify-end mb-4">
          <RecordSmartButtons :items="smartButtons" />
        </div>

        <!-- Title & Document Number -->
        <div class="d-flex justify-space-between align-start mb-6">
          <div>
            <span class="text-caption font-weight-bold text-uppercase text-medium-emphasis">
              {{ isRfq ? 'Permintaan Penawaran Harga (RFQ)' : 'Surat Pesanan Pembelian Resmi (Purchase Order)' }}
            </span>
            <h1 class="text-h4 font-weight-bold deep-sage--text mt-1">
              {{ order.documentNumber }}
            </h1>
          </div>

          <div class="text-right">
            <div class="text-caption text-medium-emphasis">Tanggal Dokumen</div>
            <div class="font-weight-medium text-body-1">{{ formatDate(order.orderDate) }}</div>
            <div v-if="order.expectedArrivalDate" class="text-caption text-medium-emphasis mt-1">
              Perkiraan Tiba: <strong>{{ formatDate(order.expectedArrivalDate) }}</strong>
            </div>
          </div>
        </div>

        <!-- Vendor & Contract Details Card -->
        <v-row class="mb-6">
          <v-col cols="12" md="6">
            <v-card elevation="0" border rounded="lg" class="pa-4 bg-light-ivory h-100">
              <div class="text-caption font-weight-bold text-uppercase text-medium-emphasis mb-2">
                Pemasok / Rekanan Terdaftar
              </div>
              <div class="text-subtitle-1 font-weight-bold deep-sage--text">
                {{ order.vendorNameSnapshot }}
              </div>
              <div v-if="order.vendorAddressSnapshot" class="text-body-2 text-medium-emphasis mt-1">
                <v-icon size="16" class="mr-1">mdi-map-marker-outline</v-icon>
                {{ order.vendorAddressSnapshot }}
              </div>
              <div v-if="order.vendorPhoneSnapshot" class="text-body-2 text-medium-emphasis mt-1">
                <v-icon size="16" class="mr-1">mdi-phone-outline</v-icon>
                {{ order.vendorPhoneSnapshot }}
              </div>
              <div v-if="order.vendorEmailSnapshot" class="text-body-2 text-medium-emphasis mt-1">
                <v-icon size="16" class="mr-1">mdi-email-outline</v-icon>
                {{ order.vendorEmailSnapshot }}
              </div>
            </v-card>
          </v-col>

          <v-col cols="12" md="6">
            <v-card elevation="0" border rounded="lg" class="pa-4 bg-light-ivory h-100">
              <div class="text-caption font-weight-bold text-uppercase text-medium-emphasis mb-2">
                Referensi & Status Pengesahan
              </div>

              <div class="d-flex justify-space-between text-body-2 mb-1">
                <span class="text-medium-emphasis">Ref. Pemasok:</span>
                <span class="font-weight-medium">{{ order.vendorReference || '—' }}</span>
              </div>

              <div class="d-flex justify-space-between text-body-2 mb-1">
                <span class="text-medium-emphasis">Mata Uang:</span>
                <span class="font-weight-medium">{{ order.currencyCode }}</span>
              </div>

              <div class="d-flex justify-space-between text-body-2 mb-1">
                <span class="text-medium-emphasis">Diterbitkan Oleh:</span>
                <span class="font-weight-medium">{{ order.creatorName || 'Sistem ERP' }}</span>
              </div>

              <div v-if="order.confirmedAt" class="d-flex justify-space-between text-body-2 mb-1 text-success">
                <span>Disahkan Pada:</span>
                <span class="font-weight-bold">{{ formatDate(order.confirmedAt) }}</span>
              </div>

              <div v-if="order.cancelledAt" class="d-flex justify-space-between text-body-2 mb-1 text-error">
                <span>Dibatalkan Pada:</span>
                <span class="font-weight-bold">{{ formatDate(order.cancelledAt) }}</span>
              </div>
              <div v-if="order.cancelReason" class="text-caption text-error mt-1">
                Alasan: "{{ order.cancelReason }}"
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- Order Items Table -->
        <div class="mb-6">
          <PurchaseOrderLines
            :model-value="readonlyLines"
            readonly
          />
        </div>

        <!-- Notes & Authoritative Calculations -->
        <v-row>
          <v-col cols="12" md="7">
            <div v-if="order.notes" class="mb-4">
              <div class="text-caption font-weight-bold text-uppercase text-medium-emphasis mb-1">
                Catatan Tambahan
              </div>
              <p class="text-body-2 text-medium-emphasis white-space-pre">
                {{ order.notes }}
              </p>
            </div>

            <div v-if="order.termsAndConditions">
              <div class="text-caption font-weight-bold text-uppercase text-medium-emphasis mb-1">
                Syarat & Ketentuan Pembelian
              </div>
              <p class="text-body-2 text-medium-emphasis white-space-pre">
                {{ order.termsAndConditions }}
              </p>
            </div>
          </v-col>

          <v-col cols="12" md="5">
            <v-card elevation="0" border rounded="lg" class="pa-4 bg-soft-sage">
              <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-3">
                Total Nilai Transaksi
              </div>

              <div class="d-flex justify-space-between text-body-2 mb-2">
                <span class="text-medium-emphasis">Subtotal:</span>
                <span class="font-weight-medium">{{ formatIdr(order.subtotal) }}</span>
              </div>

              <div v-if="Number(order.discountTotal) > 0" class="d-flex justify-space-between text-body-2 mb-2 text-error">
                <span>Total Diskon:</span>
                <span>- {{ formatIdr(order.discountTotal) }}</span>
              </div>

              <v-divider class="my-3" />

              <div class="d-flex justify-space-between align-center">
                <span class="text-subtitle-1 font-weight-bold deep-sage--text">
                  TOTAL AKHIR:
                </span>
                <span class="text-h6 font-weight-bold deep-sage--text">
                  {{ formatIdr(order.totalAmount) }}
                </span>
              </div>
            </v-card>
          </v-col>
        </v-row>
      </v-card>

      <!-- Confirmation Dialog for Confirming Order -->
      <ConfirmDialog
        v-model="isConfirmDialogOpen"
        title="Konfirmasi Pesanan Pembelian (PO)?"
        message="Dokumen ini akan disahkan menjadi Purchase Order resmi yang mengikat bagi pengadaan barang dari vendor."
        confirm-text="Ya, Sahkan PO"
        cancel-text="Batal"
        color="success"
        icon="mdi-check-decagram"
        :loading="purchaseStore.isLoading"
        @confirm="handleConfirmOrder"
      />

      <!-- Cancel Confirmation Modal -->
      <CancelPurchaseOrderModal
        v-model="isCancelModalOpen"
        :document-number="order.documentNumber"
        :is-loading="purchaseStore.isLoading"
        @confirm="handleConfirmCancel"
      />

      <!-- Create Alternative RFQ Dialog -->
      <v-dialog v-model="isAlternativeDialogOpen" max-width="500" persistent>
        <v-card class="pa-4 rounded-lg">
          <h3 class="text-subtitle-1 font-weight-bold deep-sage--text mb-2">
            Buat Permintaan Penawaran Alternatif
          </h3>
          <p class="text-caption text-medium-emphasis mb-4">
            Salin kebutuhan barang dari {{ order.documentNumber }} untuk dimintakan penawaran harga kepada vendor lain.
          </p>

          <v-select
            v-model="targetVendorId"
            :items="vendorOptions"
            item-title="displayName"
            item-value="id"
            label="Pilih Vendor Alternatif *"
            placeholder="Pilih rekanan vendor..."
            variant="outlined"
            density="comfortable"
            class="mb-3"
          />

          <v-textarea
            v-model="alternativeNotes"
            label="Catatan Khusus Penawaran Alternatif"
            placeholder="Catatan pembanding harga..."
            rows="2"
            variant="outlined"
            density="comfortable"
          />

          <div class="d-flex justify-end gap-2 mt-4">
            <v-btn
              variant="text"
              class="text-none"
              @click="isAlternativeDialogOpen = false"
            >
              Batal
            </v-btn>
            <v-btn
              color="primary"
              variant="flat"
              class="text-none font-weight-medium"
              :disabled="!targetVendorId"
              :loading="purchaseStore.isLoading"
              @click="handleCreateAlternative"
            >
              Buat Draf Alternatif
            </v-btn>
          </div>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
.purchase-order-detail {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.document-paper {
  background-color: #ffffff;
}

.bg-light-ivory {
  background-color: #fbfbf8;
}

.bg-soft-sage {
  background-color: #eaf3eb !important;
}

.deep-sage--text {
  color: #344c40;
}

.gap-2 {
  gap: 8px;
}

.gap-3 {
  gap: 12px;
}

.white-space-pre {
  white-space: pre-line;
}
</style>
