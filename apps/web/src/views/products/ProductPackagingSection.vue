<script setup lang="ts">
import { ref, onMounted, watch } from 'vue';
import type { ProductPackagingDto } from '@nusa-erp/core-manifest';
import { productsApiService } from '@/features/products/products.service';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const props = withDefaults(
  defineProps<{
    productId: string;
    baseUomSymbol?: string;
    readonly?: boolean;
  }>(),
  {
    baseUomSymbol: 'pcs',
    readonly: false,
  },
);

const packagings = ref<ProductPackagingDto[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

// Create / Edit Modal
const isModalOpen = ref(false);
const isEditing = ref(false);
const editingId = ref<string | null>(null);
const modalLoading = ref(false);
const modalError = ref<string | null>(null);

const form = ref({
  name: '',
  quantity: 1,
  barcode: '',
  isDefaultSales: false,
  isDefaultPurchase: false,
  sequence: 0,
});

// Delete Confirm
const isDeleteOpen = ref(false);
const deletingPackaging = ref<ProductPackagingDto | null>(null);
const deleteLoading = ref(false);

async function loadPackagings() {
  if (!props.productId) return;
  loading.value = true;
  error.value = null;
  try {
    packagings.value = await productsApiService.getProductPackagings(props.productId);
  } catch (err: any) {
    error.value = err?.message || 'Gagal memuat kemasan produk';
  } finally {
    loading.value = false;
  }
}

function openAddModal() {
  isEditing.value = false;
  editingId.value = null;
  modalError.value = null;
  form.value = {
    name: '',
    quantity: 12,
    barcode: '',
    isDefaultSales: false,
    isDefaultPurchase: false,
    sequence: (packagings.value.length + 1) * 10,
  };
  isModalOpen.value = true;
}

function openEditModal(pkg: ProductPackagingDto) {
  isEditing.value = true;
  editingId.value = pkg.id;
  modalError.value = null;
  form.value = {
    name: pkg.name,
    quantity: parseFloat(pkg.quantity),
    barcode: pkg.barcode || '',
    isDefaultSales: pkg.isDefaultSales,
    isDefaultPurchase: pkg.isDefaultPurchase,
    sequence: pkg.sequence,
  };
  isModalOpen.value = true;
}

async function submitModal() {
  if (!form.value.name.trim()) {
    modalError.value = 'Nama kemasan harus diisi';
    return;
  }
  if (!form.value.quantity || form.value.quantity <= 0) {
    modalError.value = 'Jumlah isi harus lebih besar dari 0';
    return;
  }

  modalLoading.value = true;
  modalError.value = null;

  try {
    if (isEditing.value && editingId.value) {
      await productsApiService.updateProductPackaging(editingId.value, {
        name: form.value.name.trim(),
        quantity: form.value.quantity,
        barcode: form.value.barcode.trim() || null,
        isDefaultSales: form.value.isDefaultSales,
        isDefaultPurchase: form.value.isDefaultPurchase,
        sequence: form.value.sequence,
      });
    } else {
      await productsApiService.createProductPackaging(props.productId, {
        productId: props.productId,
        name: form.value.name.trim(),
        quantity: form.value.quantity,
        barcode: form.value.barcode.trim() || null,
        isDefaultSales: form.value.isDefaultSales,
        isDefaultPurchase: form.value.isDefaultPurchase,
        sequence: form.value.sequence,
      });
    }
    isModalOpen.value = false;
    loadPackagings();
  } catch (err: any) {
    modalError.value = err?.message || 'Gagal menyimpan kemasan';
  } finally {
    modalLoading.value = false;
  }
}

function promptDelete(pkg: ProductPackagingDto) {
  deletingPackaging.value = pkg;
  isDeleteOpen.value = true;
}

async function confirmDelete() {
  if (!deletingPackaging.value) return;
  deleteLoading.value = true;
  try {
    await productsApiService.deleteProductPackaging(deletingPackaging.value.id);
    isDeleteOpen.value = false;
    loadPackagings();
  } catch (err: any) {
    alert(err?.message || 'Gagal menghapus kemasan');
  } finally {
    deleteLoading.value = false;
  }
}

onMounted(loadPackagings);
watch(() => props.productId, loadPackagings);
</script>

<template>
  <section class="wp-doc-section">
    <div class="d-flex align-center justify-space-between mb-3">
      <div>
        <h2 class="wp-doc-section-title mb-0">Satuan Kemasan (Product Packaging)</h2>
        <div class="text-caption text-medium-emphasis">
          Definisikan tingkatan kemasan (Dus, Pack, Box, Pallet) dan barcode kemasan untuk scanning cepat.
        </div>
      </div>
      <v-btn
        v-if="!readonly"
        size="small"
        color="primary"
        variant="tonal"
        prepend-icon="mdi-package-variant-plus"
        @click="openAddModal"
      >
        Tambah Kemasan
      </v-btn>
    </div>

    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-3"
    >
      {{ error }}
    </v-alert>

    <!-- Empty State -->
    <div
      v-if="!loading && packagings.length === 0"
      class="empty-packaging pa-6 text-center text-medium-emphasis"
    >
      <v-icon icon="mdi-package-variant-closed" size="36" class="mb-2" />
      <div class="text-body-2 font-weight-medium">Belum ada kemasan khusus</div>
      <div class="text-caption">
        Produk hanya diperjualbelikan dalam satuan dasar ({{ baseUomSymbol }}). Tambahkan kemasan seperti Dus atau Pack jika ada.
      </div>
    </div>

    <!-- Table of Packagings -->
    <v-table v-else-if="packagings.length > 0" density="comfortable" class="packaging-table">
      <thead>
        <tr>
          <th>Nama Kemasan</th>
          <th class="text-right">Isi Satuan Dasar</th>
          <th>Barcode Kemasan</th>
          <th>Default</th>
          <th v-if="!readonly" class="text-right" style="width: 100px;">Aksi</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="pkg in packagings" :key="pkg.id">
          <td class="font-weight-medium">
            <div class="d-flex align-center">
              <v-icon icon="mdi-package-variant" size="18" class="mr-2 text-medium-emphasis" />
              <span>{{ pkg.name }}</span>
            </div>
          </td>
          <td class="text-right font-weight-bold">
            {{ parseFloat(pkg.quantity) }}
            <span class="text-caption font-weight-regular text-medium-emphasis ml-1">{{ baseUomSymbol }}</span>
          </td>
          <td>
            <v-chip
              v-if="pkg.barcode"
              size="x-small"
              variant="tonal"
              color="primary"
              prepend-icon="mdi-barcode"
            >
              {{ pkg.barcode }}
            </v-chip>
            <span v-else class="text-caption text-medium-emphasis">—</span>
          </td>
          <td>
            <div class="d-flex gap-1">
              <v-chip
                v-if="pkg.isDefaultSales"
                size="x-small"
                variant="flat"
                color="info"
              >
                Jual
              </v-chip>
              <v-chip
                v-if="pkg.isDefaultPurchase"
                size="x-small"
                variant="flat"
                color="secondary"
              >
                Beli
              </v-chip>
              <span v-if="!pkg.isDefaultSales && !pkg.isDefaultPurchase" class="text-caption text-medium-emphasis">—</span>
            </div>
          </td>
          <td v-if="!readonly" class="text-right">
            <v-btn
              size="x-small"
              variant="text"
              icon="mdi-pencil-outline"
              title="Edit Kemasan"
              @click="openEditModal(pkg)"
            />
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              icon="mdi-delete-outline"
              title="Hapus Kemasan"
              @click="promptDelete(pkg)"
            />
          </td>
        </tr>
      </tbody>
    </v-table>

    <div v-if="loading" class="pa-4 text-center">
      <v-progress-circular indeterminate size="24" color="primary" />
    </div>

    <!-- Modal Form -->
    <v-dialog v-model="isModalOpen" max-width="500px" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <span class="text-h6">{{ isEditing ? 'Edit Kemasan' : 'Tambah Kemasan Produk' }}</span>
          <v-btn icon="mdi-close" variant="text" density="compact" @click="isModalOpen = false" />
        </v-card-title>

        <v-card-text class="px-4 py-2">
          <v-alert
            v-if="modalError"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-3"
            closable
            @click:close="modalError = null"
          >
            {{ modalError }}
          </v-alert>

          <v-row dense>
            <v-col cols="12">
              <v-text-field
                v-model="form.name"
                label="Nama Kemasan *"
                placeholder="Contoh: Dus isi 24, Pack isi 10, Box, Pallet"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="form.quantity"
                label="Isi Satuan Dasar *"
                type="number"
                min="0.0001"
                step="any"
                variant="outlined"
                density="comfortable"
                :suffix="baseUomSymbol"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.barcode"
                label="Barcode Kemasan (Opsional)"
                placeholder="Barcode dus/pack"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-barcode"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-checkbox
                v-model="form.isDefaultSales"
                label="Default untuk Penjualan"
                density="compact"
                hide-details
                color="info"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-checkbox
                v-model="form.isDefaultPurchase"
                label="Default untuk Pembelian"
                density="compact"
                hide-details
                color="secondary"
              />
            </v-col>
          </v-row>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" :disabled="modalLoading" @click="isModalOpen = false">
            Batal
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="modalLoading"
            @click="submitModal"
          >
            Simpan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Delete Confirm -->
    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Hapus Kemasan"
      :message="`Apakah Anda yakin ingin menghapus kemasan '${deletingPackaging?.name}'?`"
      confirm-text="Hapus"
      confirm-color="error"
      :loading="deleteLoading"
      @confirm="confirmDelete"
    />
  </section>
</template>

<style scoped>
.empty-packaging {
  border: 1px dashed rgba(var(--v-border-color), 0.2);
  border-radius: 8px;
  background: rgba(var(--v-theme-surface), 0.4);
}

.packaging-table {
  border: 1px solid rgba(var(--v-border-color), 0.12);
  border-radius: 8px;
}

.gap-1 {
  gap: 4px;
}
</style>
