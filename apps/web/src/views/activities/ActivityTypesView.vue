<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ActivityTypeDto } from '@nusa-erp/core-manifest';
import { collaborationApi } from '@/features/collaboration/api';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const types = ref<ActivityTypeDto[]>([]);
const loading = ref(false);
const search = ref('');

const dialogOpen = ref(false);
const isEdit = ref(false);
const editId = ref('');
const typeName = ref('');
const typeIcon = ref('mdi-checkbox-marked-circle-outline');
const typeSequence = ref(10);
const defaultDelayDays = ref(0);
const defaultSummary = ref('');
const nextActivityTypeId = ref<string | null>(null);
const typeActive = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

const deleteDialogOpen = ref(false);
const typeToDelete = ref<ActivityTypeDto | null>(null);

const COMMON_ICONS = [
  'mdi-email-outline',
  'mdi-phone-outline',
  'mdi-calendar-clock-outline',
  'mdi-checkbox-marked-circle-outline',
  'mdi-file-upload-outline',
  'mdi-account-check-outline',
  'mdi-file-document-edit-outline',
  'mdi-handshake-outline',
  'mdi-car-outline',
  'mdi-bell-outline',
];

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Activity Type', sortable: true },
  { key: 'defaultSummary', label: 'Default Summary' },
  { key: 'defaultDelayDays', label: 'Default Delay (Days)', width: '160px' },
  { key: 'nextActivity', label: 'Chained Next Type', width: '180px' },
  { key: 'sequence', label: 'Sequence', width: '100px' },
  { key: 'status', label: 'Status', width: '110px' },
];

const chainedOptions = computed(() => [
  { id: null, name: 'None (No automatic chaining)' },
  ...types.value
    .filter((t) => !isEdit.value || t.id !== editId.value)
    .map((t) => ({ id: t.id, name: t.name })),
]);

const filteredTypes = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return types.value;
  return types.value.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      (t.defaultSummary && t.defaultSummary.toLowerCase().includes(q)),
  );
});

