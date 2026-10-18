<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'created', order: { orderNo: string; customer: string; total: string; status: string }): void;
}>();

const customer = ref('PT Sumber Makmur Lestari');
const notes = ref('Pengiriman bertahap ke gudang Cakung');
const isSubmitting = ref(false);

function handleSubmit() {
  isSubmitting.value = true;
  setTimeout(() => {
    isSubmitting.value = false;
    emit('created', {
      orderNo: `SO/2026/00${Math.floor(Math.random() * 90) + 10}`,
      customer: customer.value,
      total: 'Rp 18.500.000',
      status: 'Confirmed',
    });
    emit('update:modelValue', false);
  }, 400);
}
</script>

<template>
  <v-dialog
    :model-value="props.modelValue"
    max-width="500"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="dialog-card pa-6">
      <div class="d-flex align-center justify-space-between mb-4">
        <h3 class="dialog-title mb-0">Buat Pesanan Penjualan Baru</h3>
        <button
          type="button"
          class="dialog-close-btn"
          aria-label="Tutup"
          @click="emit('update:modelValue', false)"
        >
          <v-icon icon="mdi-close" size="18" />
        </button>
      </div>

      <form @submit.prevent="handleSubmit">
        <div class="form-group mb-4">
          <label class="form-label mb-1 d-block">Nama Pelanggan (PT/CV/Toko)</label>
          <input
            v-model="customer"
            type="text"
            required
            class="form-input"
            placeholder="Contoh: PT Sumber Makmur Lestari"
          />
        </div>

        <div class="form-group mb-4">
          <label class="form-label mb-1 d-block">Catatan Transaksi</label>
          <textarea
            v-model="notes"
            rows="3"
            class="form-input"
            placeholder="Keterangan pengiriman, termin pembayaran..."
          />
        </div>

        <div class="d-flex align-center justify-end ga-2 pt-2">
          <button
            type="button"
            class="btn-secondary"
            @click="emit('update:modelValue', false)"
          >
            Batal
          </button>
          <button
            type="submit"
            class="btn-primary"
            :disabled="isSubmitting"
          >
            {{ isSubmitting ? 'Menyimpan...' : 'Simpan Pesanan' }}
          </button>
        </div>
      </form>
    </div>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  box-shadow: var(--erp-shadow-lg);
}

.dialog-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.dialog-close-btn {
  background: transparent;
  border: none;
  color: var(--erp-text-muted);
  cursor: pointer;
}

.form-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.form-input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  font-size: 13px;
  color: var(--erp-text-primary);
  outline: none;
  font-family: inherit;
}

.form-input:focus {
  border-color: var(--erp-primary);
}

.btn-secondary {
  padding: 8px 16px;
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.btn-primary {
  padding: 8px 18px;
  background-color: var(--erp-primary);
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
}

.btn-primary:hover {
  background-color: var(--erp-primary-hover);
}
</style>
