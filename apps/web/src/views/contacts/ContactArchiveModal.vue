<script setup lang="ts">
import { ref } from 'vue';
import type { ContactListItemDto, ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore } from '@/stores/contacts';

const props = defineProps<{
  modelValue: boolean;
  contact: ContactListItemDto | ContactDetailDto | null;
  action: 'archive' | 'restore';
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirmed'): void;
}>();

const contactsStore = useContactsStore();
const isProcessing = ref(false);
const errorMessage = ref<string | null>(null);

async function handleConfirm() {
  if (!props.contact) return;

  isProcessing.value = true;
  errorMessage.value = null;

  try {
    const result = props.action === 'archive'
      ? await contactsStore.archiveContact(props.contact.id)
      : await contactsStore.restoreContact(props.contact.id);

    if (result.success) {
      emit('confirmed');
      emit('update:modelValue', false);
    } else {
      errorMessage.value = result.message || 'Operasi gagal.';
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Koneksi ke server gagal.';
  } finally {
    isProcessing.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="480"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="archive-modal-card">
      <div class="modal-body p-6">
        <div class="d-flex align-center ga-3 mb-4">
          <div
            class="action-icon-circle"
            :class="action === 'archive' ? 'icon-archive' : 'icon-restore'"
          >
            <v-icon
              :icon="action === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
              size="24"
            />
          </div>
          <div>
            <h3 class="modal-title">
              {{ action === 'archive' ? 'Arsipkan Kontak Bisnis?' : 'Pulihkan Kontak Bisnis?' }}
            </h3>
            <span class="modal-subtitle">
              {{ contact?.name }}
            </span>
          </div>
        </div>

        <p class="modal-description mb-4">
          <template v-if="action === 'archive'">
            Kontak ini akan dinonaktifkan dari direktori aktif dan pencarian standar. Data historis, transaksi, dan relasi alamat tetap tersimpan aman di database dan dapat dipulihkan sewaktu-waktu.
          </template>
          <template v-else>
            Kontak ini akan diaktifkan kembali ke direktori operasional dan dapat digunakan di semua modul bisnis.
          </template>
        </p>

        <div v-if="errorMessage" class="alert-box alert-error mb-4">
          <v-icon icon="mdi-alert-circle-outline" size="18" class="mr-2" />
          <span>{{ errorMessage }}</span>
        </div>

        <div class="d-flex align-center justify-end ga-3 pt-2">
          <button
            type="button"
            class="btn-secondary"
            :disabled="isProcessing"
            @click="emit('update:modelValue', false)"
          >
            Batal
          </button>
          <button
            type="button"
            :class="action === 'archive' ? 'btn-danger' : 'btn-primary'"
            :disabled="isProcessing"
            @click="handleConfirm"
          >
            <v-progress-circular
              v-if="isProcessing"
              indeterminate
              size="16"
              width="2"
              class="mr-2"
            />
            <span>
              {{ action === 'archive' ? 'Ya, Arsipkan' : 'Ya, Pulihkan' }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.archive-modal-card {
  background-color: #FFFFFF;
  border-radius: 8px;
  border: 1px solid #D9E2DC;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
}

.modal-body {
  padding: 24px;
}

.action-icon-circle {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-archive {
  background-color: #FEF3C7;
  color: #B45309;
}

.icon-restore {
  background-color: #EAF3EB;
  color: #344C40;
}

.modal-title {
  font-size: 16px;
  font-weight: 700;
  color: #344C40;
  margin: 0;
  line-height: 1.2;
}

.modal-subtitle {
  font-size: 13px;
  font-weight: 600;
  color: #5E7A6C;
}

.modal-description {
  font-size: 13px;
  line-height: 1.5;
  color: #475569;
}

.btn-secondary {
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 500;
  color: #344C40;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-secondary:hover {
  background-color: #F1F5F9;
}

.btn-secondary:focus-visible {
  outline: 2px solid #79A88B;
  outline-offset: 2px;
}

.btn-primary {
  background-color: #79A88B;
  border: 1px solid #79A88B;
  border-radius: 6px;
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background-color 0.15s ease-in-out;
}

.btn-primary:hover {
  background-color: #689278;
}

.btn-primary:focus-visible {
  outline: 2px solid #344C40;
  outline-offset: 2px;
}

.btn-danger {
  background-color: #DC2626;
  border: 1px solid #DC2626;
  border-radius: 6px;
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background-color 0.15s ease-in-out;
}

.btn-danger:hover {
  background-color: #B91C1C;
}

.btn-danger:focus-visible {
  outline: 2px solid #7F1D1D;
  outline-offset: 2px;
}

.btn-primary:disabled,
.btn-secondary:disabled,
.btn-danger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.alert-box {
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 12px;
  display: flex;
  align-items: center;
}

.alert-error {
  background-color: #FEF2F2;
  border: 1px solid #FCA5A5;
  color: #991B1B;
}
</style>
