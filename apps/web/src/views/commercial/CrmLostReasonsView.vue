<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CrmLostReasonDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const reasons = ref<CrmLostReasonDto[]>([]);
const loading = ref(false);
const search = ref('');

const dialogOpen = ref(false);
const isEdit = ref(false);
const editId = ref('');
const reasonName = ref('');
const reasonSequence = ref(10);
const reasonActive = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

const deleteDialogOpen = ref(false);
const reasonToDelete = ref<CrmLostReasonDto | null>(null);

const columns = [
  { key: 'name', label: 'Reason Description', sortable: true },
  { key: 'sequence', label: 'Sequence', sortable: true },
  { key: 'status', label: 'Status' },
  { key: 'actions', label: 'Actions' },
];

const filteredReasons = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return reasons.value;
  return reasons.value.filter((r) => r.name.toLowerCase().includes(q));
});

async function loadData() {
  loading.value = true;
  try {
    reasons.value = await commercialApi.listLostReasons(true);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  isEdit.value = false;
  editId.value = '';
  reasonName.value = '';
  reasonSequence.value = (reasons.value.length + 1) * 10;
  reasonActive.value = true;
  error.value = null;
  dialogOpen.value = true;
}

function openEdit(r: CrmLostReasonDto) {
  isEdit.value = true;
  editId.value = r.id;
  reasonName.value = r.name;
  reasonSequence.value = r.sequence;
  reasonActive.value = r.isActive;
  error.value = null;
  dialogOpen.value = true;
}

async function saveReason() {
  if (!reasonName.value.trim()) {
    error.value = 'Reason name is required';
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    if (isEdit.value) {
      await commercialApi.updateLostReason(editId.value, {
        name: reasonName.value.trim(),
        sequence: reasonSequence.value,
        isActive: reasonActive.value,
      });
    } else {
      await commercialApi.createLostReason({
        name: reasonName.value.trim(),
        sequence: reasonSequence.value,
        isActive: reasonActive.value,
      });
    }
    dialogOpen.value = false;
    await loadData();
  } catch (err: any) {
    error.value = err?.message || 'Failed to save lost reason';
  } finally {
    saving.value = false;
  }
}

function confirmDelete(r: CrmLostReasonDto) {
  reasonToDelete.value = r;
  deleteDialogOpen.value = true;
}

async function executeDelete() {
  if (!reasonToDelete.value) return;
  try {
    await commercialApi.deleteLostReason(reasonToDelete.value.id);
    deleteDialogOpen.value = false;
    reasonToDelete.value = null;
    await loadData();
  } catch (err: any) {
    alert(err?.message || 'Failed to delete lost reason');
  }
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="Lost Reasons" subtitle="Master list of reasons an opportunity was marked as lost for win/loss analytics">
      <template #actions>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">
          New Lost Reason
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search reasons..." />
    </div>

    <DataTable :columns="columns" :rows="filteredReasons" :loading="loading">
      <template #cell:name="{ item }">
        <span class="font-weight-medium">{{ item.name }}</span>
      </template>
      <template #cell:sequence="{ item }">
        <span class="wp-num">{{ item.sequence }}</span>
      </template>
      <template #cell:status="{ item }">
        <ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'INACTIVE'" />
      </template>
      <template #cell:actions="{ item }">
        <v-btn icon="mdi-pencil" size="small" variant="text" title="Edit lost reason" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" title="Delete lost reason" @click="confirmDelete(item)" />
      </template>
    </DataTable>

    <!-- Dialog Create / Edit -->
    <v-dialog v-model="dialogOpen" max-width="450">
      <v-card class="pa-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">{{ isEdit ? 'Edit Lost Reason' : 'New Lost Reason' }}</h3>
        <v-alert v-if="error" type="error" density="compact" class="mb-3" closable @click:close="error = null">
          {{ error }}
        </v-alert>
        <v-text-field
          v-model="reasonName"
          label="Reason Description *"
          placeholder="e.g. Too Expensive, Competitor Won, Budget Frozen"
          variant="outlined"
          density="compact"
          class="mb-3"
        />
        <v-text-field
          v-model.number="reasonSequence"
          label="Sequence"
          type="number"
          variant="outlined"
          density="compact"
          class="mb-3"
        />
        <v-switch v-model="reasonActive" label="Active" color="primary" density="compact" class="mb-3" />

        <div class="d-flex justify-end gap-2">
          <v-btn variant="outlined" :disabled="saving" @click="dialogOpen = false">
            Cancel
          </v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="saveReason">
            Save Reason
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Lost Reason"
      :message="`Are you sure you want to delete lost reason '${reasonToDelete?.name}'?`"
      confirm-text="Delete"
      confirm-tone="danger"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
}
.wp-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
</style>
