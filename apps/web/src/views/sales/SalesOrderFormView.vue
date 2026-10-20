<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useContactsStore } from '@/stores/contacts';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import type { CreateSalesOrderInput, UpdateSalesOrderInput } from '@nusa-erp/core-manifest';

const route = useRoute();
const router = useRouter();
const salesStore = useSalesStore();
const contactsStore = useContactsStore();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();

const isEditMode = computed(() => !!route.params.id);
const orderId = computed(() => route.params.id as string);

// Form state
const customerId = ref<string>('');
const opportunityId = ref<string | null>(null);
const quotationDate = ref<string>(new Date().toISOString().substring(0, 10));
const expirationDate = ref<string>(
  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().substring(0, 10),
);
const currencyCode = ref<string>('IDR');
const notes = ref<string>('');
const termsAndConditions = ref<string>(
  'Pembayaran jatuh tempo dalam 30 hari sejak tanggal dokumen. Barang yang sudah dibeli dapat ditukar jika ada cacat produksi dalam waktu 7 hari.',
);
const lines = ref<EditableOrderLine[]>([]);

const formError = ref<string | null>(null);
const isSubmitting = ref(false);

onMounted(async () => {
  // 1. Fetch contacts
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isActive: true, limit: 100 });
  }

  // 2. Fetch CRM opportunities if available
  try {
    if (crmStore.opportunities.length === 0) {
      await crmStore.fetchOpportunities({ limit: 100 });
    }
  } catch {
    // CRM might be inactive or restricted - that's optional
  }

  // 3. If edit mode, load existing order
  if (isEditMode.value) {
    try {
      const existing = await salesStore.fetchOrderById(orderId.value);
      if (existing) {
        customerId.value = existing.customerId;
        opportunityId.value = existing.opportunityId || null;
        quotationDate.value = existing.quotationDate ? existing.quotationDate.substring(0, 10) : '';
        expirationDate.value = existing.expirationDate ? existing.expirationDate.substring(0, 10) : '';
        currencyCode.value = existing.currencyCode || 'IDR';
        notes.value = existing.notes || '';
        termsAndConditions.value = existing.termsAndConditions || '';
        lines.value = existing.lines.map((l) => ({
          id: l.id,
          productId: l.productId,
          productNameSnapshot: l.productNameSnapshot,
          productSkuSnapshot: l.productSkuSnapshot,
          description: l.description || l.productNameSnapshot,
          quantity: Number(l.quantity),
          uomId: l.uomId,
          uomNameSnapshot: l.uomNameSnapshot,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent),
        }));
      }
    } catch (err: any) {
      formError.value = err.message || 'Gagal memuat rincian pesanan untuk diedit.';
    }
  } else {
    // Seed one empty line for convenience
    lines.value = [
      {
        productId: null,
        description: '',
        quantity: 1,
        uomId: '',
        unitPrice: 0,
        discountPercent: 0,
      },
    ];
  }
});

// Dropdown item maps
const customerOptions = computed(() => {
  return contactsStore.contacts.map((c) => ({
    id: c.id,
    name: c.name,
    displayName: c.email ? `${c.name} (${c.email})` : c.name,
  }));
});

const opportunityOptions = computed(() => {
  return [
    { id: null, displayName: '— Tidak Terkait Peluang CRM —' },
    ...crmStore.opportunities.map((opp) => ({
      id: opp.id,
      displayName: `[${opp.status}] ${opp.title} — ${opp.contactName || 'Klien'}`,
    })),
  ];
});

// Live Financial Calculations
const subtotalGross = computed(() => {
  return lines.value.reduce((acc, l) => {
    const qty = Number(l.quantity) || 0;
    const price = Number(l.unitPrice) || 0;
    return acc + qty * price;
  }, 0);
});

const discountTotal = computed(() => {
  return lines.value.reduce((acc, l) => {
    const qty = Number(l.quantity) || 0;
    const price = Number(l.unitPrice) || 0;
    const gross = qty * price;
    const disc = Math.min(100, Math.max(0, Number(l.discountPercent) || 0));
    return acc + (gross * disc) / 100;
  }, 0);
});

const totalAmount = computed(() => {
  return subtotalGross.value - discountTotal.value;
});

function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function validateForm(): boolean {
  formError.value = null;

  if (!customerId.value) {
    formError.value = 'Pelanggan wajib dipilih.';
    return false;
  }

  if (lines.value.length === 0) {
    formError.value = 'Dokumen penjualan harus memiliki minimal 1 baris produk.';
    return false;
  }

  for (const [i, line] of lines.value.entries()) {
    if (Number(line.quantity) <= 0) {
      formError.value = `Baris #${i + 1}: Kuantitas harus lebih besar dari 0.`;
      return false;
    }
    if (Number(line.unitPrice) < 0) {
      formError.value = `Baris #${i + 1}: Harga satuan tidak boleh negatif.`;
      return false;
    }
    if (Number(line.discountPercent) < 0 || Number(line.discountPercent) > 100) {
      formError.value = `Baris #${i + 1}: Persentase diskon harus di antara 0% dan 100%.`;
      return false;
    }
  }

  return true;
}

