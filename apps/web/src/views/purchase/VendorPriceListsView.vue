<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import type { VendorProductPriceDto, CreateVendorProductPricePayload } from '@nusa-erp/core-manifest';

const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const productsStore = useProductsStore();
const authStore = useAuthStore();

const searchQuery = ref('');
const selectedVendorFilter = ref<string | null>(null);
const selectedProductFilter = ref<string | null>(null);

// Modal states
const isFormModalOpen = ref(false);
const isEditing = ref(false);
const editingId = ref<string | null>(null);
const isDeleteDialogOpen = ref(false);
const deletingPrice = ref<VendorProductPriceDto | null>(null);

// Form Fields
const formVendorId = ref('');
const formProductId = ref('');
const formMinQuantity = ref<number>(1);
const formUomId = ref('');
const formUnitPrice = ref<number>(0);
const formLeadTimeDays = ref<number>(1);
const formValidFrom = ref('');
const formValidTo = ref('');
const formError = ref<string | null>(null);
const isSaving = ref(false);

const canManage = computed(() => authStore.hasPermission('purchase.pricelists.manage') || authStore.hasPermission('purchase.manage'));

const columns: DataTableColumn[] = [
  { key: 'vendorName', label: 'Vendor / Pemasok', sortable: true },
  { key: 'productName', label: 'Produk & SKU', sortable: true },
  { key: 'minQuantity', label: 'Kuantitas Min.', align: 'right', sortable: true, width: '130px' },
  { key: 'unitPrice', label: 'Harga Satuan', align: 'right', sortable: true, width: '150px' },
  { key: 'leadTimeDays', label: 'Waktu Kirim', align: 'center', width: '120px' },
  { key: 'validity', label: 'Masa Berlaku', width: '180px' },
  { key: 'actions', label: 'Aksi', align: 'center', width: '100px' },
];

onMounted(async () => {
  await loadData();
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  }
  if (productsStore.products.length === 0) {
    await productsStore.fetchProducts({ canBePurchased: true, isActive: true, limit: 100 });
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }
});

async function loadData() {
  await purchaseStore.fetchPricelists({
    vendorId: selectedVendorFilter.value || undefined,
    productId: selectedProductFilter.value || undefined,
  });
}

const vendorOptions = computed(() => {
  return contactsStore.contacts
    .filter((c) => c.isVendor)
    .map((c) => ({
      id: c.id,
      name: c.name,
      displayName: c.name,
    }));
});

const productOptions = computed(() => {
  return productsStore.products
    .filter((p) => p.canBePurchased)
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.internalReference || '',
      baseUomId: p.baseUomId,
      displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
    }));
});

const uomOptions = computed(() => {
  return productsStore.uoms.map((u) => ({
    id: u.id,
    name: u.name,
    symbol: u.symbol,
    displayName: `${u.name} (${u.symbol})`,
  }));
});

const filteredPrices = computed(() => {
  let list = purchaseStore.pricelists;
  if (searchQuery.value.trim()) {
    const q = searchQuery.value.toLowerCase().trim();
    list = list.filter(
      (p) =>
        (p.vendorName || '').toLowerCase().includes(q) ||
        (p.productName || '').toLowerCase().includes(q) ||
        (p.productSku && p.productSku.toLowerCase().includes(q)),
    );
  }
  return list;
});

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function openCreateModal() {
  isEditing.value = false;
  editingId.value = null;
  formVendorId.value = '';
  formProductId.value = '';
  formMinQuantity.value = 1;
  const defUom = productsStore.uoms.find((u) => u.isBaseUnit) || productsStore.uoms[0];
  formUomId.value = defUom ? defUom.id : '';
  formUnitPrice.value = 0;
  formLeadTimeDays.value = 1;
  formValidFrom.value = '';
  formValidTo.value = '';
  formError.value = null;
  isFormModalOpen.value = true;
}

function openEditModal(item: VendorProductPriceDto) {
  isEditing.value = true;
  editingId.value = item.id;
  formVendorId.value = item.vendorId;
  formProductId.value = item.productId;
  formMinQuantity.value = Number(item.minQuantity);
  formUomId.value = item.uomId;
  formUnitPrice.value = Number(item.unitPrice);
  formLeadTimeDays.value = item.leadTimeDays;
  formValidFrom.value = item.validFrom ? item.validFrom.substring(0, 10) : '';
  formValidTo.value = item.validTo ? item.validTo.substring(0, 10) : '';
  formError.value = null;
  isFormModalOpen.value = true;
}

function onProductSelectedInForm(prodId: string) {
  const selected = productOptions.value.find((p) => p.id === prodId);
  if (selected && selected.baseUomId) {
    formUomId.value = selected.baseUomId;
  }
}

