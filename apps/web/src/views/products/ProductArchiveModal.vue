<script setup lang="ts">
import { computed } from 'vue';
import type { ProductListItemDto, ProductDetailDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';

const props = defineProps<{
  modelValue: boolean;
  product: ProductListItemDto | ProductDetailDto | null;
  actionType: 'archive' | 'restore';
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirmed'): void;
}>();

const productsStore = useProductsStore();

const isArchive = computed(() => props.actionType === 'archive');

async function handleConfirm() {
  if (!props.product) return;

  let success = false;
  if (isArchive.value) {
    success = await productsStore.archiveProduct(props.product.id);
  } else {
    success = await productsStore.restoreProduct(props.product.id);
  }

  if (success) {
    emit('confirmed');
    emit('update:modelValue', false);
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="480"
    persistent
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="archive-modal-card">
      <div class="modal-body p-6 text-center">
        <div
          class="icon-badge mx-auto mb-4"
          :class="{ 'is-archive': isArchive, 'is-restore': !isArchive }"
        >
          <v-icon
            :icon="isArchive ? 'mdi-archive-arrow-down-outline' : 'mdi-restore'"
            size="28"
          />
        </div>

        <h3 class="modal-title mb-2">
          {{ isArchive ? 'Arsipkan Produk Ini?' : 'Pulihkan Produk Ini?' }}
        </h3>

        <p class="modal-desc mb-4">
          <span v-if="isArchive">
            Produk <strong>{{ product?.name }}</strong> ({{ product?.internalReference || 'Tanpa SKU' }})
            akan dinonaktifkan dari katalog operasional aktif, namun riwayat data tetap tersimpan aman.
          </span>
          <span v-else>
            Produk <strong>{{ product?.name }}</strong> ({{ product?.internalReference || 'Tanpa SKU' }})
            akan diaktifkan kembali dan dapat dipilih dalam transaksi penjualan serta pembelian.
          </span>
        </p>

        <div class="action-buttons d-flex justify-center ga-3 mt-6">
          <button
            type="button"
            class="btn-cancel"
            :disabled="productsStore.isSaving"
            @click="$emit('update:modelValue', false)"
          >
            Batal
          </button>
          <button
            type="button"
            class="btn-confirm"
            :class="{ 'is-archive-btn': isArchive, 'is-restore-btn': !isArchive }"
            :disabled="productsStore.isSaving"
            @click="handleConfirm"
          >
            <v-progress-circular
              v-if="productsStore.isSaving"
              indeterminate
              size="16"
              width="2"
              class="mr-1"
            />
            <span>{{ isArchive ? 'Ya, Arsipkan' : 'Ya, Pulihkan' }}</span>
          </button>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.archive-modal-card {
  background-color: var(--erp-surface);
  border-radius: 8px;
  border: 1px solid var(--erp-border);
  box-shadow: 0 10px 25px rgba(52, 76, 64, 0.08);
  color: var(--erp-text-primary);
}

.modal-body {
  padding: 24px;
}

.icon-badge {
  width: 54px;
  height: 54px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-badge.is-archive {
  background-color: var(--erp-status-warning-bg);
  color: #D97706;
}

.icon-badge.is-restore {
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}

.modal-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.modal-desc {
  font-size: 13px;
  color: var(--erp-text-secondary);
  line-height: 1.5;
}

.btn-cancel {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  background-color: transparent;
  color: var(--erp-text-secondary);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  cursor: pointer;
}

.btn-cancel:hover {
  background-color: var(--erp-surface-raised);
}

.btn-cancel:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.btn-confirm {
  display: flex;
  align-items: center;
  padding: 8px 20px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.btn-confirm.is-archive-btn {
  background-color: #D97706;
}

.btn-confirm.is-restore-btn {
  background-color: var(--erp-action);
}

.btn-confirm:hover:not(:disabled) {
  opacity: 0.92;
}

.btn-confirm:focus-visible {
  outline: 2px solid var(--erp-primary);
}

.btn-confirm:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
