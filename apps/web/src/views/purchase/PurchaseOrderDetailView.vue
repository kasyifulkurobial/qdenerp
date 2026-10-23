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
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { usePurchaseOrderMatchButtons } from '@/features/accounting/composables/useAccountingSmartButtons';
import CreateOrderInvoiceDialog from '@/features/invoicing/components/CreateOrderInvoiceDialog.vue';

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => purchaseStore.currentOrder);

// Receipt Smart Button (inert when Inventory is not installed)
const stock = useOrderStockButtons(
  'purchase',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);

// Vendor Bills Smart Button (inert when Invoicing is not installed)
const billing = useOrderInvoiceButtons(
  'purchase',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);
const billDialogOpen = ref(false);

// Three-way matching status from the Accounting module (inert when not installed)
const matching = usePurchaseOrderMatchButtons(
  computed(() => order.value?.id),
  computed(() => billing.summary.value),
);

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
  { key: 'RFQ_SENT', label: 'RFQ terkirim', icon: 'mdi-send-check-outline' },
  { key: 'CONFIRMED', label: 'Pesanan pembelian', icon: 'mdi-check-decagram-outline' },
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

const headerSubtitle = computed(() =>
  order.value
    ? `${isRfq.value ? 'Permintaan penawaran (RFQ)' : 'Pesanan pembelian'} ke ${order.value.vendorNameSnapshot}, tanggal ${formatDate(order.value.orderDate)}`
    : '',
);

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
      // The group size is not loaded here; the button shows its label without a count
      count: null,
      targetPath: `/purchase/comparison/${order.value.alternativeGroupId}`,
      tooltip: 'Bandingkan harga penawaran vendor dalam grup ini',
    });
  }

  // Goods receipts from the Inventory module (real linked records)
  buttons.push(...stock.buttons.value);

  // Vendor bills from the Invoicing module (real linked records)
  buttons.push(...billing.buttons.value);
  buttons.push(...matching.value);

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
    title: `Ubah ${order.value.documentNumber}`,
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
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="purchaseStore.isLoading && !order" :rows="5" :columns="4" />
    <EmptyState
      v-else-if="!order && purchaseStore.error"
      icon="mdi-alert-circle-outline"
      title="Dokumen tidak dapat dimuat"
      :description="purchaseStore.error"
    />

    <template v-else-if="order">
      <PageHeader :title="order.documentNumber" :subtitle="headerSubtitle">
        <template #actions>
          <v-btn
            v-if="canUpdate && isRfq"
            color="primary"
            variant="outlined"
            prepend-icon="mdi-pencil-outline"
            class="text-none"
            @click="navigateToEdit"
          >
            Ubah
          </v-btn>
          <v-btn
            v-if="canUpdate && order.status === 'DRAFT'"
            color="primary"
            variant="outlined"
            prepend-icon="mdi-send-outline"
            class="text-none"
            :loading="purchaseStore.isLoading"
            @click="handleMarkAsSent"
          >
            Tandai RFQ terkirim
          </v-btn>
          <v-btn
            v-if="canConfirm && isRfq"
            color="primary"
            elevation="0"
            prepend-icon="mdi-check-decagram-outline"
            class="text-none"
            @click="isConfirmDialogOpen = true"
          >
            Konfirmasi pesanan
          </v-btn>
          <v-btn
            v-if="billing.canInvoice.value"
            color="primary"
            elevation="0"
            prepend-icon="mdi-file-document-plus-outline"
            class="text-none"
            @click="billDialogOpen = true"
          >
            Buat tagihan
          </v-btn>
          <v-btn
            v-if="stock.canGenerate.value"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-tray-arrow-down"
            class="text-none"
            :loading="stock.generating.value"
            @click="stock.generate"
          >
            Buat penerimaan
          </v-btn>
          <v-btn
            v-if="canCreate && isRfq"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-content-copy"
            class="text-none"
            @click="handleOpenAlternative"
          >
            Buat alternatif
          </v-btn>
          <v-btn
            v-if="order.alternativeGroupId"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-compare-horizontal"
            class="text-none"
            @click="navigateToComparison"
          >
            Bandingkan penawaran
          </v-btn>
          <v-btn variant="text" color="primary" prepend-icon="mdi-printer-outline" class="text-none" @click="printDocumentPdf">
            PDF {{ isRfq ? 'RFQ' : 'pesanan' }}
          </v-btn>
          <v-btn
            v-if="canCancel && order.status !== 'CANCELLED'"
            color="error"
            variant="text"
            prepend-icon="mdi-cancel"
            class="text-none"
            @click="handleOpenCancel"
          >
            Batalkan
          </v-btn>
        </template>
      </PageHeader>

      <div class="status-row mb-4">
        <RecordStatusBar
          :status="order.status"
          :steps="documentStages"
          :cancel-reason="order.cancelReason"
          :cancelled-at="order.cancelledAt"
          cancelled-title="Dokumen pembelian ini dibatalkan"
        />
      </div>

      <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>
      <v-alert v-if="stock.error.value" type="warning" variant="tonal" density="compact" class="mb-4">{{ stock.error.value }}</v-alert>

      <RecordSmartButtons :items="smartButtons" />

      <div class="wp-card">
        <section class="wp-doc-section" aria-label="Informasi dokumen">
          <dl class="wp-facts">
            <div><dt>Vendor</dt><dd>{{ order.vendorNameSnapshot }}</dd></div>
            <div v-if="order.vendorAddressSnapshot" class="span-2"><dt>Alamat</dt><dd class="pre">{{ order.vendorAddressSnapshot }}</dd></div>
            <div v-if="order.vendorPhoneSnapshot"><dt>Telepon</dt><dd>{{ order.vendorPhoneSnapshot }}</dd></div>
            <div v-if="order.vendorEmailSnapshot"><dt>Email</dt><dd>{{ order.vendorEmailSnapshot }}</dd></div>
            <div><dt>Referensi vendor</dt><dd>{{ order.vendorReference || '—' }}</dd></div>
            <div><dt>Tanggal dokumen</dt><dd>{{ formatDate(order.orderDate) }}</dd></div>
            <div><dt>Perkiraan tiba</dt><dd>{{ formatDate(order.expectedArrivalDate) }}</dd></div>
            <div><dt>Mata uang</dt><dd>{{ order.currencyCode }}</dd></div>
            <div><dt>Dibuat oleh</dt><dd>{{ order.creatorName || 'Sistem' }}</dd></div>
            <div v-if="order.confirmedAt"><dt>Dikonfirmasi</dt><dd>{{ formatDate(order.confirmedAt) }}</dd></div>
            <div v-if="order.cancelledAt"><dt>Dibatalkan</dt><dd>{{ formatDate(order.cancelledAt) }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section" aria-labelledby="po-lines">
          <h2 id="po-lines" class="wp-doc-section-title">Barang dan jasa</h2>
          <PurchaseOrderLines :model-value="readonlyLines" readonly />
          <dl class="doc-totals">
            <div><dt>Subtotal</dt><dd>{{ formatIdr(order.subtotal) }}</dd></div>
            <div v-if="Number(order.discountTotal) > 0"><dt>Diskon</dt><dd>− {{ formatIdr(order.discountTotal) }}</dd></div>
            <div class="grand"><dt>Total</dt><dd>{{ formatIdr(order.totalAmount) }}</dd></div>
          </dl>
        </section>

        <section v-if="order.notes || order.termsAndConditions" class="wp-doc-section" aria-labelledby="po-notes">
          <h2 id="po-notes" class="wp-doc-section-title">Catatan dan syarat</h2>
          <div class="notes-grid">
            <div v-if="order.notes" class="info-group">
              <span class="info-label">Catatan</span>
              <p class="info-value pre mb-0">{{ order.notes }}</p>
            </div>
            <div v-if="order.termsAndConditions" class="info-group">
              <span class="info-label">Syarat dan ketentuan</span>
              <p class="info-value pre mb-0">{{ order.termsAndConditions }}</p>
            </div>
          </div>
        </section>
      </div>

      <CreateOrderInvoiceDialog
        v-model="billDialogOpen"
        kind="purchase"
        :order-id="order.id"
        :order-total="String(order.totalAmount)"
        @created="billing.refresh"
      />

      <ConfirmDialog
        v-model="isConfirmDialogOpen"
        title="Konfirmasi pesanan pembelian?"
        message="RFQ ini menjadi pesanan pembelian resmi yang mengikat pengadaan barang dari vendor."
        confirm-text="Konfirmasi pesanan"
        cancel-text="Batal"
        icon="mdi-check-decagram-outline"
        :loading="purchaseStore.isLoading"
        @confirm="handleConfirmOrder"
      />

      <CancelPurchaseOrderModal
        v-model="isCancelModalOpen"
        :document-number="order.documentNumber"
        :is-loading="purchaseStore.isLoading"
        @confirm="handleConfirmCancel"
      />

      <v-dialog v-model="isAlternativeDialogOpen" max-width="500" persistent>
        <v-card>
          <v-card-title class="dialog-title">Buat RFQ alternatif</v-card-title>
          <v-card-text>
            <p class="wp-hint mb-4">
              Baris barang dari {{ order.documentNumber }} disalin ke draf RFQ baru untuk vendor lain, sehingga harganya dapat dibandingkan.
            </p>
            <v-autocomplete
              v-model="targetVendorId"
              :items="vendorOptions"
              item-title="displayName"
              item-value="id"
              label="Vendor alternatif *"
              variant="outlined"
              density="comfortable"
              class="mb-2"
            />
            <v-textarea
              v-model="alternativeNotes"
              label="Catatan"
              rows="2"
              auto-grow
              variant="outlined"
              density="comfortable"
              hide-details
            />
          </v-card-text>
          <v-card-actions class="px-6 pb-4">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="isAlternativeDialogOpen = false">Batal</v-btn>
            <v-btn
              color="primary"
              variant="flat"
              class="text-none"
              :disabled="!targetVendorId"
              :loading="purchaseStore.isLoading"
              @click="handleCreateAlternative"
            >
              Buat draf alternatif
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
.status-row {
  overflow-x: auto;
}

.span-2 {
  grid-column: span 2;
}

@media (max-width: 600px) {
  .span-2 {
    grid-column: auto;
  }
}

.pre {
  white-space: pre-line;
}

.notes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 24px;
}

.dialog-title {
  font-size: var(--erp-fs-section);
  font-weight: 600;
  padding: 20px 24px 8px;
}

.doc-totals {
  margin: 16px 0 0 auto;
  max-width: 360px;
}

.doc-totals div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.doc-totals dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.doc-totals .grand {
  border-top: 1px solid var(--erp-divider);
  padding-top: 8px;
  font-size: 14px;
  font-weight: 700;
}
</style>
