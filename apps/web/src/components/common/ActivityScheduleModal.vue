<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { collaborationApi } from '@/features/collaboration/api';
import { commercialApi } from '@/features/commercial/api';
import { useAuthStore } from '@/stores/auth';
import type { ActivityTypeDto } from '@nusa-erp/core-manifest';

const props = defineProps<{
  modelValue: boolean;
  documentType: string;
  documentId: string;
  documentNumber?: string | null;
  initialTypeId?: string | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'scheduled'): void;
}>();

const authStore = useAuthStore();
const loading = ref(false);
const saving = ref(false);
const activityTypes = ref<ActivityTypeDto[]>([]);
const users = ref<Array<{ id: string; fullName: string }>>([]);

const selectedTypeId = ref<string>('');
const summary = ref('');
const dueDate = ref('');
const assignedToId = ref('');
const note = ref('');
const errorMessage = ref('');

const selectedType = computed(() => activityTypes.value.find((t) => t.id === selectedTypeId.value));

function computeInitialDueDate(delayDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + delayDays);
  return d.toISOString().slice(0, 10);
}

async function loadData() {
  loading.value = true;
  try {
    const [typesRes, usersRes] = await Promise.all([
      collaborationApi.listActivityTypes(),
      commercialApi.getCompanyUsers().catch(() => []),
    ]);
    activityTypes.value = typesRes;
    users.value = usersRes;

    const initial =
      (props.initialTypeId && typesRes.find((t) => t.id === props.initialTypeId)) ||
      typesRes[0];

    if (initial) {
      applyType(initial);
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Failed to load activity types';
  } finally {
    loading.value = false;
  }
}

function applyType(t: ActivityTypeDto) {
  selectedTypeId.value = t.id;
  summary.value = t.defaultSummary || `${t.name} follow-up`;
  dueDate.value = computeInitialDueDate(t.defaultDelayDays || 0);
  assignedToId.value = authStore.user?.id || '';
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      errorMessage.value = '';
      if (activityTypes.value.length === 0) {
        loadData();
      } else {
        const initial =
          (props.initialTypeId && activityTypes.value.find((t) => t.id === props.initialTypeId)) ||
          activityTypes.value[0];
        if (initial) applyType(initial);
      }
    }
  },
);

watch(selectedTypeId, (newId) => {
  const match = activityTypes.value.find((t) => t.id === newId);
  if (match && !summary.value) {
    summary.value = match.defaultSummary || '';
  }
});

function close() {
  emit('update:modelValue', false);
}

async function handleSchedule() {
  if (!selectedTypeId.value || !summary.value.trim() || !dueDate.value) {
    errorMessage.value = 'Please provide an activity type, summary, and due date';
    return;
  }

  saving.value = true;
  errorMessage.value = '';
  try {
    await collaborationApi.createActivity({
      documentType: props.documentType,
      documentId: props.documentId,
      documentNumber: props.documentNumber,
      activityTypeId: selectedTypeId.value,
      summary: summary.value.trim(),
      note: note.value.trim() || undefined,
      dueDate: dueDate.value,
      assignedToId: assignedToId.value || undefined,
    });
    emit('scheduled');
    close();
  } catch (err: any) {
    errorMessage.value = err.message || 'Failed to schedule activity';
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  if (props.modelValue) loadData();
});
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="540" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="activity-modal-card">
      <v-card-item class="modal-header">
        <template #prepend>
          <div class="header-icon-box">
            <v-icon :icon="selectedType?.icon || 'mdi-calendar-clock-outline'" size="22" color="#0F4F9C" />
          </div>
        </template>
        <v-card-title class="text-h6 font-weight-bold">Schedule Activity</v-card-title>
        <v-card-subtitle v-if="documentNumber">{{ documentNumber }}</v-card-subtitle>
      </v-card-item>

      <v-divider />

      <v-card-text class="pt-4 pb-2">
        <v-alert v-if="errorMessage" type="error" variant="tonal" density="compact" class="mb-4">
          {{ errorMessage }}
        </v-alert>

        <v-row dense>
          <!-- Activity Type -->
          <v-col cols="12">
            <label class="field-label">Activity Type *</label>
            <v-select
              v-model="selectedTypeId"
              :items="activityTypes"
              item-title="name"
              item-value="id"
              variant="outlined"
              density="compact"
              placeholder="Select activity type"
              :loading="loading"
              class="mb-2"
            >
              <template #item="{ item, props: itemProps }">
                <v-list-item v-bind="itemProps">
                  <template #prepend>
                    <v-icon :icon="item.raw.icon" size="18" class="mr-2" color="#0F4F9C" />
                  </template>
                  <template #append v-if="item.raw.defaultDelayDays">
                    <span class="text-caption text-medium-emphasis">+{{ item.raw.defaultDelayDays }}d</span>
                  </template>
                </v-list-item>
              </template>
            </v-select>
          </v-col>

          <!-- Summary -->
          <v-col cols="12">
            <label class="field-label">Summary *</label>
            <v-text-field
              v-model="summary"
              variant="outlined"
              density="compact"
              placeholder="e.g. Call regarding quotation follow-up"
              class="mb-2"
            />
          </v-col>

          <!-- Due Date & Assigned User -->
          <v-col cols="12" sm="6">
            <label class="field-label">Due Date *</label>
            <v-text-field
              v-model="dueDate"
              type="date"
              variant="outlined"
              density="compact"
              class="mb-2"
            />
          </v-col>

          <v-col cols="12" sm="6">
            <label class="field-label">Assigned To</label>
            <v-select
              v-model="assignedToId"
              :items="users"
              item-title="fullName"
              item-value="id"
              variant="outlined"
              density="compact"
              placeholder="Assign to user"
              class="mb-2"
            />
          </v-col>

          <!-- Detailed Instructions / Notes -->
          <v-col cols="12">
            <label class="field-label">Notes & Instructions</label>
            <v-textarea
              v-model="note"
              variant="outlined"
              density="compact"
              rows="3"
              placeholder="Specific points to discuss or instructions for assignee..."
              auto-grow
            />
          </v-col>
        </v-row>
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-4 py-3">
        <v-spacer />
        <v-btn variant="outlined" class="action-btn-cancel" :disabled="saving" @click="close">
          Cancel
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="action-btn-schedule"
          :loading="saving"
          @click="handleSchedule"
        >
          <v-icon icon="mdi-calendar-check" size="18" class="mr-1" />
          Schedule
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.activity-modal-card {
  border-radius: var(--erp-radius-lg, 12px);
  border: 1px solid var(--erp-border, #E0E0E0);
  background-color: var(--erp-surface, #FFFFFF);
}

.modal-header {
  padding: 16px 20px;
}

.header-icon-box {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background-color: #EBF3EE;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 12px;
}

.field-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary, #4A5568);
  margin-bottom: 4px;
}

.action-btn-cancel {
  border-color: #BFC9DA !important;
  color: var(--erp-text-primary, #1A202C) !important;
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}

.action-btn-schedule {
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}
</style>
