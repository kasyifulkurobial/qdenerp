<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { SubscriptionCloseReasonDto } from '@nusa-erp/core-manifest';
import { salesApiService } from '@/features/sales/api/sales.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const isLoading = ref(false);
const reasons = ref<SubscriptionCloseReasonDto[]>([]);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Reason Description', sortable: true },
  { key: 'sequence', label: 'Display Sequence', width: '150px', sortable: true },
  { key: 'isActive', label: 'Status', width: '120px' },
];

// Dialog State
const isDialogOpen = ref(false);
const editingReasonId = ref<string | null>(null);
const formName = ref('');
const formSequence = ref<number>(10);
const formIsActive = ref(true);

// Delete confirmation
const isConfirmOpen = ref(false);
const deletingReasonId = ref<string | null>(null);

async function loadReasons() {
  isLoading.value = true;
  try {
    reasons.value = await salesApiService.getSubscriptionCloseReasons();
  } catch (error) {
    console.error('Failed to load subscription close reasons:', error);
  } finally {
    isLoading.value = false;
  }
}

function openCreateDialog() {
  editingReasonId.value = null;
  formName.value = '';
  formSequence.value = 10;
  formIsActive.value = true;
  isDialogOpen.value = true;
}

function openEditDialog(reason: SubscriptionCloseReasonDto) {
  editingReasonId.value = reason.id;
  formName.value = reason.name;
  formSequence.value = reason.sequence || 10;
  formIsActive.value = reason.isActive;
  isDialogOpen.value = true;
}

async function saveReason() {
  if (!formName.value.trim()) return;

  try {
    if (editingReasonId.value) {
      await salesApiService.updateSubscriptionCloseReason(editingReasonId.value, {
        name: formName.value.trim(),
        sequence: Number(formSequence.value) || 10,
        isActive: formIsActive.value,
      });
    } else {
      await salesApiService.createSubscriptionCloseReason({
        name: formName.value.trim(),
        sequence: Number(formSequence.value) || 10,
        isActive: formIsActive.value,
      });
    }
    isDialogOpen.value = false;
    await loadReasons();
  } catch (error) {
    console.error('Failed to save subscription close reason:', error);
  }
}

function promptDelete(reason: SubscriptionCloseReasonDto) {
  deletingReasonId.value = reason.id;
  isConfirmOpen.value = true;
}

async function executeDelete() {
  if (!deletingReasonId.value) return;
  try {
    await salesApiService.deleteSubscriptionCloseReason(deletingReasonId.value);
    await loadReasons();
  } catch (error) {
    console.error('Failed to delete close reason:', error);
  }
}

onMounted(loadReasons);
</script>

<template>
  <div class="reasons-page">
    <PageHeader
      title="Subscription Close Reasons"
      subtitle="Standardized churn reasons (pricing, competitor, budget cut) used to track contract cancellation metrics."
    >
      <template #actions>
        <v-btn
          color="primary"
          class="text-none"
          elevation="0"
          prepend-icon="mdi-plus"
          @click="openCreateDialog"
        >
          New Reason
        </v-btn>
      </template>
    </PageHeader>

    <div class="table-container">
      <DataTable
        :columns="columns"
        :rows="reasons"
        :loading="isLoading"
        hide-pagination
      >
        <template #cell:name="{ item }">
          <span class="reason-name">{{ item.name }}</span>
        </template>

        <template #cell:sequence="{ item }">
          <span class="wp-num sequence-text">{{ item.sequence }}</span>
        </template>

        <template #cell:isActive="{ item }">
          <span class="status-pill" :class="{ 'status-active': item.isActive, 'status-inactive': !item.isActive }">
            {{ item.isActive ? 'Active' : 'Archived' }}
          </span>
        </template>

        <template #actions="{ item }">
          <div class="row-actions">
            <v-btn
              size="x-small"
              variant="text"
              color="primary"
              icon="mdi-pencil-outline"
              title="Edit Reason"
              @click="openEditDialog(item)"
            />
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              icon="mdi-delete-outline"
              title="Delete Reason"
              @click="promptDelete(item)"
            />
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Create / Edit Reason Dialog -->
    <v-dialog v-model="isDialogOpen" max-width="480px">
      <v-card class="reason-dialog-card">
        <v-card-title class="dialog-title">
          {{ editingReasonId ? 'Edit Close Reason' : 'New Close Reason' }}
        </v-card-title>
        <v-card-text class="dialog-body">
          <v-text-field
            v-model="formName"
            label="Reason Description *"
            placeholder="e.g. Terlalu Mahal, Pindah ke Kompetitor..."
            variant="outlined"
            density="compact"
            class="mb-3"
          />

          <v-text-field
            v-model.number="formSequence"
            label="Display Sequence"
            type="number"
            variant="outlined"
            density="compact"
            class="mb-3"
          />

          <v-switch
            v-model="formIsActive"
            label="Reason is Active"
            color="primary"
            density="compact"
            hide-details
          />
        </v-card-text>
        <v-card-actions class="dialog-actions">
          <v-btn variant="text" class="text-none" @click="isDialogOpen = false">Cancel</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-none"
            :disabled="!formName.trim()"
            @click="saveReason"
          >
            {{ editingReasonId ? 'Save Changes' : 'Create Reason' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Confirm Delete Dialog -->
    <ConfirmDialog
      v-model="isConfirmOpen"
      title="Delete Close Reason"
      message="Are you sure you want to delete this close reason? It cannot be deleted if past closed subscriptions reference it."
      confirm-text="Delete"
      cancel-text="Cancel"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.reasons-page {
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.table-container {
  background-color: var(--erp-surface, #ffffff);
  border: 1px solid var(--erp-border, #e2e8f0);
  border-radius: var(--erp-radius-md, 8px);
  overflow: hidden;
}

.reason-name {
  font-weight: 600;
  color: var(--erp-text-primary, #0f172a);
}

.sequence-text {
  font-size: 13px;
  color: var(--erp-text-secondary, #64748b);
}

.status-pill {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
}

.status-active {
  background-color: #ecfdf5;
  color: #065f46;
  border: 1px solid #a7f3d0;
}

.status-inactive {
  background-color: #f1f5f9;
  color: #64748b;
  border: 1px solid #cbd5e1;
}

.row-actions {
  display: inline-flex;
  gap: 4px;
}

.reason-dialog-card {
  border-radius: var(--erp-radius-md, 8px);
}

.dialog-title {
  font-size: 16px;
  font-weight: 600;
  padding: 16px 20px 8px;
}

.dialog-body {
  padding: 0 20px 16px;
}

.dialog-actions {
  padding: 12px 20px;
  border-top: 1px solid var(--erp-border, #e2e8f0);
  justify-content: flex-end;
}

.wp-num {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}
</style>
