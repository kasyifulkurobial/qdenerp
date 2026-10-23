<script setup lang="ts">
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import PurchaseOrderLines, { type EditablePurchaseOrderLine } from './PurchaseOrderLines.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import type {
  CreatePurchaseOrderPayload,
  UpdatePurchaseOrderPayload,
} from '@nusa-erp/core-manifest';

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();

const isEditMode = computed(() => !!route.params.id);
const orderId = computed(() => route.params.id as string);

// Form State
const vendorId = ref<string>('');
const vendorReference = ref<string>('');
const orderDate = ref<string>(new Date().toISOString().substring(0, 10));
const expectedArrivalDate = ref<string>(
  new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().substring(0, 10),
);
const currencyCode = ref<string>('IDR');
const notes = ref<string>('');
const termsAndConditions = ref<string>(
  'Pembayaran akan diproses setelah pesanan diterima lengkap dengan surat jalan dan invoice resmi. Barang harus sesuai dengan spesifikasi yang disepakati.',
);
const lines = ref<EditablePurchaseOrderLine[]>([]);

// Concurrency & Concurrency versioning
const version = ref<number>(1);
const documentNumber = ref<string>('');

// UI States
const isSubmitting = ref(false);
const isLoadingOrder = ref(false);
// The loaded vendor page may not include the order's vendor, so it is added from the order snapshot
const currentVendor = ref<{ id: string; name: string } | null>(null);
const formError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

onMounted(async () => {
  // 1. Fetch vendors
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  }

  // 2. If Edit mode, load order
  if (isEditMode.value) {
    isLoadingOrder.value = true;
    try {
      const existing = await purchaseStore.fetchOrderById(orderId.value);
      if (existing) {
        documentNumber.value = existing.documentNumber;
        vendorId.value = existing.vendorId;
        currentVendor.value = { id: existing.vendorId, name: existing.vendorNameSnapshot };
        vendorReference.value = existing.vendorReference || '';
        orderDate.value = existing.orderDate.substring(0, 10);
        expectedArrivalDate.value = existing.expectedArrivalDate
          ? existing.expectedArrivalDate.substring(0, 10)
          : '';
        currencyCode.value = existing.currencyCode;
        notes.value = existing.notes || '';
        termsAndConditions.value = existing.termsAndConditions || '';
        version.value = existing.version;

        lines.value = existing.lines.map((l) => ({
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
      }
    } catch (err: any) {
      formError.value = err.message || 'Gagal memuat dokumen untuk diubah.';
    } finally {
      isLoadingOrder.value = false;
    }
  } else {
    // Initial empty line
    lines.value = [
      {
        productId: null,
        description: '',
        quantity: 1,
        uomId: '',
        unitPrice: 0,
        discountPercent: 0,
        leadTimeDays: 1,
      },
    ];
  }
});

// Vendor Options
const vendorOptions = computed(() => {
  const options = contactsStore.contacts
    .filter((c) => c.isVendor)
    .map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email || '',
      phone: c.phone || c.mobile || '',
      displayName: c.email ? `${c.name} (${c.email})` : c.name,
    }));
  const current = currentVendor.value;
  if (current && !options.some((o) => o.id === current.id)) {
    options.unshift({ id: current.id, name: current.name, email: '', phone: '', displayName: current.name });
  }
  return options;
});

// Selected Vendor Details
const selectedVendor = computed(() => {
  return vendorOptions.value.find((v) => v.id === vendorId.value);
});

// Calculated Totals
const subtotal = computed(() => {
  return lines.value.reduce((acc, line) => {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unitPrice) || 0;
    return acc + qty * price;
  }, 0);
});

const discountTotal = computed(() => {
  return lines.value.reduce((acc, line) => {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unitPrice) || 0;
    const disc = Number(line.discountPercent) || 0;
    return acc + (qty * price * disc) / 100;
  }, 0);
});

const totalAmount = computed(() => {
  return Math.max(0, subtotal.value - discountTotal.value);
});

