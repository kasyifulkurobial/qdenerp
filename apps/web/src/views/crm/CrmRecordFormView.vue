<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmRecordType, CrmPriority } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

/** Full-page create/edit of a lead (/crm/leads/…) or an opportunity (/crm/opportunities/…). */
const route = useRoute();
const crmStore = useCrmStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const open = useTabNavigation('crm');

const isOpportunity = computed(() => route.path.includes('/opportunities'));
const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const recordId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));
const noun = computed(() => (isOpportunity.value ? 'peluang' : 'prospek'));

const title = ref('');
const contactId = ref<string | null>(null);
const contactName = ref('');
const email = ref('');
const phone = ref('');
const stageId = ref<string | null>(null);
const expectedRevenue = ref<number | string>(0);
const probability = ref<number | string>(isOpportunity.value ? 50 : 20);
const expectedClosingDate = ref<string>('');
const priority = ref<CrmPriority>('MEDIUM');
const source = ref('Website');
const description = ref('');
const loadedTitle = ref('');

const loading = ref(true);
const isSubmitting = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

const sources = ['Website', 'Referral', 'Exhibition', 'Cold Call', 'Social Media', 'Partner', 'Other'];

const priorityOptions = [
  { value: 'LOW', title: 'Rendah' },
  { value: 'MEDIUM', title: 'Sedang' },
  { value: 'HIGH', title: 'Tinggi' },
  { value: 'URGENT', title: 'Mendesak' },
];

