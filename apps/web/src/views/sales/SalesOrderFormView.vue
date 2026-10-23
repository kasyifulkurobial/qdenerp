<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSalesStore } from '@/stores/sales';
import { useContactsStore } from '@/stores/contacts';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import SalesOrderLines, { type EditableOrderLine } from './SalesOrderLines.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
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
const isLoadingOrder = ref(false);
const documentNumber = ref('');
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

onMounted(async () => {
  isLoadingOrder.value = isEditMode.value;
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
        documentNumber.value = existing.documentNumber;
        customerId.value = existing.customerId;
        currentCustomer.value = { id: existing.customerId, name: existing.customerName };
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
    } finally {
      isLoadingOrder.value = false;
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
  setTimeout(() => (isDirty.value = false));
});

watch([customerId, opportunityId, quotationDate, expirationDate, notes, termsAndConditions, lines], () => (isDirty.value = true), { deep: true });

// Dropdown item maps. The loaded contact page may not include the order's customer, so it is added from the order
const currentCustomer = ref<{ id: string; name: string } | null>(null);
const customerOptions = computed(() => {
  const options = contactsStore.contacts.map((c) => ({
    id: c.id,
    name: c.name,
    displayName: c.email ? `${c.name} (${c.email})` : c.name,
  }));
  const current = currentCustomer.value;
  if (current && !options.some((o) => o.id === current.id)) {
    options.unshift({ id: current.id, name: current.name, displayName: current.name });
  }
  return options;
});

const opportunityOptions = computed(() => {
  return [
    { id: null, displayName: 'Tanpa peluang CRM' },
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

    isDirty.value = false;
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
  if (isDirty.value) isDiscardConfirmOpen.value = true;
  else navigateBack();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

function navigateBack() {
  if (isEditMode.value) {
    router.push(`/sales/orders/${orderId.value}`);
  } else {
    router.push('/sales/quotations');
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Ubah ${documentNumber || 'Dokumen Penjualan'}` : 'Penawaran Baru'"
      subtitle="Pelanggan, masa berlaku, dan baris produk penawaran. Draf dapat diubah sampai dikonfirmasi."
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="isSubmitting" @click="handleCancel">Batal</v-btn>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-content-save-outline" :loading="isSubmitting" :disabled="isLoadingOrder" @click="handleSave(false)">
          Simpan draf
        </v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-send-outline" :loading="isSubmitting" :disabled="isLoadingOrder" @click="handleSave(true)">
          Simpan dan tandai terkirim
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="formError" type="error" variant="tonal" density="compact" closable class="mb-4" @click:close="formError = null">
      {{ formError }}
    </v-alert>

    <LoadingState v-if="isLoadingOrder" :rows="4" :columns="3" />

    <div v-else class="wp-card">
      <section class="wp-doc-section" aria-labelledby="so-partner">
        <h2 id="so-partner" class="wp-doc-section-title">Pelanggan dan tanggal</h2>
        <div class="wp-form-grid">
          <v-autocomplete
            v-model="customerId"
            :items="customerOptions"
            item-title="displayName"
            item-value="id"
            label="Pelanggan *"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
          />
          <v-autocomplete
            v-model="opportunityId"
            :items="opportunityOptions"
            item-title="displayName"
            item-value="id"
            label="Peluang CRM"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            clearable
          />
          <v-text-field v-model="quotationDate" type="date" label="Tanggal penawaran *" variant="outlined" density="comfortable" hide-details="auto" />
          <v-text-field v-model="expirationDate" type="date" label="Berlaku sampai" variant="outlined" density="comfortable" hide-details="auto" />
          <v-text-field v-model="currencyCode" label="Mata uang" variant="outlined" density="comfortable" disabled hide-details="auto" />
        </div>
      </section>

      <section class="wp-doc-section" aria-labelledby="so-lines">
        <h2 id="so-lines" class="wp-doc-section-title">Baris</h2>
        <SalesOrderLines v-model="lines" />
        <dl class="doc-totals">
          <div><dt>Subtotal</dt><dd>{{ formatIdr(subtotalGross) }}</dd></div>
          <div><dt>Diskon</dt><dd>− {{ formatIdr(discountTotal) }}</dd></div>
          <div class="grand"><dt>Total</dt><dd>{{ formatIdr(totalAmount) }}</dd></div>
        </dl>
      </section>

      <section class="wp-doc-section" aria-labelledby="so-notes">
        <h2 id="so-notes" class="wp-doc-section-title">Catatan dan syarat</h2>
        <div class="wp-form-grid">
          <v-textarea v-model="notes" label="Catatan" variant="outlined" density="comfortable" rows="3" auto-grow hide-details="auto" />
          <v-textarea v-model="termsAndConditions" label="Syarat dan ketentuan" variant="outlined" density="comfortable" rows="3" auto-grow hide-details="auto" />
        </div>
      </section>
    </div>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang perubahan?"
      message="Perubahan pada dokumen penjualan ini belum disimpan dan akan hilang."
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
