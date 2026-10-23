<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import RecordStatusBar from '@/components/common/RecordStatusBar.vue';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import CancelOrderModal from './CancelOrderModal.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons from '@/components/common/RecordSmartButtons.vue';
import { useOrderStockButtons } from '@/features/inventory/composables/useInventorySmartButtons';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { garmentApi } from '@/features/garment/garment.service';
import CreateOrderInvoiceDialog from '@/features/invoicing/components/CreateOrderInvoiceDialog.vue';

const route = useRoute();
const router = useRouter();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const orderId = computed(() => route.params.id as string);
const order = computed(() => salesStore.currentOrder);

// Delivery Smart Button (inert when Inventory is not installed)
const stock = useOrderStockButtons(
  'sales',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);

// Invoices / Down Payments Smart Buttons (inert when Invoicing is not installed)
const billing = useOrderInvoiceButtons(
  'sales',
  computed(() => order.value?.id),
  computed(() => order.value?.status),
);
const invoiceDialogOpen = ref(false);
// Garment production for this order (inert when Garment is not installed)
const garment = useRelatedButtons('garment', 'garment.read', computed(() => order.value?.id), (id) => garmentApi.forSalesOrder(id), (d, id) => [
  { id: `so-wo-${id}`, icon: 'mdi-factory', label: 'Perintah Produksi', count: d?.workOrderCount ?? null, to: { path: '/garment/work-orders', query: { salesOrderId: id } } },
  ...(d?.model ? [{ id: `so-model-${id}`, icon: 'mdi-tshirt-crew-outline', label: 'Model Garmen', count: d.model.name, to: `/garment/models/${d.model.id}` }] : []),
]);
const smartButtons = computed(() => [...stock.buttons.value, ...billing.buttons.value, ...garment.value]);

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
    title: `Ubah ${order.value.documentNumber}`,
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

const isQuotation = computed(() => order.value?.status === 'DRAFT' || order.value?.status === 'SENT');
const headerSubtitle = computed(() =>
  order.value
    ? `${isQuotation.value ? 'Penawaran' : 'Pesanan penjualan'} untuk ${order.value.customerName}, dibuat ${formatDate(order.value.createdAt)} oleh ${order.value.creatorName || 'Sistem'}`
    : '',
);

