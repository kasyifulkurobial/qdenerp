<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  documentNumber: string;
  isLoading?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm', reason: string): void;
}>();

const reason = ref('');
const error = ref('');

function close() {
  reason.value = '';
  error.value = '';
  emit('update:modelValue', false);
}

function submit() {
  if (!reason.value.trim()) {
    error.value = 'Alasan pembatalan wajib diisi untuk kepatuhan audit';
    return;
  }
  emit('confirm', reason.value.trim());
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="500"
    persistent
    @update:model-value="close"
  >
    <v-card class="pa-4 rounded-lg">
      <div class="d-flex align-center gap-2 mb-3">
        <v-avatar color="red-lighten-5" size="36" rounded="lg">
          <v-icon color="error" size="20">mdi-alert-octagon-outline</v-icon>
        </v-avatar>
        <div>
          <h3 class="text-subtitle-1 font-weight-bold text-error">
            Batalkan Dokumen Pembelian
          </h3>
          <p class="text-caption text-medium-emphasis">
            Nomor Dokumen: {{ documentNumber }}
          </p>
        </div>
      </div>

      <p class="text-body-2 mb-4 text-high-emphasis">
        Tindakan ini bersifat final. Dokumen yang telah dibatalkan tidak dapat dikonfirmasi kembali menjadi pesanan resmi.
      </p>

      <v-textarea
        v-model="reason"
        label="Alasan Pembatalan (Audit Requirement) *"
        placeholder="Contoh: Penawaran vendor melebihi plafon anggaran atau barang tidak lagi dibutuhkan"
        rows="3"
        variant="outlined"
        density="comfortable"
        :error-messages="error"
        counter="255"
        auto-grow
      />

      <div class="d-flex justify-end gap-2 mt-4">
        <v-btn
          variant="text"
          class="text-none"
          :disabled="isLoading"
          @click="close"
        >
          Kembali
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          class="text-none font-weight-medium"
          :loading="isLoading"
          @click="submit"
        >
          Konfirmasi Pembatalan
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.gap-2 {
  gap: 8px;
}
</style>
