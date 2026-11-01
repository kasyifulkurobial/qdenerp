<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { CrmRecordListItemDto, CrmRecordDetailDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useContactsStore } from '@/stores/contacts';

const props = defineProps<{
  modelValue: boolean;
  lead: CrmRecordListItemDto | CrmRecordDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'converted', record: any): void;
}>();

const crmStore = useCrmStore();
const contactsStore = useContactsStore();

const isSubmitting = ref(false);
const errorMessage = ref<string | null>(null);

const contactMode = ref<'new' | 'existing' | 'none'>('new');
const selectedContactId = ref<string | null>(null);
const newContactName = ref('');
const targetStageId = ref<string | null>(null);
const expectedRevenue = ref<number>(0);
const probability = ref<number>(50);
const expectedClosingDate = ref<string>('');

const contactOptions = computed(() => {
  return (contactsStore.contacts || []).map((c) => ({
    value: c.id,
    title: `${c.name} (${c.type === 'COMPANY' ? 'Company' : 'Individual'})`,
  }));
});

const stageOptions = computed(() => {
  return crmStore.stages.map((s) => ({
    value: s.id,
    title: `${s.sequence}. ${s.name} ${s.isDefault ? '(Default)' : ''}`,
  }));
});

watch(
  () => props.modelValue,
  async (open) => {
    if (open && props.lead) {
      errorMessage.value = null;
      if (crmStore.stages.length === 0) {
        await crmStore.fetchStages();
      }
      if (contactsStore.contacts.length === 0) {
        await contactsStore.fetchContacts({ limit: 100 });
      }

      const defaultStage = crmStore.stages.find((s) => s.isDefault) || crmStore.stages[0];
      targetStageId.value = defaultStage?.id || null;

      expectedRevenue.value = parseFloat(props.lead.expectedRevenue) || 0;
      probability.value = props.lead.probability > 0 ? props.lead.probability : 50;

      // Default closing date 14 days ahead
      const targetDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      expectedClosingDate.value = targetDate.toISOString().split('T')[0] || '';

      newContactName.value = props.lead.contactName || props.lead.title;
      selectedContactId.value = props.lead.contactId || null;

      if (props.lead.contactId) {
        contactMode.value = 'existing';
      } else {
        contactMode.value = 'new';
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

async function handleConvert() {
  if (!props.lead?.id) return;

  if (contactMode.value === 'existing' && !selectedContactId.value) {
    errorMessage.value = 'Choose the contact to link.';
    return;
  }

  if (contactMode.value === 'new' && !newContactName.value.trim()) {
    errorMessage.value = 'Enter a name for the new contact.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const payload = {
      createNewContact: contactMode.value === 'new',
      newContactName: contactMode.value === 'new' ? newContactName.value.trim() : undefined,
      contactId: contactMode.value === 'existing' ? selectedContactId.value! : undefined,
      stageId: targetStageId.value || undefined,
      expectedRevenue: expectedRevenue.value,
      probability: probability.value,
      expectedClosingDate: expectedClosingDate.value || undefined,
    };

    const res = await crmStore.convertLead(props.lead.id, payload);
    emit('converted', res);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Could not convert the lead.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="600"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2">
          <v-icon color="success" size="24">mdi-transit-connection-variant</v-icon>
          <span class="text-subtitle-1 font-weight-bold">Convert to opportunity</span>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="Close" title="Close" @click="closeModal" />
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

        <div class="mb-4 pa-3 rounded bg-surface-variant d-flex align-center ga-3">
          <v-avatar color="primary" variant="tonal" size="40">
            <v-icon size="20">mdi-account-filter-outline</v-icon>
          </v-avatar>
          <div>
            <div class="text-caption text-medium-emphasis">Lead</div>
            <div class="font-weight-bold text-body-2">{{ lead?.title }}</div>
          </div>
        </div>

        <v-form @submit.prevent="handleConvert">
          <!-- Contact Options -->
          <div class="mb-4">
            <div class="text-subtitle-2 font-weight-bold mb-2">Contact</div>
            <v-radio-group v-model="contactMode" density="compact" hide-details>
              <v-radio
                value="new"
                label="Create a new contact"
                color="primary"
              />
              <v-radio
                value="existing"
                label="Link to an existing contact"
                color="primary"
              />
              <v-radio
                value="none"
                label="Do not create or link a contact"
                color="primary"
              />
            </v-radio-group>
          </div>

          <div v-if="contactMode === 'new'" class="mb-4 pl-4 border-s-md border-primary">
            <v-text-field
              v-model="newContactName"
              label="New contact or company name *"
              placeholder="e.g. PT Sukses Mandiri"
              variant="outlined"
              density="comfortable"
              prepend-inner-icon="mdi-account-plus-outline"
              hint="The contact is added to Contacts as a customer."
              persistent-hint
            />
          </div>

          <div v-if="contactMode === 'existing'" class="mb-4 pl-4 border-s-md border-primary">
            <v-autocomplete
              v-model="selectedContactId"
              :items="contactOptions"
              item-value="value"
              item-title="title"
              label="Existing contact *"
              placeholder="Search contacts"
              variant="outlined"
              density="comfortable"
              prepend-inner-icon="mdi-account-search-outline"
            />
          </div>

          <v-divider class="my-4" />

          <!-- Opportunity Parameters -->
          <div class="text-subtitle-2 font-weight-bold mb-3">Opportunity</div>

          <v-row dense>
            <v-col cols="12">
              <v-select
                v-model="targetStageId"
                :items="stageOptions"
                item-value="value"
                item-title="title"
                label="Initial stage *"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-view-column-outline"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="expectedRevenue"
                label="Expected revenue (IDR)"
                prefix="Rp"
                type="number"
                min="0"
                step="100000"
                variant="outlined"
                density="comfortable"
                @keydown="onPositiveNumberKeydown"
                @update:model-value="expectedRevenue = Math.max(0, Number(expectedRevenue) || 0)"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="expectedClosingDate"
                label="Expected closing date"
                type="date"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-calendar-outline"
              />
            </v-col>

            <v-col cols="12">
              <div class="d-flex justify-space-between text-caption text-medium-emphasis mb-1">
                <span>Probability</span>
                <span class="font-weight-bold text-primary">{{ probability }}%</span>
              </div>
              <v-slider
                v-model="probability"
                min="0"
                max="100"
                step="5"
                thumb-label
                color="primary"
                density="compact"
                hide-details
              />
            </v-col>
          </v-row>
        </v-form>
      </v-card-text>

      <v-card-actions class="px-6 py-4 border-t d-flex justify-end ga-2">
        <v-btn variant="text" :disabled="isSubmitting" @click="closeModal">
          Cancel
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="isSubmitting"
          prepend-icon="mdi-check-decagram"
          @click="handleConvert"
        >
          Convert
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