onMounted(async () => {
  try {
    if (contactsStore.contacts.length === 0) await contactsStore.fetchContacts({ limit: 100 });
    if (crmStore.stages.length === 0) await crmStore.fetchStages();

    if (isOpportunity.value && !stageId.value && crmStore.stages.length > 0) {
      // A new opportunity opened from a pipeline column starts in that column
      const preset = typeof route.query.stageId === 'string' ? route.query.stageId : '';
      stageId.value = crmStore.stages.some((s) => s.id === preset) ? preset : crmStore.stages[0]?.id || '';
    }

    if (isEditMode.value) {
      const record = isOpportunity.value
        ? await crmStore.fetchOpportunityById(recordId.value)
        : await crmStore.fetchLeadById(recordId.value);
      if (record) {
        title.value = record.title;
        loadedTitle.value = record.title;
        contactId.value = record.contactId || null;
        contactName.value = record.contactName || '';
        email.value = record.email || '';
        phone.value = record.phone || '';
        stageId.value = record.stageId || null;
        expectedRevenue.value = parseFloat(record.expectedRevenue) || 0;
        probability.value = record.probability;
        expectedClosingDate.value = record.expectedClosingDate ? record.expectedClosingDate.substring(0, 10) : '';
        priority.value = record.priority;
        source.value = record.source || 'Website';
        description.value = record.description || '';

        const tab = workspaceStore.tabs.find((t) => t.path === route.fullPath);
        if (tab) workspaceStore.updateTabTitle(tab.id, `Ubah: ${record.title}`);
      }
    }
  } catch (err) {
    submitError.value = err instanceof Error ? err.message : `Gagal memuat ${noun.value} untuk diubah.`;
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([title, contactId, contactName, email, phone, stageId, expectedRevenue, probability, expectedClosingDate, priority, source, description], () => {
  isDirty.value = true;
});

const contactOptions = computed(() =>
  (contactsStore.contacts || []).map((c) => ({ value: c.id, title: `${c.name} (${c.type === 'COMPANY' ? 'Perusahaan' : 'Perorangan'})` })),
);

const stageOptions = computed(() => crmStore.stages.map((s) => ({ value: s.id, title: s.name })));

function onContactSelected(val: string | null) {
  if (!val) return;
  const matched = contactsStore.contacts.find((c) => c.id === val);
  if (matched) {
    contactName.value = matched.name;
    if (matched.email && !email.value) email.value = matched.email;
    if (matched.phone && !phone.value) phone.value = matched.phone;
  }
}

function navigateBack() {
  if (isEditMode.value) openDetail(recordId.value, loadedTitle.value || title.value);
  else if (isOpportunity.value) open('/crm/opportunities', 'Daftar Peluang', 'mdi-handshake-outline', 'opportunities');
  else open('/crm/leads', 'Prospek', 'mdi-account-filter-outline', 'leads');
}

function openDetail(id: string, recordTitle: string) {
  if (isOpportunity.value) open(`/crm/opportunities/${id}`, `Peluang: ${recordTitle}`, 'mdi-handshake-outline', 'opportunity-detail', id);
  else open(`/crm/leads/${id}`, `Prospek: ${recordTitle}`, 'mdi-account-filter-outline', 'lead-detail', id);
}

function handleDiscard() {
  if (isDirty.value) isDiscardConfirmOpen.value = true;
  else navigateBack();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  const revenue = Number(expectedRevenue.value) || 0;
  const prob = Number(probability.value);
  if (!title.value.trim()) formErrors.value.title = isOpportunity.value ? 'Nama peluang wajib diisi' : 'Judul prospek wajib diisi';
  if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) formErrors.value.email = 'Format email tidak valid';
  if (revenue < 0) formErrors.value.expectedRevenue = 'Estimasi nilai tidak boleh negatif';
  if (!Number.isFinite(prob) || prob < 0 || prob > 100) formErrors.value.probability = 'Probabilitas harus 0–100%';
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;
  try {
    const recordType: CrmRecordType = isOpportunity.value ? 'OPPORTUNITY' : 'LEAD';
    const payload: any = {
      title: title.value.trim(),
      contactId: contactId.value || undefined,
      contactName: contactName.value.trim() || undefined,
      email: email.value.trim() || undefined,
      phone: phone.value.trim() || undefined,
      description: description.value.trim() || undefined,
      expectedRevenue: revenue,
      probability: prob,
      priority: priority.value,
      source: source.value || undefined,
      stageId: isOpportunity.value ? stageId.value || undefined : undefined,
      expectedClosingDate: expectedClosingDate.value || undefined,
    };

    const saved = isEditMode.value
      ? isOpportunity.value
        ? await crmStore.updateOpportunity(recordId.value, payload)
        : await crmStore.updateLead(recordId.value, payload)
      : isOpportunity.value
        ? await crmStore.createOpportunity({ type: recordType, ...payload })
        : await crmStore.createLead({ type: recordType, ...payload });
    isDirty.value = false;
    openDetail(saved.id, saved.title);
  } catch (err) {
    submitError.value = err instanceof Error ? err.message : `Gagal menyimpan ${noun.value}.`;
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page record-form">
    <PageHeader
      :title="isEditMode ? `Ubah ${noun}${loadedTitle ? `: ${loadedTitle}` : ''}` : isOpportunity ? 'Peluang baru' : 'Prospek baru'"
      :subtitle="isOpportunity ? 'Kesepakatan penjualan dengan tahapan, nilai, dan target penutupan.' : 'Calon pelanggan yang akan dikualifikasi sebelum menjadi peluang.'"
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="isSubmitting" @click="handleDiscard">Batal</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="isSubmitting" :disabled="loading" @click="handleSave">
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="submitError = null">
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="loading" :rows="4" :columns="2" />

    <form v-else class="wp-card" @submit.prevent="handleSave">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">{{ isOpportunity ? 'Peluang' : 'Prospek' }}</h2>
        <v-text-field
          v-model="title"
          :label="isOpportunity ? 'Nama peluang *' : 'Judul prospek *'"
          placeholder="Contoh: Pengadaan 50 unit laptop PT ABC"
          :error-messages="formErrors.title"
        />
        <div class="wp-form-grid">
          <v-autocomplete
            v-model="contactId"
            :items="contactOptions"
            item-value="value"
            item-title="title"
            label="Kontak terdaftar"
            hint="Opsional, mengisi data kontak yang masih kosong."
            persistent-hint
            clearable
            @update:model-value="onContactSelected"
          />
          <v-text-field v-model="contactName" label="Nama PIC" />
          <v-text-field v-model="email" label="Email" type="email" :error-messages="formErrors.email" />
          <v-text-field v-model="phone" label="Telepon" type="tel" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Nilai dan prioritas</h2>
        <div class="wp-form-grid">
          <v-select v-if="isOpportunity" v-model="stageId" :items="stageOptions" item-value="value" item-title="title" label="Tahapan *" />
          <v-text-field
            v-model="expectedRevenue"
            type="number"
            min="0"
            label="Estimasi nilai"
            prefix="Rp"
            :error-messages="formErrors.expectedRevenue"
          />
          <v-text-field v-model="probability" type="number" min="0" max="100" label="Probabilitas" suffix="%" :error-messages="formErrors.probability" />
          <v-text-field v-if="isOpportunity" v-model="expectedClosingDate" type="date" label="Target penutupan" />
          <v-select v-model="priority" :items="priorityOptions" item-value="value" item-title="title" label="Prioritas" />
          <v-select v-model="source" :items="sources" label="Sumber" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Catatan</h2>
        <v-textarea v-model="description" label="Kebutuhan dan catatan" rows="4" auto-grow />
      </section>
    </form>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang perubahan?"
      :message="`Perubahan pada ${noun} ini belum disimpan.`"
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.record-form {
  padding: 20px var(--erp-page-pad);
}

.record-form > * {
  max-width: 960px;
}
</style>