function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function onFormChanged() {
  isDirty.value = true;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

function navigateBack() {
  if (isEditMode.value) {
    router.push(`/purchase/orders/${orderId.value}`);
  } else {
    router.push('/purchase/orders');
  }
}

async function handleSave() {
  formError.value = null;

  if (!vendorId.value) {
    formError.value = 'Vendor / Pemasok wajib dipilih';
    return;
  }

  if (lines.value.length === 0) {
    formError.value = 'Minimal satu baris item barang wajib diisi';
    return;
  }

  // Validate each line
  for (let i = 0; i < lines.value.length; i++) {
    const l = lines.value[i];
    if (!l) continue;
    if (!l.productId && !(l.description || '').trim()) {
      formError.value = `Baris ke-${i + 1}: Produk atau deskripsi barang wajib diisi`;
      return;
    }
    if (!l.uomId) {
      formError.value = `Baris ke-${i + 1}: Satuan ukuran (UoM) wajib dipilih`;
      return;
    }
    if (Number(l.quantity) <= 0) {
      formError.value = `Baris ke-${i + 1}: Kuantitas harus lebih besar dari 0`;
      return;
    }
    if (Number(l.unitPrice) < 0) {
      formError.value = `Baris ke-${i + 1}: Harga satuan tidak boleh bernilai negatif`;
      return;
    }
  }

  isSubmitting.value = true;

  try {
    if (isEditMode.value) {
      const payload: UpdatePurchaseOrderPayload = {
        vendorId: vendorId.value,
        vendorReference: vendorReference.value.trim() || undefined,
        orderDate: orderDate.value,
        expectedArrivalDate: expectedArrivalDate.value || undefined,
        notes: notes.value.trim() || undefined,
        termsAndConditions: termsAndConditions.value.trim() || undefined,
        lines: lines.value.map((l) => ({
          productId: l.productId,
          description: l.description.trim() || undefined,
          quantity: Number(l.quantity),
          uomId: l.uomId,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent) || 0,
          leadTimeDays: l.leadTimeDays || 1,
        })),
      };

      const updated = await purchaseStore.updateOrder(orderId.value, payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: updated.id,
        title: updated.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/purchase/orders/${updated.id}`,
        closable: true,
      });
      router.push(`/purchase/orders/${updated.id}`);
    } else {
      const payload: CreatePurchaseOrderPayload = {
        vendorId: vendorId.value,
        vendorReference: vendorReference.value.trim() || undefined,
        orderDate: orderDate.value,
        expectedArrivalDate: expectedArrivalDate.value || undefined,
        currencyCode: currencyCode.value,
        notes: notes.value.trim() || undefined,
        termsAndConditions: termsAndConditions.value.trim() || undefined,
        lines: lines.value.map((l) => ({
          productId: l.productId,
          description: l.description.trim() || undefined,
          quantity: Number(l.quantity),
          uomId: l.uomId,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent) || 0,
          leadTimeDays: l.leadTimeDays || 1,
        })),
      };

      const created = await purchaseStore.createOrder(payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: created.id,
        title: created.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/purchase/orders/${created.id}`,
        closable: true,
      });
      router.push(`/purchase/orders/${created.id}`);
    }
  } catch (err: any) {
    formError.value = err.message || 'Gagal menyimpan dokumen pembelian';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Ubah ${documentNumber || 'Dokumen Pembelian'}` : 'RFQ Baru'"
      subtitle="Permintaan penawaran ke vendor. Setelah dikonfirmasi, dokumen menjadi pesanan pembelian."
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Batal</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          prepend-icon="mdi-content-save-outline"
          class="text-none"
          :loading="isSubmitting"
          :disabled="isLoadingOrder"
          @click="handleSave"
        >
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="formError" type="error" variant="tonal" density="compact" closable class="mb-4" @click:close="formError = null">
      {{ formError }}
    </v-alert>

    <LoadingState v-if="isLoadingOrder" :rows="4" :columns="3" />

    <div v-else class="wp-card">
      <section class="wp-doc-section" aria-labelledby="po-partner">
        <h2 id="po-partner" class="wp-doc-section-title">Vendor dan tanggal</h2>
        <div class="wp-form-grid">
          <v-autocomplete
            v-model="vendorId"
            :items="vendorOptions"
            item-title="displayName"
            item-value="id"
            label="Vendor *"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="vendorReference"
            label="Referensi vendor"
            hint="Nomor penawaran atau dokumen dari vendor"
            persistent-hint
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="orderDate"
            type="date"
            label="Tanggal dokumen *"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="expectedArrivalDate"
            type="date"
            label="Perkiraan tiba"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
          <v-text-field v-model="currencyCode" label="Mata uang" variant="outlined" density="comfortable" readonly disabled hide-details="auto" />
        </div>
      </section>

      <section class="wp-doc-section" aria-labelledby="po-lines">
        <h2 id="po-lines" class="wp-doc-section-title">Baris</h2>
        <PurchaseOrderLines v-model="lines" :vendor-id="vendorId" @update:model-value="onFormChanged" />
        <dl class="doc-totals">
          <div><dt>Subtotal</dt><dd>{{ formatIdr(subtotal) }}</dd></div>
          <div v-if="discountTotal > 0"><dt>Diskon</dt><dd>− {{ formatIdr(discountTotal) }}</dd></div>
          <div class="grand"><dt>Total</dt><dd>{{ formatIdr(totalAmount) }}</dd></div>
        </dl>
      </section>

      <section class="wp-doc-section" aria-labelledby="po-notes">
        <h2 id="po-notes" class="wp-doc-section-title">Catatan dan syarat</h2>
        <div class="wp-form-grid">
          <v-textarea
            v-model="notes"
            label="Catatan"
            hint="Misalnya instruksi pengiriman untuk gudang"
            persistent-hint
            variant="outlined"
            density="comfortable"
            rows="3"
            auto-grow
            @update:model-value="onFormChanged"
          />
          <v-textarea
            v-model="termsAndConditions"
            label="Syarat dan ketentuan"
            variant="outlined"
            density="comfortable"
            rows="3"
            auto-grow
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
        </div>
      </section>
    </div>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang perubahan?"
      message="Perubahan pada dokumen pembelian ini belum disimpan dan akan hilang."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.wp-form-grid {
  gap: 16px;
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
