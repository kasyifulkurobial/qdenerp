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
    error.value = err?.message || 'Could not load product packagings';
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
    modalError.value = 'Packaging name is required';
    return;
  }
  if (!form.value.quantity || form.value.quantity <= 0) {
    modalError.value = 'Contained quantity must be greater than zero';
    return;
  }

  modalLoading.value = true;
  modalError.value = null;

  try {
    const payload = {
      name: form.value.name.trim(),
      quantity: form.value.quantity,
      barcode: form.value.barcode.trim() || null,
      isDefaultSales: form.value.isDefaultSales,
      isDefaultPurchase: form.value.isDefaultPurchase,
      sequence: form.value.sequence,
    };
    if (isEditing.value && editingId.value) {
      await productsApiService.updateProductPackaging(editingId.value, payload);
    } else {
      await productsApiService.createProductPackaging(props.productId, payload);
    }
    isModalOpen.value = false;
    loadPackagings();
  } catch (err: any) {
    modalError.value = err?.message || 'Could not save packaging';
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
  error.value = null;
  try {
    await productsApiService.deleteProductPackaging(deletingPackaging.value.id);
    isDeleteOpen.value = false;
    deletingPackaging.value = null;
    loadPackagings();
  } catch (err: any) {
    error.value = err?.message || 'Could not delete packaging';
    isDeleteOpen.value = false;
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
        <h2 class="wp-doc-section-title mb-0">Product Packagings</h2>
        <div class="text-caption text-medium-emphasis">
          Define packaging tiers (Box, Pack, Carton, Pallet) and packaging barcodes for fast scanning.
        </div>
      </div>
      <v-btn
        v-if="!readonly"
        size="small"
        color="primary"
        variant="tonal"
        class="text-none"
        prepend-icon="mdi-package-variant-plus"
        @click="openAddModal"
      >
        Add packaging
      </v-btn>
    </div>

    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-3"
      closable
      @click:close="error = null"
    >
      {{ error }}
    </v-alert>

    <div
      v-if="!loading && packagings.length === 0"
      class="empty-packaging pa-6 text-center text-medium-emphasis"
    >
      <v-icon icon="mdi-package-variant-closed" size="36" class="mb-2" />
      <div class="text-body-2 font-weight-medium">No packagings defined yet</div>
      <div class="text-caption">
        This product is traded in its base unit ({{ baseUomSymbol }}). Add packagings such as Box or Pack if needed.
      </div>
    </div>

    <v-table v-else-if="packagings.length > 0" density="comfortable" class="packaging-table">
      <thead>
        <tr>
          <th class="text-left">Packaging</th>
          <th class="text-left">Contained quantity</th>
          <th class="text-left">Barcode</th>
          <th class="text-left">Default</th>
          <th v-if="!readonly" class="text-left" style="width: 110px;">Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="pkg in packagings" :key="pkg.id">
          <td class="text-left font-weight-medium">
            <div class="d-flex align-center">
              <v-icon icon="mdi-package-variant" size="18" class="mr-2 text-medium-emphasis" />
              <span>{{ pkg.name }}</span>
            </div>
          </td>
          <td class="text-left wp-num font-weight-bold">
            {{ parseFloat(pkg.quantity) }}
            <span class="text-caption font-weight-regular text-medium-emphasis ml-1">{{ baseUomSymbol }}</span>
          </td>
          <td class="text-left">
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
          <td class="text-left">
            <div class="d-flex gap-1">
              <v-chip v-if="pkg.isDefaultSales" size="x-small" variant="flat" color="info">Sales</v-chip>
              <v-chip v-if="pkg.isDefaultPurchase" size="x-small" variant="flat" color="secondary">Purchase</v-chip>
              <span v-if="!pkg.isDefaultSales && !pkg.isDefaultPurchase" class="text-caption text-medium-emphasis">—</span>
            </div>
          </td>
          <td v-if="!readonly" class="text-left">
            <v-btn
              size="x-small"
              variant="text"
              icon="mdi-pencil-outline"
              aria-label="Edit packaging"
              title="Edit packaging"
              @click="openEditModal(pkg)"
            />
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              icon="mdi-delete-outline"
              aria-label="Delete packaging"
              title="Delete packaging"
              @click="promptDelete(pkg)"
            />
          </td>
        </tr>
      </tbody>
    </v-table>

    <div v-if="loading" class="pa-4 text-center">
      <v-progress-circular indeterminate size="24" color="primary" />
    </div>

    <v-dialog v-model="isModalOpen" max-width="500px" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <span class="text-h6">{{ isEditing ? 'Edit packaging' : 'Add product packaging' }}</span>
          <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="isModalOpen = false" />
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
                label="Packaging name *"
                placeholder="e.g. Box of 24, Pack of 10, Carton, Pallet"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="form.quantity"
                label="Contained quantity *"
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
                label="Packaging barcode (optional)"
                placeholder="EAN / GS1 barcode"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-barcode"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-checkbox
                v-model="form.isDefaultSales"
                label="Default for Sales"
                density="compact"
                hide-details
                color="info"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-checkbox
                v-model="form.isDefaultPurchase"
                label="Default for Purchase"
                density="compact"
                hide-details
                color="secondary"
              />
            </v-col>
          </v-row>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" :disabled="modalLoading" @click="isModalOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" class="text-none" :loading="modalLoading" @click="submitModal">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Delete packaging?"
      :message="`Are you sure you want to remove packaging '${deletingPackaging?.name}'?`"
      confirm-text="Delete"
      color="error"
      icon="mdi-trash-can-outline"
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

button:focus-visible,
:deep(.v-btn:focus-visible) {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