async function handleSavePrice() {
  formError.value = null;

  if (!formVendorId.value) {
    formError.value = 'Vendor / Pemasok wajib dipilih';
    return;
  }
  if (!formProductId.value) {
    formError.value = 'Produk wajib dipilih';
    return;
  }
  if (!formUomId.value) {
    formError.value = 'Satuan (UoM) wajib dipilih';
    return;
  }
  if (formMinQuantity.value <= 0) {
    formError.value = 'Kuantitas minimal harus lebih besar dari 0';
    return;
  }
  if (formUnitPrice.value < 0) {
    formError.value = 'Harga satuan tidak boleh bernilai negatif';
    return;
  }

  isSaving.value = true;
  try {
    const payload: CreateVendorProductPricePayload = {
      vendorId: formVendorId.value,
      productId: formProductId.value,
      minQuantity: formMinQuantity.value,
      uomId: formUomId.value,
      currencyCode: 'IDR',
      unitPrice: formUnitPrice.value,
      leadTimeDays: formLeadTimeDays.value || 1,
      validFrom: formValidFrom.value || null,
      validTo: formValidTo.value || null,
      isActive: true,
    };

    if (isEditing.value && editingId.value) {
      await purchaseStore.updatePricelist(editingId.value, payload);
    } else {
      await purchaseStore.createPricelist(payload);
    }

    isFormModalOpen.value = false;
    await loadData();
  } catch (err: any) {
    formError.value = err.message || 'Gagal menyimpan aturan harga vendor';
  } finally {
    isSaving.value = false;
  }
}

function openDeleteDialog(item: VendorProductPriceDto) {
  deletingPrice.value = item;
  isDeleteDialogOpen.value = true;
}

async function handleConfirmDelete() {
  if (!deletingPrice.value) return;
  try {
    await purchaseStore.deletePricelist(deletingPrice.value.id);
    isDeleteDialogOpen.value = false;
    deletingPrice.value = null;
    await loadData();
  } catch {
    // Handled in store
  }
}
</script>

