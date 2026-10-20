<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import PurchaseOrderLines, { type EditablePurchaseOrderLine } from './PurchaseOrderLines.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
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
const documentNumber = ref<string>('Baru');

// UI States
const isSubmitting = ref(false);
const formError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);

onMounted(async () => {
  // 1. Fetch vendors
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  }

  // 2. If Edit mode, load order
  if (isEditMode.value) {
    try {
      const existing = await purchaseStore.fetchOrderById(orderId.value);
      if (existing) {
        documentNumber.value = existing.documentNumber;
        vendorId.value = existing.vendorId;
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
  return contactsStore.contacts
    .filter((c) => c.isVendor)
    .map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email || '',
      phone: c.phone || c.mobile || '',
      displayName: c.email ? `${c.name} (${c.email})` : c.name,
    }));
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
  <div class="purchase-order-form pa-6">
    <!-- Top Action Bar (Full Page Form Requirement) -->
    <div class="form-header d-flex align-center justify-space-between mb-6 pb-4 border-b">
      <div>
        <div class="d-flex align-center gap-2">
          <v-btn
            icon="mdi-arrow-left"
            variant="text"
            size="small"
            color="primary"
            @click="handleDiscard"
          />
          <h1 class="text-h5 font-weight-bold deep-sage--text">
            {{ isEditMode ? `Edit Dokumen: ${documentNumber}` : 'Buat Permintaan Penawaran (RFQ) Baru' }}
          </h1>
        </div>
        <p class="text-caption text-medium-emphasis ml-8">
          Formulir lengkap pembuatan dan pengeditan dokumen pengadaan barang
        </p>
      </div>

      <!-- Save & Discard Actions -->
      <div class="d-flex align-center gap-2">
        <v-btn
          variant="outlined"
          color="secondary"
          class="text-none font-weight-medium"
          :disabled="isSubmitting"
          @click="handleDiscard"
        >
          Batalkan / Buang
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-content-save-outline"
          class="text-none font-weight-medium shadow-sm"
          :loading="isSubmitting"
          @click="handleSave"
        >
          Simpan Dokumen
        </v-btn>
      </div>
    </div>

    <!-- Error Banner -->
    <v-alert
      v-if="formError"
      type="error"
      variant="tonal"
      closable
      class="mb-6 rounded-lg"
      @click:close="formError = null"
    >
      {{ formError }}
    </v-alert>

    <LoadingState v-if="purchaseStore.isLoading && isEditMode && !documentNumber" message="Memuat dokumen..." />

    <!-- Document Paper Card -->
    <v-card elevation="0" border rounded="lg" class="pa-6 document-paper">
      <!-- Section 1: Header & Partner Details -->
      <v-row class="mb-4">
        <v-col cols="12" md="6">
          <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-3">
            Informasi Vendor / Pemasok
          </div>

          <v-autocomplete
            v-model="vendorId"
            :items="vendorOptions"
            item-title="displayName"
            item-value="id"
            label="Pilih Rekanan Vendor *"
            placeholder="Cari nama atau email rekanan vendor..."
            variant="outlined"
            density="comfortable"
            prepend-inner-icon="mdi-domain"
            class="mb-3"
            @update:model-value="onFormChanged"
          />

          <v-text-field
            v-model="vendorReference"
            label="Nomor Referensi Vendor"
            placeholder="Contoh: REF-VENDOR-2026/09"
            variant="outlined"
            density="comfortable"
            prepend-inner-icon="mdi-pound"
            class="mb-2"
            @update:model-value="onFormChanged"
          />
        </v-col>

        <v-col cols="12" md="6">
          <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-3">
            Ketentuan Tanggal & Dokumen
          </div>

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="orderDate"
                type="date"
                label="Tanggal Dokumen *"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="expectedArrivalDate"
                type="date"
                label="Perkiraan Tanggal Tiba"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-text-field
            v-model="currencyCode"
            label="Mata Uang"
            variant="outlined"
            density="comfortable"
            readonly
            disabled
            prepend-inner-icon="mdi-currency-usd"
          />
        </v-col>
      </v-row>

      <v-divider class="my-4" />

      <!-- Section 2: Order Lines Editor -->
      <div class="mb-6">
        <PurchaseOrderLines
          v-model="lines"
          :vendor-id="vendorId"
          @update:model-value="onFormChanged"
        />
      </div>

      <!-- Section 3: Notes & Authoritative Calculations -->
      <v-row>
        <!-- Notes & Terms -->
        <v-col cols="12" md="7">
          <v-textarea
            v-model="notes"
            label="Catatan Tambahan (Opsional)"
            placeholder="Tambahkan catatan khusus untuk bagian gudang atau instruksi pengiriman..."
            variant="outlined"
            density="comfortable"
            rows="3"
            class="mb-3"
            @update:model-value="onFormChanged"
          />

          <v-textarea
            v-model="termsAndConditions"
            label="Syarat & Ketentuan Pengadaan"
            variant="outlined"
            density="comfortable"
            rows="3"
            @update:model-value="onFormChanged"
          />
        </v-col>

        <!-- Totals Summary Card -->
        <v-col cols="12" md="5">
          <v-card elevation="0" border rounded="lg" class="pa-4 bg-soft-sage">
            <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-3">
              Ringkasan Nilai Transaksi
            </div>

            <div class="d-flex justify-space-between text-body-2 mb-2">
              <span class="text-medium-emphasis">Subtotal Kotor:</span>
              <span class="font-weight-medium">{{ formatIdr(subtotal) }}</span>
            </div>

            <div v-if="discountTotal > 0" class="d-flex justify-space-between text-body-2 mb-2 text-error">
              <span>Total Diskon Baris:</span>
              <span>- {{ formatIdr(discountTotal) }}</span>
            </div>

            <v-divider class="my-3" />

            <div class="d-flex justify-space-between align-center">
              <span class="text-subtitle-1 font-weight-bold deep-sage--text">
                Total Pembelian (IDR):
              </span>
              <span class="text-h6 font-weight-bold deep-sage--text">
                {{ formatIdr(totalAmount) }}
              </span>
            </div>
            <div class="text-caption text-medium-emphasis mt-1 text-right">
              *Harga sudah memperhitungkan diskon baris item
            </div>
          </v-card>
        </v-col>
      </v-row>
    </v-card>

    <!-- Discard Unsaved Changes Confirmation Modal -->
    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang Perubahan Dokumen?"
      message="Ada perubahan yang belum disimpan. Jika Anda membatalkan sekarang, seluruh perubahan yang Anda buat akan hilang."
      confirm-text="Ya, Buang Perubahan"
      cancel-text="Lanjut Mengedit"
      color="error"
      icon="mdi-alert-circle-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.purchase-order-form {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.document-paper {
  background-color: #ffffff;
}

.deep-sage--text {
  color: #344c40;
}

.bg-soft-sage {
  background-color: #eaf3eb !important;
}

.gap-2 {
  gap: 8px;
}
</style>
