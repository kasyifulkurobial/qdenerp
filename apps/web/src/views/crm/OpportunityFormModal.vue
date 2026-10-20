<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { CrmRecordDetailDto, CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useContactsStore } from '@/stores/contacts';

const props = defineProps<{
  modelValue: boolean;
  opportunity?: CrmRecordListItemDto | CrmRecordDetailDto | null;
  initialStageId?: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', record: any): void;
}>();

const crmStore = useCrmStore();
const contactsStore = useContactsStore();

const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);

const isEditing = computed(() => !!props.opportunity?.id);

const form = ref({
  title: '',
  contactId: null as string | null,
  contactName: '',
  email: '',
  phone: '',
  stageId: null as string | null,
  expectedRevenue: 0,
  probability: 50,
  expectedClosingDate: '',
  priority: 'MEDIUM' as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
  source: 'Referral',
  description: '',
});

const contactOptions = computed(() => {
  return (contactsStore.contacts || []).map((c) => ({
    value: c.id,
    title: `${c.name} (${c.type === 'COMPANY' ? 'Perusahaan' : 'Personal'})`,
  }));
});

const stageOptions = computed(() => {
  return crmStore.stages.map((s) => ({
    value: s.id,
    title: `${s.sequence}. ${s.name}`,
  }));
});

const priorityOptions = [
  { value: 'LOW', label: 'Rendah', color: '#868E96' },
  { value: 'MEDIUM', label: 'Sedang', color: '#4DABF7' },
  { value: 'HIGH', label: 'Tinggi', color: '#FAB005' },
  { value: 'URGENT', label: 'Mendesak', color: '#FA5252' },
];

const sources = [
  'Website',
  'Referral',
  'Exhibition',
  'Cold Call',
  'Social Media',
  'Partner',
  'Other',
];

watch(
  () => props.modelValue,
  async (open) => {
    if (open) {
      errorMessage.value = null;
      if (crmStore.stages.length === 0) {
        await crmStore.fetchStages();
      }
      if (contactsStore.contacts.length === 0) {
        await contactsStore.fetchContacts({ limit: 100 });
      }

      if (props.opportunity) {
        form.value = {
          title: props.opportunity.title,
          contactId: props.opportunity.contactId || null,
          contactName: props.opportunity.contactName || '',
          email: props.opportunity.email || '',
          phone: props.opportunity.phone || '',
          stageId: props.opportunity.stageId || null,
          expectedRevenue: parseFloat(props.opportunity.expectedRevenue) || 0,
          probability: props.opportunity.probability || 0,
          expectedClosingDate: props.opportunity.expectedClosingDate
            ? (props.opportunity.expectedClosingDate.split('T')[0] || '')
            : '',
          priority: props.opportunity.priority || 'MEDIUM',
          source: props.opportunity.source || 'Referral',
          description: (props.opportunity as any).description || '',
        };
      } else {
        const defaultStage = props.initialStageId
          ? props.initialStageId
          : crmStore.stages.find((s) => s.isDefault)?.id || crmStore.stages[0]?.id || null;

        const date14 = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        form.value = {
          title: '',
          contactId: null,
          contactName: '',
          email: '',
          phone: '',
          stageId: defaultStage,
          expectedRevenue: 0,
          probability: 50,
          expectedClosingDate: date14.toISOString().split('T')[0] || '',
          priority: 'MEDIUM',
          source: 'Referral',
          description: '',
        };
      }
    }
  },
  { immediate: true }
);

function onContactSelected(contactId: string | null) {
  if (!contactId) return;
  const found = contactsStore.contacts.find((c) => c.id === contactId);
  if (found) {
    form.value.contactName = found.name;
    if (found.email) form.value.email = found.email;
    if (found.phone) form.value.phone = found.phone;
  }
}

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
    errorMessage.value = 'Judul peluang (opportunity) wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    let result;
    if (isEditing.value && props.opportunity?.id) {
      result = await crmStore.updateOpportunity(props.opportunity.id, {
        title: form.value.title.trim(),
        contactId: form.value.contactId || undefined,
        contactName: form.value.contactName.trim() || undefined,
        email: form.value.email.trim() || undefined,
        phone: form.value.phone.trim() || undefined,
        stageId: form.value.stageId || undefined,
        expectedRevenue: form.value.expectedRevenue,
        probability: form.value.probability,
        expectedClosingDate: form.value.expectedClosingDate || undefined,
        priority: form.value.priority,
        source: form.value.source,
        description: form.value.description.trim() || undefined,
      });
    } else {
      result = await crmStore.createOpportunity({
        title: form.value.title.trim(),
        contactId: form.value.contactId || undefined,
        contactName: form.value.contactName.trim() || undefined,
        email: form.value.email.trim() || undefined,
        phone: form.value.phone.trim() || undefined,
        stageId: form.value.stageId || undefined,
        expectedRevenue: form.value.expectedRevenue,
        probability: form.value.probability,
        expectedClosingDate: form.value.expectedClosingDate || undefined,
        priority: form.value.priority,
        source: form.value.source,
        description: form.value.description.trim() || undefined,
      });
    }
    emit('saved', result);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan peluang.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="700"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2">
          <v-icon color="primary" size="24">
            {{ isEditing ? 'mdi-pencil-outline' : 'mdi-handshake-outline' }}
          </v-icon>
          <span class="text-subtitle-1 font-weight-bold">
            {{ isEditing ? 'Edit Data Peluang (Opportunity)' : 'Buat Peluang Penjualan Baru' }}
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
                label="Judul Peluang (Opportunity) *"
                placeholder="Contoh: Implementasi Software ERP 30 User PT ABC"
                variant="outlined"
                density="comfortable"
                required
                autofocus
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-autocomplete
                v-model="form.contactId"
                :items="contactOptions"
                item-value="value"
                item-title="title"
                label="Tautkan Master Kontak"
                placeholder="Cari kontak mitra..."
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-account-search-outline"
                clearable
                @update:model-value="onContactSelected"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.contactName"
                label="Nama Kontak / PIC"
                placeholder="Nama pihak yang dihubungi"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-account-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-select
                v-model="form.stageId"
                :items="stageOptions"
                item-value="value"
                item-title="title"
                label="Tahapan Pipeline *"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-view-column-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-select
                v-model="form.source"
                :items="sources"
                label="Sumber Peluang (Source)"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-bullhorn-outline"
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
              <v-text-field
                v-model="form.expectedClosingDate"
                label="Target Tanggal Penutupan"
                type="date"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-calendar-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.email"
                label="Email"
                placeholder="email@klien.co.id"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-email-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="form.phone"
                label="Nomor Telepon"
                placeholder="+62 812-xxxx-xxxx"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-phone-outline"
                @keydown="onPhoneKeydown"
                @update:model-value="form.phone = (form.phone || '').replace(/[^0-9+\s\-()]/g, '')"
              />
            </v-col>

            <v-col cols="12">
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
            </v-col>

            <v-col cols="12">
              <div class="text-caption text-medium-emphasis mb-1">Tingkat Prioritas</div>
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
                label="Rincian Kebutuhan & Catatan Strategi"
                placeholder="Kebutuhan solusi, anggaran klien, kompetitor yang dihadapi, dsb..."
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
          {{ isEditing ? 'Simpan Perubahan' : 'Buat Peluang' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