<template>
  <div class="vendor-pricelists pa-6">
    <!-- Header -->
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <h1 class="text-h5 font-weight-bold deep-sage--text mb-1">
          Daftar Harga & Rekanan Vendor (Vendor Price Lists)
        </h1>
        <p class="text-body-2 text-medium-emphasis">
          Kelola referensi harga beli spesifik vendor, batas kuantitas diskon bertingkat, dan perkiraan lead time pengiriman
        </p>
      </div>

      <v-btn
        v-if="canManage"
        color="primary"
        prepend-icon="mdi-plus"
        class="text-none font-weight-medium shadow-sm"
        @click="openCreateModal"
      >
        Tambah Harga Vendor
      </v-btn>
    </div>

    <!-- Toolbar Filters -->
    <v-card elevation="0" border rounded="lg" class="pa-4 mb-4">
      <div class="d-flex flex-wrap align-center justify-space-between gap-3">
        <div class="d-flex flex-wrap align-center gap-2">
          <v-select
            v-model="selectedVendorFilter"
            :items="vendorOptions"
            item-title="displayName"
            item-value="id"
            label="Filter Vendor"
            placeholder="Semua Vendor"
            density="compact"
            variant="outlined"
            clearable
            hide-details
            style="min-width: 220px"
            @update:model-value="loadData"
          />

          <v-select
            v-model="selectedProductFilter"
            :items="productOptions"
            item-title="displayName"
            item-value="id"
            label="Filter Produk"
            placeholder="Semua Produk"
            density="compact"
            variant="outlined"
            clearable
            hide-details
            style="min-width: 240px"
            @update:model-value="loadData"
          />
        </div>

        <SearchField
          v-model="searchQuery"
          placeholder="Cari vendor atau produk..."
          style="width: 260px"
        />
      </div>
    </v-card>

    <!-- Table -->
    <DataTable
      :rows="filteredPrices"
      :columns="columns"
      :loading="purchaseStore.isLoading"
      :total="filteredPrices.length"
      empty-title="Belum Ada Daftar Harga Vendor"
      empty-description="Tambahkan daftar harga referensi pemasok untuk mempercepat pembuatan RFQ dan PO otomatis."
    >
      <!-- Vendor Column -->
      <template #cell:vendorName="{ item }">
        <div class="font-weight-medium deep-sage--text">
          {{ item.vendorName }}
        </div>
      </template>

      <!-- Product Column -->
      <template #cell:productName="{ item }">
        <div>
          <span v-if="item.productSku" class="text-caption font-weight-bold text-medium-emphasis mr-1">
            [{{ item.productSku }}]
          </span>
          <span class="font-weight-medium">{{ item.productName }}</span>
        </div>
      </template>

      <!-- Min Quantity Column -->
      <template #cell:minQuantity="{ item }">
        <div class="font-weight-medium">
          {{ Number(item.minQuantity).toLocaleString('id-ID') }} {{ item.uomName }}
        </div>
      </template>

      <!-- Unit Price Column -->
      <template #cell:unitPrice="{ item }">
        <div class="font-weight-bold deep-sage--text">
          {{ formatIdr(item.unitPrice) }}
        </div>
      </template>

      <!-- Lead Time Column -->
      <template #cell:leadTimeDays="{ item }">
        <v-chip size="small" variant="tonal" color="primary">
          {{ item.leadTimeDays }} Hari
        </v-chip>
      </template>

      <!-- Validity Column -->
      <template #cell:validity="{ item }">
        <div class="text-caption text-medium-emphasis">
          <span v-if="item.validFrom || item.validTo">
            {{ formatDate(item.validFrom) }} s/d {{ formatDate(item.validTo) }}
          </span>
          <span v-else>Berlaku Selamanya</span>
        </div>
      </template>

      <!-- Actions Column -->
      <template #cell:actions="{ item }">
        <div class="d-flex justify-center gap-1">
          <v-btn
            v-if="canManage"
            icon="mdi-pencil-outline"
            size="x-small"
            variant="text"
            color="primary"
            @click="openEditModal(item)"
          />
          <v-btn
            v-if="canManage"
            icon="mdi-delete-outline"
            size="x-small"
            variant="text"
            color="error"
            @click="openDeleteDialog(item)"
          />
        </div>
      </template>
    </DataTable>

    <!-- Modal Form (Create / Edit Vendor Product Price) -->
    <v-dialog v-model="isFormModalOpen" max-width="600" persistent>
      <v-card class="pa-4 rounded-lg">
        <h3 class="text-subtitle-1 font-weight-bold deep-sage--text mb-3">
          {{ isEditing ? 'Edit Aturan Harga Vendor' : 'Tambah Harga Referensi Vendor' }}
        </h3>

        <v-alert
          v-if="formError"
          type="error"
          variant="tonal"
          closable
          class="mb-4 rounded-lg"
          @click:close="formError = null"
        >
          {{ formError }}
        </v-alert>

        <v-row>
          <v-col cols="12">
            <v-select
              v-model="formVendorId"
              :items="vendorOptions"
              item-title="displayName"
              item-value="id"
              label="Rekanan Vendor *"
              placeholder="Pilih vendor pemasok..."
              variant="outlined"
              density="comfortable"
              :disabled="isEditing"
            />
          </v-col>

          <v-col cols="12">
            <v-select
              v-model="formProductId"
              :items="productOptions"
              item-title="displayName"
              item-value="id"
              label="Produk / Barang *"
              placeholder="Pilih produk katalog..."
              variant="outlined"
              density="comfortable"
              :disabled="isEditing"
              @update:model-value="onProductSelectedInForm"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-text-field
              v-model="formMinQuantity"
              type="number"
              min="1"
              label="Kuantitas Minimal *"
              variant="outlined"
              density="comfortable"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-select
              v-model="formUomId"
              :items="uomOptions"
              item-title="displayName"
              item-value="id"
              label="Satuan (UoM) *"
              variant="outlined"
              density="comfortable"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-text-field
              v-model="formUnitPrice"
              type="number"
              min="0"
              label="Harga Satuan (IDR) *"
              prefix="Rp"
              variant="outlined"
              density="comfortable"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-text-field
              v-model="formLeadTimeDays"
              type="number"
              min="1"
              label="Waktu Kirim (Hari)"
              suffix="Hari"
              variant="outlined"
              density="comfortable"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-text-field
              v-model="formValidFrom"
              type="date"
              label="Berlaku Mulai (Opsional)"
              variant="outlined"
              density="comfortable"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <v-text-field
              v-model="formValidTo"
              type="date"
              label="Berlaku Hingga (Opsional)"
              variant="outlined"
              density="comfortable"
            />
          </v-col>
        </v-row>

        <div class="d-flex justify-end gap-2 mt-4">
          <v-btn
            variant="text"
            class="text-none"
            :disabled="isSaving"
            @click="isFormModalOpen = false"
          >
            Batal
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-none font-weight-medium"
            :loading="isSaving"
            @click="handleSavePrice"
          >
            Simpan Aturan Harga
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Delete Confirmation Dialog -->
    <ConfirmDialog
      v-model="isDeleteDialogOpen"
      title="Hapus Aturan Harga Vendor?"
      message="Aturan harga ini akan dihapus dari daftar referensi otomatis. Dokumen pembelian lama tidak akan terpengaruh."
      confirm-text="Ya, Hapus"
      cancel-text="Batal"
      color="error"
      icon="mdi-delete-outline"
      @confirm="handleConfirmDelete"
    />
  </div>
</template>

<style scoped>
.vendor-pricelists {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.deep-sage--text {
  color: #344c40;
}

.gap-1 {
  gap: 4px;
}

.gap-2 {
  gap: 8px;
}

.gap-3 {
  gap: 12px;
}
</style>