async function handleSave(sendAfterSave = false) {
  if (!validateForm()) return;

  isSubmitting.value = true;
  formError.value = null;

  try {
    const lineInputs = lines.value.map((l, index) => ({
      sequence: index + 1,
      productId: l.productId || null,
      description: l.description || l.productNameSnapshot || 'Item Penjualan',
      quantity: l.quantity,
      uomId: l.uomId,
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent,
    }));

    let result;
    if (isEditMode.value) {
      const updatePayload: UpdateSalesOrderInput = {
        customerId: customerId.value,
        opportunityId: opportunityId.value || null,
        quotationDate: quotationDate.value,
        expirationDate: expirationDate.value || null,
        currencyCode: currencyCode.value,
        notes: notes.value,
        termsAndConditions: termsAndConditions.value,
        lines: lineInputs,
      };
      result = await salesStore.updateOrder(orderId.value, updatePayload);
    } else {
      const createPayload: CreateSalesOrderInput = {
        customerId: customerId.value,
        opportunityId: opportunityId.value || null,
        quotationDate: quotationDate.value,
        expirationDate: expirationDate.value || null,
        currencyCode: currencyCode.value,
        notes: notes.value,
        termsAndConditions: termsAndConditions.value,
        lines: lineInputs,
      };
      result = await salesStore.createOrder(createPayload);
    }

    if (sendAfterSave && result?.id) {
      await salesStore.markAsSent(result.id);
    }

    // Open detail tab
    workspaceStore.openTab({
      moduleId: 'sales',
      viewId: 'order-detail',
      recordId: result.id,
      title: result.documentNumber,
      icon: 'mdi-file-document-outline',
      path: `/sales/orders/${result.id}`,
      closable: true,
    });
    router.push(`/sales/orders/${result.id}`);
  } catch (err: any) {
    formError.value = err.message || 'Gagal menyimpan dokumen penjualan.';
  } finally {
    isSubmitting.value = false;
  }
}

function handleCancel() {
  if (isEditMode.value) {
    router.push(`/sales/orders/${orderId.value}`);
  } else {
    router.push('/sales/quotations');
  }
}
</script>

