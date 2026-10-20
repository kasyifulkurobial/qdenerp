<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CrmRecordType, CrmPriority } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const crmStore = useCrmStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();

const isOpportunity = computed(() => route.path.includes('/opportunities'));
const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const recordId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));

// Form States
const title = ref('');
const contactId = ref<string | null>(null);
const contactName = ref('');
const email = ref('');
const phone = ref('');
const stageId = ref<string | null>(null);
const expectedRevenue = ref<number>(0);
const probability = ref<number>(isOpportunity.value ? 50 : 20);
const expectedClosingDate = ref<string>('');
const priority = ref<CrmPriority>('MEDIUM');
const source = ref('Website');
const description = ref('');

// UI States
const isSubmitting = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);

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

onMounted(async () => {
  if (contactsStore.contacts.length === 0) {
    await contactsStore.fetchContacts({ limit: 100 });
  }
  if (crmStore.stages.length === 0) {
    await crmStore.fetchStages();
  }

  if (isOpportunity.value && !stageId.value && crmStore.stages.length > 0) {
    stageId.value = crmStore.stages[0]?.id || '';
  }

  if (isEditMode.value) {
    try {
      const record = isOpportunity.value
        ? await crmStore.fetchOpportunityById(recordId.value)
        : await crmStore.fetchLeadById(recordId.value);
      if (record) {
        title.value = record.title;
        contactId.value = record.contactId || null;
        contactName.value = record.contactName || '';
        email.value = record.email || '';
        phone.value = record.phone || '';
        stageId.value = record.stageId || null;
        expectedRevenue.value = parseFloat(record.expectedRevenue) || 0;
        probability.value = record.probability;
        expectedClosingDate.value = record.expectedClosingDate
          ? record.expectedClosingDate.substring(0, 10)
          : '';
        priority.value = record.priority;
        source.value = record.source || 'Website';
        description.value = record.description || '';

        workspaceStore.openTab({
          moduleId: 'crm',
          viewId: isOpportunity.value ? 'opportunity-edit' : 'lead-edit',
          recordId: record.id,
          title: `Edit ${record.title}`,
          icon: 'mdi-pencil',
          path: route.path,
          closable: true,
        });
      }
    } catch (err: any) {
      submitError.value = err.message || 'Gagal memuat dokumen CRM untuk diedit.';
    }
  }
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

function onContactSelected(val: string | null) {
  onFormChanged();
  if (val) {
    const matched = contactsStore.contacts.find((c) => c.id === val);
    if (matched) {
      contactName.value = matched.name;
      if (matched.email && !email.value) email.value = matched.email;
      if (matched.phone && !phone.value) phone.value = matched.phone;
    }
  }
}

function onFormChanged() {
  isDirty.value = true;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

function navigateBack() {
  if (isEditMode.value) {
    router.push(isOpportunity.value ? `/crm/opportunities/${recordId.value}` : `/crm/leads/${recordId.value}`);
  } else {
    router.push(isOpportunity.value ? '/crm/opportunities' : '/crm/leads');
  }
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!title.value.trim()) {
    formErrors.value.title = isOpportunity.value ? 'Nama Peluang wajib diisi' : 'Judul Prospek wajib diisi';
  }
  if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formErrors.value.email = 'Format email tidak valid';
  }
  if (expectedRevenue.value < 0) {
    formErrors.value.expectedRevenue = 'Estimasi pendapatan tidak boleh bernilai negatif';
  }
  if (probability.value < 0 || probability.value > 100) {
    formErrors.value.probability = 'Probabilitas harus bernilai 0 - 100%';
  }
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;

  try {
    const recordType: CrmRecordType = isOpportunity.value ? 'OPPORTUNITY' : 'LEAD';

    if (isEditMode.value) {
      const payload: any = {
        title: title.value.trim(),
        contactId: contactId.value || undefined,
        contactName: contactName.value.trim() || undefined,
        email: email.value.trim() || undefined,
        phone: phone.value.trim() || undefined,
        description: description.value.trim() || undefined,
        expectedRevenue: expectedRevenue.value,
        probability: probability.value,
        priority: priority.value,
        source: source.value || undefined,
        stageId: isOpportunity.value ? stageId.value || undefined : undefined,
        expectedClosingDate: expectedClosingDate.value || undefined,
      };

      const updated = isOpportunity.value
        ? await crmStore.updateOpportunity(recordId.value, payload)
        : await crmStore.updateLead(recordId.value, payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: isOpportunity.value ? 'opportunity-detail' : 'lead-detail',
        recordId: updated.id,
        title: updated.title,
        icon: isOpportunity.value ? 'mdi-target' : 'mdi-account-search-outline',
        path: isOpportunity.value ? `/crm/opportunities/${updated.id}` : `/crm/leads/${updated.id}`,
        closable: true,
      });
      router.push(isOpportunity.value ? `/crm/opportunities/${updated.id}` : `/crm/leads/${updated.id}`);
    } else {
      const payload: any = {
        type: recordType,
        title: title.value.trim(),
        contactId: contactId.value || undefined,
        contactName: contactName.value.trim() || undefined,
        email: email.value.trim() || undefined,
        phone: phone.value.trim() || undefined,
        description: description.value.trim() || undefined,
        expectedRevenue: expectedRevenue.value,
        probability: probability.value,
        priority: priority.value,
        source: source.value || undefined,
        stageId: isOpportunity.value ? stageId.value || undefined : undefined,
        expectedClosingDate: expectedClosingDate.value || undefined,
      };

      const created = isOpportunity.value
        ? await crmStore.createOpportunity(payload)
        : await crmStore.createLead(payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'crm',
        viewId: isOpportunity.value ? 'opportunity-detail' : 'lead-detail',
        recordId: created.id,
        title: created.title,
        icon: isOpportunity.value ? 'mdi-target' : 'mdi-account-search-outline',
        path: isOpportunity.value ? `/crm/opportunities/${created.id}` : `/crm/leads/${created.id}`,
        closable: true,
      });
      router.push(isOpportunity.value ? `/crm/opportunities/${created.id}` : `/crm/leads/${created.id}`);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Gagal menyimpan data CRM';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="crm-record-form pa-6">
    <!-- Header -->
    <div class="form-header d-flex align-center justify-space-between mb-6 pb-4 border-b">
      <div>
        <div class="d-flex align-center gap-2">
          <v-btn
            icon="mdi-arrow-left"
            variant="text"
            size="small"
            color="primary"
            @click="handleDiscard"
          />
          <h1 class="text-h5 font-weight-bold deep-sage--text">
            {{
              isEditMode
                ? `Edit ${isOpportunity ? 'Peluang' : 'Prospek'}: ${title || '...'}`
                : isOpportunity
                ? 'Buat Peluang Penjualan (Opportunity) Baru'
                : 'Buat Prospek Baru (Lead)'
            }}
          </h1>
        </div>
        <p class="text-caption text-medium-emphasis ml-8">
          Formulir lengkap manajemen prospek dan pipeline penjualan
        </p>
      </div>

      <!-- Actions -->
      <div class="d-flex align-center gap-2">
        <v-btn
          variant="outlined"
          color="secondary"
          class="text-none font-weight-medium"
          :disabled="isSubmitting"
          @click="handleDiscard"
        >
          Batalkan / Buang
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-content-save-outline"
          class="text-none font-weight-medium shadow-sm"
          :loading="isSubmitting"
          @click="handleSave"
        >
          Simpan Data
        </v-btn>
      </div>
    </div>

    <!-- Error Alert -->
    <v-alert
      v-if="submitError"
      type="error"
      variant="tonal"
      closable
      class="mb-6 rounded-lg"
      @click:close="submitError = null"
    >
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="crmStore.isLoading && isEditMode && !title" message="Memuat data..." />

    <!-- Paper Card -->
    <v-card elevation="0" border rounded="lg" class="pa-6 crm-paper">
      <v-row>
        <!-- Left: Basic Details -->
        <v-col cols="12" md="6">
          <v-text-field
            v-model="title"
            :label="isOpportunity ? 'Nama Peluang / Transaksi *' : 'Judul Prospek *'"
            placeholder="Contoh: Pengadaan 50 Unit Laptop PT ABC"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.title"
            @update:model-value="onFormChanged"
          />

          <v-select
            v-model="contactId"
            :items="contactOptions"
            item-value="value"
            item-title="title"
            label="Tautkan Kontak Master (Opsional)"
            placeholder="Pilih kontak rekanan..."
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onContactSelected"
          />

          <v-text-field
            v-model="contactName"
            label="Nama PIC / Kontak Langsung"
            placeholder="Nama perorangan atau narahubung"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="email"
                label="Email"
                placeholder="pic@perusahaan.co.id"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-email-outline"
                :error-messages="formErrors.email"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="phone"
                label="Telepon / WhatsApp"
                placeholder="+62 812-3456-7890"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-phone-outline"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-textarea
            v-model="description"
            label="Deskripsi Kebutuhan & Catatan"
            placeholder="Latar belakang prospek, anggaran yang tersedia, atau tenggat keputusan..."
            rows="4"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />
        </v-col>

        <!-- Right: Pipeline & Financials -->
        <v-col cols="12" md="6">
          <v-select
            v-if="isOpportunity"
            v-model="stageId"
            :items="stageOptions"
            item-value="value"
            item-title="title"
            label="Tahapan Pipeline Saat Ini *"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />

          <v-row>
            <v-col cols="12" sm="7">
              <v-text-field
                v-model="expectedRevenue"
                type="number"
                min="0"
                label="Estimasi Potensi Nilai (IDR)"
                prefix="Rp"
                variant="outlined"
                density="comfortable"
                :error-messages="formErrors.expectedRevenue"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="5">
              <v-text-field
                v-model="probability"
                type="number"
                min="0"
                max="100"
                label="Peluang Sukses (%)"
                suffix="%"
                variant="outlined"
                density="comfortable"
                :error-messages="formErrors.probability"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-text-field
            v-if="isOpportunity"
            v-model="expectedClosingDate"
            type="date"
            label="Target Tanggal Penutupan (Closing)"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />

          <v-select
            v-model="priority"
            :items="priorityOptions"
            item-value="value"
            item-title="label"
            label="Tingkat Prioritas"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />

          <v-select
            v-model="source"
            :items="sources"
            label="Sumber Asal Prospek (Lead Source)"
            variant="outlined"
            density="comfortable"
            @update:model-value="onFormChanged"
          />
        </v-col>
      </v-row>
    </v-card>

    <!-- Discard Unsaved Changes Confirmation Modal -->
    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang Perubahan?"
      message="Ada perubahan yang belum disimpan. Jika Anda membatalkan sekarang, data yang Anda masukkan akan hilang."
      confirm-text="Ya, Buang Perubahan"
      cancel-text="Lanjut Mengedit"
      color="error"
      icon="mdi-alert-circle-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.crm-record-form {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.crm-paper {
  background-color: #ffffff;
}

.deep-sage--text {
  color: #344c40;
}

.gap-2 {
  gap: 8px;
}
</style>