const SO_STEPS = [
  { key: 'DRAFT', label: 'Draf penawaran', icon: 'mdi-file-edit-outline' },
  { key: 'SENT', label: 'Penawaran terkirim', icon: 'mdi-send-check-outline' },
  { key: 'CONFIRMED', label: 'Pesanan dikonfirmasi', icon: 'mdi-check-decagram-outline' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="salesStore.isLoading && !order" :rows="5" :columns="4" />
    <EmptyState
      v-else-if="!order && salesStore.error"
      icon="mdi-alert-circle-outline"
      title="Dokumen tidak dapat dimuat"
      :description="salesStore.error"
    />

    <template v-else-if="order">
      <PageHeader :title="order.documentNumber" :subtitle="headerSubtitle">
        <template #actions>
          <v-btn
            v-if="canUpdate && isQuotation"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-pencil-outline"
            class="text-none"
            @click="navigateToEdit"
          >
            Ubah
          </v-btn>
          <v-btn
            v-if="canUpdate && order.status === 'DRAFT'"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-send-outline"
            class="text-none"
            :loading="salesStore.isLoading"
            @click="handleMarkAsSent"
          >
            Tandai terkirim
          </v-btn>
          <v-btn
            v-if="canConfirm && isQuotation"
            color="primary"
            elevation="0"
            prepend-icon="mdi-check-decagram-outline"
            class="text-none"
            :loading="salesStore.isLoading"
            @click="promptConfirmOrder"
          >
            Konfirmasi pesanan
          </v-btn>
          <v-btn
            v-if="billing.canInvoice.value"
            color="primary"
            elevation="0"
            prepend-icon="mdi-receipt-text-plus-outline"
            class="text-none"
            @click="invoiceDialogOpen = true"
          >
            Buat faktur
          </v-btn>
          <v-btn
            v-if="stock.canGenerate.value"
            variant="outlined"
            color="primary"
            prepend-icon="mdi-truck-delivery-outline"
            class="text-none"
            :loading="stock.generating.value"
            @click="stock.generate"
          >
            Buat pengiriman
          </v-btn>
          <v-btn
            v-if="canCancel && order.status !== 'CANCELLED'"
            variant="text"
            color="error"
            prepend-icon="mdi-cancel"
            class="text-none"
            @click="promptCancelOrder"
          >
            Batalkan
          </v-btn>
        </template>
      </PageHeader>

      <div class="status-row mb-4">
        <RecordStatusBar :status="order.status" :steps="SO_STEPS" :cancel-reason="order.cancelReason" cancelled-title="Dokumen penjualan ini dibatalkan" />
      </div>

      <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ salesStore.error }}</v-alert>
      <v-alert v-if="stock.error.value" type="warning" variant="tonal" density="compact" class="mb-4">{{ stock.error.value }}</v-alert>

      <RecordSmartButtons :items="smartButtons" />

      <div class="wp-card">
        <section class="wp-doc-section" aria-label="Informasi dokumen">
          <dl class="wp-facts">
            <div>
              <dt>Pelanggan</dt>
              <dd>
                <button v-if="order.customerId" type="button" class="link link-btn" @click="openCustomerContact">{{ order.customerName }}</button>
                <template v-else>{{ order.customerName }}</template>
              </dd>
            </div>
            <div><dt>Email</dt><dd>{{ order.customerEmailSnapshot || '—' }}</dd></div>
            <div><dt>Telepon</dt><dd>{{ order.customerPhoneSnapshot || '—' }}</dd></div>
            <div class="span-2"><dt>Alamat penagihan dan pengiriman</dt><dd class="pre">{{ order.customerAddressSnapshot || '—' }}</dd></div>
            <div v-if="order.opportunityId">
              <dt>Peluang CRM</dt>
              <dd>
                <button type="button" class="link link-btn" @click="openOpportunity">{{ order.opportunityTitle || order.opportunity?.title || 'Peluang CRM' }}</button>
              </dd>
            </div>
            <div><dt>Tanggal penawaran</dt><dd>{{ formatDate(order.quotationDate) }}</dd></div>
            <div><dt>Berlaku sampai</dt><dd>{{ formatDate(order.expirationDate) }}</dd></div>
            <div><dt>Mata uang</dt><dd>{{ order.currencyCode }}</dd></div>
            <div v-if="order.confirmedAt"><dt>Dikonfirmasi</dt><dd>{{ formatDateTime(order.confirmedAt) }}</dd></div>
            <div v-if="order.cancelledAt"><dt>Dibatalkan</dt><dd>{{ formatDateTime(order.cancelledAt) }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section" aria-labelledby="so-lines">
          <h2 id="so-lines" class="wp-doc-section-title">Barang dan layanan</h2>
          <SalesOrderLines :model-value="readonlyLines" readonly />
          <dl class="doc-totals">
            <div><dt>Subtotal</dt><dd>{{ formatIdr(order.subtotal) }}</dd></div>
            <div><dt>Diskon</dt><dd>− {{ formatIdr(order.discountTotal) }}</dd></div>
            <div class="grand"><dt>Total</dt><dd>{{ formatIdr(order.totalAmount) }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section" aria-labelledby="so-notes">
          <h2 id="so-notes" class="wp-doc-section-title">Catatan dan syarat</h2>
          <div class="notes-grid">
            <div class="info-group">
              <span class="info-label">Catatan</span>
              <p class="info-value pre mb-0">{{ order.notes || '—' }}</p>
            </div>
            <div class="info-group">
              <span class="info-label">Syarat dan ketentuan</span>
              <p class="info-value pre mb-0">{{ order.termsAndConditions || '—' }}</p>
            </div>
          </div>
        </section>

        <section class="wp-doc-section">
          <p class="wp-hint">Versi {{ order.version }}. Terakhir diperbarui {{ formatDateTime(order.updatedAt) }}.</p>
        </section>
      </div>

      <CreateOrderInvoiceDialog
        v-model="invoiceDialogOpen"
        kind="sales"
        :order-id="order.id"
        :order-total="String(order.totalAmount)"
        @created="billing.refresh"
      />

      <ConfirmDialog
        v-model="isConfirmDialogOpen"
        title="Konfirmasi pesanan penjualan?"
        :message="`Dokumen ${order.documentNumber} menjadi pesanan penjualan. Kuantitas dan harga terkunci setelah dikonfirmasi.`"
        confirm-text="Konfirmasi pesanan"
        icon="mdi-check-decagram-outline"
        :loading="salesStore.isLoading"
        @confirm="executeConfirmOrder"
      />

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

.link-btn {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  text-decoration: underline;
}

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.notes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 24px;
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
