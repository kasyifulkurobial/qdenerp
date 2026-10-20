<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { CrmStageDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';

const props = defineProps<{
  modelValue: boolean;
  stage?: CrmStageDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', stage: any): void;
}>();

const crmStore = useCrmStore();
const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);

const isEditing = computed(() => !!props.stage?.id);

const form = ref({
  name: '',
  sequence: 10,
  isDefault: false,
});

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      errorMessage.value = null;
      if (props.stage) {
        form.value = {
          name: props.stage.name,
          sequence: props.stage.sequence,
          isDefault: props.stage.isDefault,
        };
      } else {
        const highestSeq = crmStore.stages.reduce((max, s) => Math.max(max, s.sequence), 0);
        form.value = {
          name: '',
          sequence: highestSeq + 10,
          isDefault: false,
        };
      }
    }
  }
);

function closeModal() {
  emit('update:modelValue', false);
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
}

async function handleSubmit() {
  if (!form.value.name.trim()) {
    errorMessage.value = 'Nama tahapan pipeline wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    let result;
    if (isEditing.value && props.stage?.id) {
      result = await crmStore.updateStage(props.stage.id, {
        name: form.value.name.trim(),
        sequence: form.value.sequence,
        isDefault: form.value.isDefault,
      });
    } else {
      result = await crmStore.createStage({
        name: form.value.name.trim(),
        sequence: form.value.sequence,
        isDefault: form.value.isDefault,
      });
    }
    emit('saved', result);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan tahapan pipeline.';
  } finally {
    isSubmitting.value = false;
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
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2">
          <v-icon color="primary" size="24">
            {{ isEditing ? 'mdi-pencil-outline' : 'mdi-view-column-outline' }}
          </v-icon>
          <span class="text-subtitle-1 font-weight-bold">
            {{ isEditing ? 'Edit Tahapan Pipeline' : 'Tambah Tahapan Pipeline' }}
          </span>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" @click="closeModal" />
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

        <v-form @submit.prevent="handleSubmit">
          <v-text-field
            v-model="form.name"
            label="Nama Tahapan Pipeline *"
            placeholder="Contoh: Negosiasi Kontrak, Evaluasi Teknis"
            variant="outlined"
            density="comfortable"
            class="mb-3"
            required
            autofocus
          />

          <v-text-field
            v-model.number="form.sequence"
            label="Nomor Urutan (Sequence) *"
            type="number"
            min="1"
            step="5"
            variant="outlined"
            density="comfortable"
            hint="Menentukan urutan kolom dari kiri ke kanan pada papan Kanban."
            persistent-hint
            class="mb-3"
            @keydown="onPositiveNumberKeydown"
            @update:model-value="form.sequence = Math.max(1, Number(form.sequence) || 1)"
          />

          <v-checkbox
            v-model="form.isDefault"
            label="Jadikan sebagai tahapan awal default untuk peluang baru"
            color="primary"
            density="compact"
            hide-details
          />
        </v-form>
      </v-card-text>

      <v-card-actions class="px-6 py-4 border-t d-flex justify-end ga-2">
        <v-btn variant="text" :disabled="isSubmitting" @click="closeModal">
          Batal
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="isSubmitting"
          prepend-icon="mdi-check"
          @click="handleSubmit"
        >
          {{ isEditing ? 'Simpan Perubahan' : 'Buat Tahapan' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
