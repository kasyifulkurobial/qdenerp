<script setup lang="ts">
import { ref, watch } from 'vue';
import type { CrmRecordListItemDto, CrmRecordDetailDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';

const props = defineProps<{
  modelValue: boolean;
  opportunity: CrmRecordListItemDto | CrmRecordDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirmed', record: any): void;
}>();

const crmStore = useCrmStore();
const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);
const lostReason = ref('');

const presetReasons = [
  'Harga terlalu tinggi / melampaui anggaran klien',
  'Klien memilih solusi dari kompetitor',
  'Proyek dibatalkan oleh pihak klien',
  'Tidak ada respon dari klien setelah beberapa follow-up',
  'Kebutuhan fitur spesifik belum didukung',
];

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      lostReason.value = '';
      errorMessage.value = null;
    }
  }
);

function closeModal() {
  emit('update:modelValue', false);
}

function selectPreset(reason: string) {
  lostReason.value = reason;
}

async function handleConfirm() {
  if (!props.opportunity?.id) return;
  if (!lostReason.value.trim()) {
    errorMessage.value = 'Alasan kegagalan/kekalahan wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const res = await crmStore.markOpportunityLost(props.opportunity.id, lostReason.value.trim());
    emit('confirmed', res);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menandai peluang Kalah.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="500"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2 text-error">
          <v-icon size="24" color="error">mdi-close-circle-outline</v-icon>
          <span class="text-subtitle-1 font-weight-bold">Tandai Peluang Kalah (Lost)</span>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="Tutup" title="Tutup" @click="closeModal" />
      </v-card-title>

      <v-card-text class="pa-6">
        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="compact"
          class="mb-4"
          closable
        >
          {{ errorMessage }}
        </v-alert>

        <p class="text-body-2 text-medium-emphasis mb-3">
          Tentukan alasan mengapa peluang <strong>"{{ opportunity?.title }}"</strong> tidak berhasil dimenangkan untuk evaluasi tim penjualan:
        </p>

        <div class="mb-3">
          <div class="text-caption text-medium-emphasis mb-1">Pilihan Cepat:</div>
          <div class="d-flex flex-wrap ga-1">
            <v-chip
              v-for="preset in presetReasons"
              :key="preset"
              size="x-small"
              variant="tonal"
              color="secondary"
              @click="selectPreset(preset)"
            >
              {{ preset }}
            </v-chip>
          </div>
        </div>

        <v-textarea
          v-model="lostReason"
          label="Alasan Kekalahan *"
          placeholder="Jelaskan alasan kekalahan atau keputusan klien..."
          variant="outlined"
          density="comfortable"
          rows="3"
          required
          autofocus
        />
      </v-card-text>

      <v-card-actions class="px-6 py-4 border-t d-flex justify-end ga-2">
        <v-btn variant="text" :disabled="isSubmitting" @click="closeModal">
          Batal
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          :loading="isSubmitting"
          prepend-icon="mdi-thumb-down-outline"
          @click="handleConfirm"
        >
          Tandai Kalah
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
