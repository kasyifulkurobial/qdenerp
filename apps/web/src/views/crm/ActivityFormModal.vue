<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';

const props = defineProps<{
  modelValue: boolean;
  activity?: CrmActivityDto | null;
  defaultCrmRecordId?: string;
  defaultCrmRecordTitle?: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', record: any): void;
}>();

const crmStore = useCrmStore();
const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);

const isEditing = computed(() => !!props.activity?.id);

const form = ref({
  crmRecordId: '',
  type: 'CALL' as 'CALL' | 'EMAIL' | 'MEETING' | 'TODO',
  title: '',
  description: '',
  dueDate: '',
  dueTime: '10:00',
  status: 'PENDING' as 'PENDING' | 'COMPLETED' | 'CANCELLED',
});

const activityTypes = [
  { value: 'CALL', label: 'Panggilan Telepon', icon: 'mdi-phone-outline', color: '#4DABF7' },
  { value: 'EMAIL', label: 'Email Follow-up', icon: 'mdi-email-outline', color: '#FAB005' },
  { value: 'MEETING', label: 'Pertemuan / Meeting', icon: 'mdi-account-group-outline', color: '#79A88B' },
  { value: 'TODO', label: 'Tugas / To-do', icon: 'mdi-checkbox-marked-circle-outline', color: '#868E96' },
];

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      errorMessage.value = null;
      if (props.activity) {
        const due = new Date(props.activity.dueAt);
        const yyyy = due.getFullYear();
        const mm = String(due.getMonth() + 1).padStart(2, '0');
        const dd = String(due.getDate()).padStart(2, '0');
        const hh = String(due.getHours()).padStart(2, '0');
        const min = String(due.getMinutes()).padStart(2, '0');

        form.value = {
          crmRecordId: props.activity.crmRecordId,
          type: props.activity.type,
          title: props.activity.title,
          description: props.activity.description || '',
          dueDate: `${yyyy}-${mm}-${dd}`,
          dueTime: `${hh}:${min}`,
          status: props.activity.status,
        };
      } else {
        const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
        const yyyy = tomorrow.getFullYear();
        const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
        const dd = String(tomorrow.getDate()).padStart(2, '0');

        form.value = {
          crmRecordId: props.defaultCrmRecordId || '',
          type: 'CALL',
          title: '',
          description: '',
          dueDate: `${yyyy}-${mm}-${dd}`,
          dueTime: '10:00',
          status: 'PENDING',
        };
      }
    }
  },
  { immediate: true }
);

function closeModal() {
  emit('update:modelValue', false);
}

async function handleSubmit() {
  if (!form.value.title.trim()) {
    errorMessage.value = 'Judul aktivitas wajib diisi.';
    return;
  }
  if (!form.value.dueDate) {
    errorMessage.value = 'Tanggal tenggat waktu wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const combinedDueAt = new Date(`${form.value.dueDate}T${form.value.dueTime || '10:00'}:00`).toISOString();

    let result;
    if (isEditing.value && props.activity?.id) {
      result = await crmStore.updateActivity(props.activity.id, {
        type: form.value.type,
        title: form.value.title.trim(),
        description: form.value.description.trim() || undefined,
        dueAt: combinedDueAt,
        status: form.value.status,
      });
    } else {
      result = await crmStore.createActivity({
        crmRecordId: form.value.crmRecordId,
        type: form.value.type,
        title: form.value.title.trim(),
        description: form.value.description.trim() || undefined,
        dueAt: combinedDueAt,
      });
    }
    emit('saved', result);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan aktivitas.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="550"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2">
          <v-icon color="primary" size="24">
            {{ isEditing ? 'mdi-pencil-outline' : 'mdi-calendar-plus-outline' }}
          </v-icon>
          <span class="text-subtitle-1 font-weight-bold">
            {{ isEditing ? 'Ubah Rencana Aktivitas' : 'Jadwalkan Aktivitas Follow-up' }}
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

        <div v-if="defaultCrmRecordTitle" class="mb-4 pa-2 px-3 rounded bg-surface-variant d-flex align-center ga-2">
          <v-icon size="18" color="primary">mdi-link-variant</v-icon>
          <span class="text-caption text-medium-emphasis">Terkait:</span>
          <span class="text-caption font-weight-bold">{{ defaultCrmRecordTitle }}</span>
        </div>

        <v-form @submit.prevent="handleSubmit">
          <div class="mb-4">
            <div class="text-caption text-medium-emphasis mb-1">Tipe Aktivitas *</div>
            <v-chip-group v-model="form.type" mandatory selected-class="text-primary font-weight-bold">
              <v-chip
                v-for="t in activityTypes"
                :key="t.value"
                :value="t.value"
                filter
                variant="outlined"
                size="small"
              >
                <v-icon start size="16" :color="t.color">{{ t.icon }}</v-icon>
                {{ t.label }}
              </v-chip>
            </v-chip-group>
          </div>

          <v-text-field
            v-model="form.title"
            label="Judul Ringkas Aktivitas *"
            placeholder="Contoh: Telepon konfirmasi draf penawaran"
            variant="outlined"
            density="comfortable"
            class="mb-3"
            required
            autofocus
          />

          <v-row dense class="mb-2">
            <v-col cols="12" sm="7">
              <v-text-field
                v-model="form.dueDate"
                label="Tanggal Tenggat (Due Date) *"
                type="date"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-calendar-outline"
                required
              />
            </v-col>
            <v-col cols="12" sm="5">
              <v-text-field
                v-model="form.dueTime"
                label="Jam"
                type="time"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-clock-outline"
              />
            </v-col>
          </v-row>

          <v-select
            v-if="isEditing"
            v-model="form.status"
            :items="[
              { value: 'PENDING', title: 'Belum Selesai (Pending)' },
              { value: 'COMPLETED', title: 'Sudah Selesai (Completed)' },
              { value: 'CANCELLED', title: 'Dibatalkan (Cancelled)' },
            ]"
            item-value="value"
            item-title="title"
            label="Status Aktivitas"
            variant="outlined"
            density="comfortable"
            class="mb-3"
          />

          <v-textarea
            v-model="form.description"
            label="Catatan & Agenda Pembahasan"
            placeholder="Poin penting yang perlu dibahas atau hasil follow-up..."
            variant="outlined"
            density="comfortable"
            rows="3"
            auto-grow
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
          {{ isEditing ? 'Simpan Perubahan' : 'Jadwalkan' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
