<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import type { CrmRecordListItemDto, CrmRecordDetailDto, CrmLostReasonDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { commercialApi } from '@/features/commercial/api';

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

const lostReasonsList = ref<CrmLostReasonDto[]>([]);
const selectedReasonId = ref<string | null>(null);
const lostReasonDetail = ref('');

onMounted(async () => {
  await loadLostReasons();
});

async function loadLostReasons() {
  try {
    lostReasonsList.value = await commercialApi.listLostReasons();
  } catch {
    // Non-fatal
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      selectedReasonId.value = null;
      lostReasonDetail.value = '';
      errorMessage.value = null;
      if (lostReasonsList.value.length === 0) {
        loadLostReasons();
      }
    }
  },
);

function closeModal() {
  emit('update:modelValue', false);
}

function selectReasonChip(id: string) {
  selectedReasonId.value = id;
}

async function handleConfirm() {
  if (!props.opportunity?.id) return;
  if (!selectedReasonId.value && !lostReasonDetail.value.trim()) {
    errorMessage.value = 'Please select a lost reason or provide details.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const selectedObj = lostReasonsList.value.find((r) => r.id === selectedReasonId.value);
    const kind = (props.opportunity as { recordType?: string }).recordType === 'LEAD' ? 'leads' : 'opportunities';
    const res = await crmStore.markOpportunityLost(props.opportunity.id, {
      lostReasonId: selectedReasonId.value || undefined,
      lostReason: selectedObj?.name || lostReasonDetail.value.trim(),
      lostReasonDetail: lostReasonDetail.value.trim() || undefined,
    }, kind);
    emit('confirmed', res);
    closeModal();
  } catch (err: any) {
    errorMessage.value = err.message || 'Could not mark the opportunity as lost.';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="520"
    persistent
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-lg shadow-sm">
      <v-card-title class="px-6 py-4 d-flex align-center justify-space-between border-b bg-surface">
        <div class="d-flex align-center ga-2 text-error">
          <v-icon size="24" color="error">mdi-close-circle-outline</v-icon>
          <span class="text-subtitle-1 font-weight-bold">Mark as lost</span>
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
          @click:close="errorMessage = null"
        >
          {{ errorMessage }}
        </v-alert>

        <p class="text-body-2 text-medium-emphasis mb-4">
          Why was <strong>"{{ opportunity?.title }}"</strong> lost? Tagging the primary reason helps the sales team review conversion bottlenecks.
        </p>

        <!-- Master Lost Reason Dropdown -->
        <v-select
          v-model="selectedReasonId"
          :items="lostReasonsList"
          item-title="name"
          item-value="id"
          label="Lost reason *"
          placeholder="Select reason..."
          variant="outlined"
          density="comfortable"
          prepend-inner-icon="mdi-help-circle-outline"
          class="mb-3"
          clearable
        />

        <!-- Quick Reason Chips -->
        <div v-if="lostReasonsList.length > 0" class="mb-4">
          <div class="text-caption text-medium-emphasis mb-1">Quick select</div>
          <div class="d-flex flex-wrap ga-1">
            <v-chip
              v-for="r in lostReasonsList"
              :key="r.id"
              size="x-small"
              :variant="selectedReasonId === r.id ? 'flat' : 'outlined'"
              :color="selectedReasonId === r.id ? 'error' : undefined"
              @click="selectReasonChip(r.id)"
            >
              {{ r.name }}
            </v-chip>
          </div>
        </div>

        <!-- Additional Detail Textarea -->
        <v-textarea
          v-model="lostReasonDetail"
          label="Additional notes / competitor details (optional)"
          placeholder="e.g. Competitor offered lower onboarding costs or customer deferred to Q3 budget"
          variant="outlined"
          density="comfortable"
          rows="3"
        />
      </v-card-text>

      <v-card-actions class="px-6 py-4 border-t d-flex justify-end ga-2">
        <v-btn variant="text" :disabled="isSubmitting" @click="closeModal">
          Cancel
        </v-btn>
        <v-btn
          color="error"
          variant="flat"
          :loading="isSubmitting"
          prepend-icon="mdi-thumb-down-outline"
          @click="handleConfirm"
        >
          Confirm lost
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