async function loadData() {
  loading.value = true;
  try {
    types.value = await collaborationApi.listActivityTypes(true);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  isEdit.value = false;
  editId.value = '';
  typeName.value = '';
  typeIcon.value = 'mdi-checkbox-marked-circle-outline';
  typeSequence.value = (types.value.length + 1) * 10;
  defaultDelayDays.value = 0;
  defaultSummary.value = '';
  nextActivityTypeId.value = null;
  typeActive.value = true;
  error.value = null;
  dialogOpen.value = true;
}

function openEdit(t: ActivityTypeDto) {
  isEdit.value = true;
  editId.value = t.id;
  typeName.value = t.name;
  typeIcon.value = t.icon || 'mdi-checkbox-marked-circle-outline';
  typeSequence.value = t.sequence;
  defaultDelayDays.value = t.defaultDelayDays;
  defaultSummary.value = t.defaultSummary || '';
  nextActivityTypeId.value = t.nextActivityTypeId || null;
  typeActive.value = t.isActive;
  error.value = null;
  dialogOpen.value = true;
}

function promptDelete(t: ActivityTypeDto) {
  typeToDelete.value = t;
  deleteDialogOpen.value = true;
}

async function handleSave() {
  if (!typeName.value.trim()) {
    error.value = 'Activity type name is required';
    return;
  }

  saving.value = true;
  error.value = null;
  try {
    if (isEdit.value) {
      await collaborationApi.updateActivityType(editId.value, {
        name: typeName.value.trim(),
        icon: typeIcon.value,
        sequence: Number(typeSequence.value) || 10,
        defaultDelayDays: Number(defaultDelayDays.value) || 0,
        defaultSummary: defaultSummary.value.trim() || null,
        nextActivityTypeId: nextActivityTypeId.value || null,
        isActive: typeActive.value,
      });
    } else {
      await collaborationApi.createActivityType({
        name: typeName.value.trim(),
        icon: typeIcon.value,
        sequence: Number(typeSequence.value) || 10,
        defaultDelayDays: Number(defaultDelayDays.value) || 0,
        defaultSummary: defaultSummary.value.trim() || null,
        nextActivityTypeId: nextActivityTypeId.value || null,
        isActive: typeActive.value,
      });
    }
    dialogOpen.value = false;
    await loadData();
  } catch (err: any) {
    error.value = err.message || 'Failed to save activity type';
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (!typeToDelete.value) return;
  try {
    await collaborationApi.deleteActivityType(typeToDelete.value.id);
    deleteDialogOpen.value = false;
    await loadData();
  } catch (err: any) {
    alert(err.message || 'Failed to delete activity type');
  }
}

onMounted(() => {
  loadData();
});
</script>

<template>
  <div class="activity-types-view">
    <PageHeader
      title="Activity Types"
      subtitle="Configure standard activity plans, icon representations, delay rules, and follow-up chaining"
    >
      <template #actions>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="create-btn"
          @click="openCreate"
        >
          New Activity Type
        </v-btn>
      </template>
    </PageHeader>

    <div class="types-toolbar">
      <SearchField
        v-model="search"
        placeholder="Search activity types..."
        class="search-box"
      />
    </div>

    <DataTable
      :columns="columns"
      :rows="filteredTypes"
      :loading="loading"
      :clickable-rows="false"
      item-key="id"
      class="types-table"
    >
      <template #cell:name="{ item }">
        <div class="name-cell">
          <v-icon :icon="item.icon || 'mdi-checkbox-marked-circle-outline'" size="18" class="mr-2" color="#2C5B42" />
          <span class="font-weight-bold">{{ item.name }}</span>
        </div>
      </template>

      <template #cell:defaultSummary="{ item }">
        <span class="text-body-2 text-medium-emphasis">{{ item.defaultSummary || '—' }}</span>
      </template>

      <template #cell:defaultDelayDays="{ item }">
        <span class="delay-badge">+{{ item.defaultDelayDays }} days</span>
      </template>

      <template #cell:nextActivity="{ item }">
        <span v-if="item.nextActivityTypeName" class="chained-badge">
          <v-icon icon="mdi-arrow-right-thin" size="14" class="mr-1" />
          {{ item.nextActivityTypeName }}
        </span>
        <span v-else class="text-caption text-disabled">—</span>
      </template>

      <template #cell:status="{ item }">
        <ErpStatusChip
          :status="item.isActive ? 'ACTIVE' : 'INACTIVE'"
          :label="item.isActive ? 'Active' : 'Archived'"
        />
      </template>

      <template #actions="{ item }">
        <div class="actions-cell">
          <v-btn
            size="small"
            variant="text"
            icon="mdi-pencil-outline"
            title="Edit type"
            @click="openEdit(item)"
          />
          <v-btn
            size="small"
            variant="text"
            color="error"
            icon="mdi-delete-outline"
            title="Delete type"
            @click="promptDelete(item)"
          />
        </div>
      </template>
    </DataTable>

    <!-- Create / Edit Modal -->
    <v-dialog v-model="dialogOpen" max-width="540" persistent>
      <v-card class="type-modal-card">
        <v-card-item class="modal-header">
          <template #prepend>
            <div class="header-icon-box">
              <v-icon :icon="typeIcon" size="22" color="#2C5B42" />
            </div>
          </template>
          <v-card-title class="text-h6 font-weight-bold">
            {{ isEdit ? 'Edit Activity Type' : 'New Activity Type' }}
          </v-card-title>
        </v-card-item>

        <v-divider />

        <v-card-text class="pt-4 pb-2">
          <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
            {{ error }}
          </v-alert>

          <v-row dense>
            <v-col cols="12">
              <label class="field-label">Name *</label>
              <v-text-field
                v-model="typeName"
                variant="outlined"
                density="compact"
                placeholder="e.g. Technical Discovery Call"
                class="mb-2"
              />
            </v-col>

            <!-- Icon Selector -->
            <v-col cols="12">
              <label class="field-label">Icon</label>
              <div class="icon-picker-strip mb-3">
                <button
                  v-for="ic in COMMON_ICONS"
                  :key="ic"
                  type="button"
                  class="icon-pick-btn"
                  :class="{ active: typeIcon === ic }"
                  @click="typeIcon = ic"
                >
                  <v-icon :icon="ic" size="18" />
                </button>
              </div>
            </v-col>

            <!-- Default Summary -->
            <v-col cols="12">
              <label class="field-label">Default Summary</label>
              <v-text-field
                v-model="defaultSummary"
                variant="outlined"
                density="compact"
                placeholder="Default title when scheduling this activity"
                class="mb-2"
              />
            </v-col>

            <!-- Default Delay & Sequence -->
            <v-col cols="12" sm="6">
              <label class="field-label">Default Delay (Days from today)</label>
              <v-text-field
                v-model.number="defaultDelayDays"
                type="number"
                min="0"
                variant="outlined"
                density="compact"
                class="mb-2"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <label class="field-label">Sequence</label>
              <v-text-field
                v-model.number="typeSequence"
                type="number"
                variant="outlined"
                density="compact"
                class="mb-2"
              />
            </v-col>

            <!-- Next Chained Activity Type -->
            <v-col cols="12">
              <label class="field-label">Next Chained Activity</label>
              <v-select
                v-model="nextActivityTypeId"
                :items="chainedOptions"
                item-title="name"
                item-value="id"
                variant="outlined"
                density="compact"
                placeholder="Select next activity to trigger on completion"
                class="mb-2"
              />
            </v-col>

            <v-col cols="12">
              <v-checkbox
                v-model="typeActive"
                label="Active (Available in activity scheduler)"
                density="compact"
                color="primary"
                hide-details
              />
            </v-col>
          </v-row>
        </v-card-text>

        <v-divider />

        <v-card-actions class="px-4 py-3">
          <v-spacer />
          <v-btn
            variant="outlined"
            class="action-btn-cancel"
            :disabled="saving"
            @click="dialogOpen = false"
          >
            Cancel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="action-btn-save"
            :loading="saving"
            @click="handleSave"
          >
            Save
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Activity Type"
      :message="`Are you sure you want to delete activity type '${typeToDelete?.name}'?`"
      confirm-text="Delete"
      confirm-color="error"
      @confirm="handleDelete"
    />
  </div>
</template>

<style scoped>
.activity-types-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
}

.create-btn {
  border-radius: var(--erp-radius-md, 8px);
  font-weight: 600;
  text-transform: none !important;
}

.types-toolbar {
  display: flex;
  align-items: center;
}

.search-box {
  max-width: 320px;
}

.name-cell {
  display: flex;
  align-items: center;
}

.delay-badge {
  display: inline-block;
  padding: 2px 8px;
  background-color: #F1F5F9;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}

.chained-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  background-color: #EBF3EE;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #2C5B42;
}

.actions-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.type-modal-card {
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

.icon-picker-strip {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.icon-pick-btn {
  width: 34px;
  height: 34px;
  border: 1px solid #CBD5E1;
  border-radius: 6px;
  background-color: #FFFFFF;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #475569;
  transition: all 0.15s ease;
}

.icon-pick-btn:hover {
  background-color: #F1F5F9;
  border-color: #79A88B;
}

.icon-pick-btn.active {
  background-color: #EBF3EE;
  border-color: #2C5B42;
  color: #2C5B42;
  box-shadow: 0 0 0 1px #2C5B42;
}

.action-btn-cancel {
  border-color: #79A88B !important;
  color: var(--erp-text-primary, #1A202C) !important;
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}

.action-btn-save {
  text-transform: none !important;
  font-weight: 600;
  border-radius: var(--erp-radius-md, 8px);
}
</style>