<template>
  <div class="sales-form-container pa-4">
    <!-- TOP HEADER -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold text-slate-800 mb-1">
          {{ isEditMode ? 'Edit Dokumen Penjualan' : 'Buat Penawaran Harga Baru' }}
        </h1>
        <p class="text-body-2 text-slate-500 mb-0">
          Lengkapi data pelanggan, tanggal berlaku, dan daftar produk penawaran komersial.
        </p>
      </div>

      <div class="d-flex align-center gap-2">
        <v-btn
          variant="outlined"
          color="grey-darken-1"
          class="text-none font-weight-medium"
          :disabled="isSubmitting"
          @click="handleCancel"
        >
          Batal
        </v-btn>
        <v-btn
          color="#79A88B"
          variant="tonal"
          class="text-none font-weight-bold"
          :loading="isSubmitting"
          @click="handleSave(false)"
        >
          Simpan Draf
        </v-btn>
        <v-btn
          color="#344C40"
          variant="flat"
          class="text-white text-none font-weight-bold"
          prepend-icon="mdi-send-outline"
          :loading="isSubmitting"
          @click="handleSave(true)"
        >
          Simpan & Tandai Terkirim
        </v-btn>
      </div>
    </div>

    <!-- ERROR BANNER -->
    <v-alert
      v-if="formError"
      type="error"
      variant="tonal"
      closable
      class="mb-4"
      @click:close="formError = null"
    >
      {{ formError }}
    </v-alert>

    <v-row>
      <!-- LEFT SECTION: CUSTOMER & DATES -->
      <v-col cols="12" md="8">
        <v-card class="form-card pa-4 mb-4" elevation="0">
          <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3">
            Informasi Pelanggan & Transaksi
          </h2>

          <v-row dense>
            <!-- Customer Selector -->
            <v-col cols="12" sm="6">
              <label class="field-label">Pelanggan *</label>
              <v-autocomplete
                v-model="customerId"
                :items="customerOptions"
                item-title="displayName"
                item-value="id"
                placeholder="Pilih kontak pelanggan..."
                variant="outlined"
                density="comfortable"
                color="#79A88B"
                hide-details="auto"
                class="mb-3"
              />
            </v-col>

            <!-- CRM Opportunity Selector (Optional) -->
            <v-col cols="12" sm="6">
              <label class="field-label">Tautkan ke Peluang CRM (Opsional)</label>
              <v-autocomplete
                v-model="opportunityId"
                :items="opportunityOptions"
                item-title="displayName"
                item-value="id"
                placeholder="Pilih peluang CRM..."
                variant="outlined"
                density="comfortable"
                color="#79A88B"
                hide-details="auto"
                clearable
                class="mb-3"
              />
            </v-col>

            <!-- Quotation Date -->
            <v-col cols="12" sm="4">
              <label class="field-label">Tanggal Penawaran *</label>
              <v-text-field
                v-model="quotationDate"
                type="date"
                variant="outlined"
                density="comfortable"
                color="#79A88B"
                hide-details="auto"
                class="mb-3"
              />
            </v-col>

            <!-- Expiration Date -->
            <v-col cols="12" sm="4">
              <label class="field-label">Tanggal Kedaluwarsa</label>
              <v-text-field
                v-model="expirationDate"
                type="date"
                variant="outlined"
                density="comfortable"
                color="#79A88B"
                hide-details="auto"
                class="mb-3"
              />
            </v-col>

            <!-- Currency -->
            <v-col cols="12" sm="4">
              <label class="field-label">Mata Uang</label>
              <v-text-field
                v-model="currencyCode"
                variant="outlined"
                density="comfortable"
                color="#79A88B"
                disabled
                hide-details="auto"
                class="mb-3"
              />
            </v-col>
          </v-row>
        </v-card>

        <!-- PRODUCT LINES EDITOR -->
        <div class="mb-4">
          <div class="d-flex align-center justify-space-between mb-2">
            <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-0">
              Rincian Item Produk & Jasa
            </h2>
            <span class="text-caption text-slate-500">
              {{ lines.length }} item dikonfigurasi
            </span>
          </div>

          <SalesOrderLines v-model="lines" />
        </div>

        <!-- NOTES & TERMS -->
        <v-card class="form-card pa-4 mb-4" elevation="0">
          <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-3">
            Catatan & Syarat Ketentuan
          </h2>

          <v-row dense>
            <v-col cols="12" sm="6">
              <label class="field-label">Catatan Tambahan (Internal / Eksternal)</label>
              <v-textarea
                v-model="notes"
                placeholder="Tuliskan catatan khusus untuk pesanan ini..."
                variant="outlined"
                density="comfortable"
                rows="3"
                color="#79A88B"
                hide-details="auto"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <label class="field-label">Syarat & Ketentuan Pembayaran</label>
              <v-textarea
                v-model="termsAndConditions"
                placeholder="Syarat pengiriman, garansi, atau metode pembayaran..."
                variant="outlined"
                density="comfortable"
                rows="3"
                color="#79A88B"
                hide-details="auto"
              />
            </v-col>
          </v-row>
        </v-card>
      </v-col>

      <!-- RIGHT SECTION: FINANCIAL TOTALS SUMMARY -->
      <v-col cols="12" md="4">
        <v-card class="summary-card pa-4 sticky-summary" elevation="0">
          <h2 class="text-subtitle-1 font-weight-bold text-slate-800 mb-4 pb-2 border-b">
            Ringkasan Finansial
          </h2>

          <div class="summary-row d-flex justify-space-between mb-2">
            <span class="text-body-2 text-slate-600">Subtotal Kotor</span>
            <span class="text-body-2 font-weight-medium text-slate-800">
              {{ formatIdr(subtotalGross) }}
            </span>
          </div>

          <div class="summary-row d-flex justify-space-between mb-2">
            <span class="text-body-2 text-slate-600">Total Potongan Diskon</span>
            <span class="text-body-2 font-weight-medium text-rose-600">
              - {{ formatIdr(discountTotal) }}
            </span>
          </div>

          <v-divider class="my-3" />

          <div class="summary-total d-flex justify-space-between align-center mb-4">
            <div>
              <span class="text-h6 font-weight-bold text-primary-dark d-block">
                Total Bersih
              </span>
              <span class="text-caption text-slate-500">Nilai yang harus dibayar</span>
            </div>
            <span class="text-h5 font-weight-bold text-primary-dark">
              {{ formatIdr(totalAmount) }}
            </span>
          </div>

          <div class="action-buttons-box d-flex flex-column gap-2">
            <v-btn
              color="#344C40"
              variant="flat"
              block
              size="large"
              class="text-white text-none font-weight-bold"
              prepend-icon="mdi-send-outline"
              :loading="isSubmitting"
              @click="handleSave(true)"
            >
              Simpan & Tandai Terkirim
            </v-btn>
            <v-btn
              color="#79A88B"
              variant="tonal"
              block
              class="text-none font-weight-bold"
              :loading="isSubmitting"
              @click="handleSave(false)"
            >
              Simpan Sebagai Draft
            </v-btn>
          </div>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<style scoped>
.sales-form-container {
  background-color: #FAFAF6;
  min-height: 100%;
}

.form-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
}

.summary-card {
  background-color: #FFFFFF;
  border: 1px solid #E5E9E4;
  border-radius: 8px;
}

.sticky-summary {
  position: sticky;
  top: 16px;
}

.field-label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #344C40;
  margin-bottom: 6px;
}

.text-slate-800 {
  color: #1E293B;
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

.text-primary-dark {
  color: #344C40;
}

.border-b {
  border-bottom: 1px solid #E5E9E4;
}

.gap-2 {
  gap: 8px;
}
</style>
