<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { CrmRecordDetailDto, CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';

const props = defineProps<{
  modelValue: boolean;
  lead?: CrmRecordListItemDto | CrmRecordDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', record: any): void;
}>();

const crmStore = useCrmStore();
const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);

const isEditing = computed(() => !!props.lead?.id);

const form = ref({
  title: '',
  contactName: '',
  email: '',
  phone: '',
  description: '',
  source: 'Website',
  expectedRevenue: 0,
  probability: 20,
  priority: 'MEDIUM' as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
});

const sources = [
  'Website',
  'Referral',
  'Exhibition',
  'Cold Call',
  'Social Media',
  'Partner',
  'Other',
];

const priorityOptions = [
  { value: 'LOW', label: 'Rendah', color: '#868E96' },
  { value: 'MEDIUM', label: 'Sedang', color: '#4DABF7' },
  { value: 'HIGH', label: 'Tinggi', color: '#FAB005' },
  { value: 'URGENT', label: 'Mendesak', color: '#FA5252' },
];

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      errorMessage.value = null;
      if (props.lead) {
        form.value = {
          title: props.lead.title,
          contactName: props.lead.contactName || '',
          email: props.lead.email || '',
          phone: props.lead.phone || '',
          description: (props.lead as any).description || '',
          source: props.lead.source || 'Website',
          expectedRevenue: parseFloat(props.lead.expectedRevenue) || 0,
          probability: props.lead.probability || 0,
          priority: props.lead.priority || 'MEDIUM',
        };
      } else {
        form.value = {
          title: '',
          contactName: '',
          email: '',
          phone: '',
          description: '',
          source: 'Website',
          expectedRevenue: 0,
          probability: 20,
          priority: 'MEDIUM',
        };
      }
    }
  },
  { immediate: true }
);

function closeModal() {
  emit('update:modelValue', false);
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
}

function onPhoneKeydown(e: KeyboardEvent) {
  if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'].includes(e.key)) return;
  if (e.ctrlKey || e.metaKey) return;
  if (!/^[0-9+ \-()]$/.test(e.key)) {
    e.preventDefault();
  }
}

async function handleSubmit() {
  if (!form.value.title.trim()) {
    errorMessage.value = 'Judul prospek wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    let result;
    if (isEditing.value && props.lead?.id) {
      result = await crmStore.updateLead(props.lead.id, {
        title: form.value.title.trim(),
        contactName: form.value.contactName.trim() || undefined,
        email: form.value.email.trim() || undefined,
        phone: form.value.phone.trim() || undefined,
        description: form.value.description.trim() || undefined,
        source: form.value.source,
        expectedRevenue: form.value.expectedRevenue,
        probability: form.value.probability,
        priority: form.value.priority,
      });
    } else {
      result = await crmStore.createLead({
        title: form.value.title.trim(),
        contactName: form.value.contactName.trim() || undefined,
        email: form.value.email.trim() || undefined,
        phone: form.value.phone.trim() || undefined,
        description: form.value.description.trim() || undefined,
        source: form.value.source,
        expectedRevenue: form.value.expectedRevenue,
        probability: form.value.probability,
        priority: form.value.priority,
      });
    }
    emit('saved', result);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan prospek.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="650"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2">
          <v-icon color="primary" size="24">
            {{ isEditing ? 'mdi-pencil-outline' : 'mdi-account-plus-outline' }}
          </v-icon>
          <span class="text-subtitle-1 font-weight-bold">
            {{ isEditing ? 'Edit Data Prospek (Lead)' : 'Tambah Prospek Bisnis Baru' }}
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
          <v-row dense>
            <v-col cols="12">
              <v-text-field
                v-model="form.title"
                label="Judul Prospek *"
                placeholder="Contoh: Pengadaan 50 Unit PC & Jaringan Kantor"
                variant="outlined"
                density="comfortable"
                required
                autofocus
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.contactName"
                label="Nama Kontak / Perwakilan"
                placeholder="Nama calon klien"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-account-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-select
                v-model="form.source"
                :items="sources"
                label="Sumber Prospek (Source)"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-bullhorn-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.email"
                label="Email"
                placeholder="nama@perusahaan.co.id"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-email-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.phone"
                label="Nomor Telepon / WhatsApp"
                placeholder="+62 812-xxxx-xxxx"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-phone-outline"
                @keydown="onPhoneKeydown"
                @update:model-value="form.phone = (form.phone || '').replace(/[^0-9+\s\-()]/g, '')"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="form.expectedRevenue"
                label="Estimasi Nilai Penjualan (IDR)"
                prefix="Rp"
                type="number"
                min="0"
                step="100000"
                variant="outlined"
                density="comfortable"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="form.expectedRevenue = Math.max(0, Number(form.expectedRevenue) || 0)"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <div class="px-1">
                <div class="d-flex justify-space-between text-caption text-medium-emphasis mb-1">
                  <span>Probabilitas Keberhasilan</span>
                  <span class="font-weight-bold text-primary">{{ form.probability }}%</span>
                </div>
                <v-slider
                  v-model="form.probability"
                  min="0"
                  max="100"
                  step="5"
                  thumb-label
                  color="primary"
                  density="compact"
                  hide-details
                />
              </div>
            </v-col>

            <v-col cols="12">
              <div class="text-caption text-medium-emphasis mb-1">Prioritas Prospek</div>
              <v-chip-group v-model="form.priority" mandatory selected-class="text-primary font-weight-bold">
                <v-chip
                  v-for="p in priorityOptions"
                  :key="p.value"
                  :value="p.value"
                  filter
                  variant="outlined"
                  size="small"
                >
                  <v-icon start size="14" :color="p.color">mdi-circle</v-icon>
                  {{ p.label }}
                </v-chip>
              </v-chip-group>
            </v-col>

            <v-col cols="12">
              <v-textarea
                v-model="form.description"
                label="Catatan & Deskripsi Kebutuhan"
                placeholder="Rincian informasi kebutuhan calon pelanggan atau hasil obrolan awal..."
                variant="outlined"
                density="comfortable"
                rows="3"
                auto-grow
              />
            </v-col>
          </v-row>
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
          {{ isEditing ? 'Simpan Perubahan' : 'Simpan Prospek' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
