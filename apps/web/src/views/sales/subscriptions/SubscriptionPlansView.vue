<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { SubscriptionPlanDto, BillingPeriodUnit } from '@nusa-erp/core-manifest';
import { salesApiService } from '@/features/sales/api/sales.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const isLoading = ref(false);
const plans = ref<SubscriptionPlanDto[]>([]);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Plan Name', sortable: true },
  { key: 'frequency', label: 'Billing Period / Frequency', width: '220px' },
  { key: 'autoCloseLimit', label: 'Auto-Close Limit', width: '160px' },
  { key: 'subscriptionsCount', label: 'Subscriptions', width: '130px' },
  { key: 'isActive', label: 'Status', width: '120px' },
];

// Dialog State
const isDialogOpen = ref(false);
const editingPlanId = ref<string | null>(null);
const formName = ref('');
const formValue = ref<number>(1);
const formUnit = ref<BillingPeriodUnit>('MONTH');
const formAutoCloseLimit = ref<number>(0);
const formIsActive = ref(true);

const unitOptions = [
  { title: 'Week(s)', value: 'WEEK' },
  { title: 'Month(s)', value: 'MONTH' },
  { title: 'Year(s)', value: 'YEAR' },
];

// Delete confirmation
const isConfirmOpen = ref(false);
const deletingPlanId = ref<string | null>(null);

async function loadPlans() {
  isLoading.value = true;
  try {
    plans.value = await salesApiService.getSubscriptionPlans();
  } catch (error) {
    console.error('Failed to load subscription plans:', error);
  } finally {
    isLoading.value = false;
  }
}

function openCreateDialog() {
  editingPlanId.value = null;
  formName.value = '';
  formValue.value = 1;
  formUnit.value = 'MONTH';
  formAutoCloseLimit.value = 0;
  formIsActive.value = true;
  isDialogOpen.value = true;
}

function openEditDialog(plan: SubscriptionPlanDto) {
  editingPlanId.value = plan.id;
  formName.value = plan.name;
  formValue.value = plan.billingPeriodValue;
  formUnit.value = plan.billingPeriodUnit;
  formAutoCloseLimit.value = plan.autoCloseLimit || 0;
  formIsActive.value = plan.isActive;
  isDialogOpen.value = true;
}

async function savePlan() {
  if (!formName.value.trim()) return;

  try {
    if (editingPlanId.value) {
      await salesApiService.updateSubscriptionPlan(editingPlanId.value, {
        name: formName.value.trim(),
        billingPeriodValue: Number(formValue.value) || 1,
        billingPeriodUnit: formUnit.value,
        autoCloseLimit: Number(formAutoCloseLimit.value) || 0,
        isActive: formIsActive.value,
      });
    } else {
      await salesApiService.createSubscriptionPlan({
        name: formName.value.trim(),
        billingPeriodValue: Number(formValue.value) || 1,
        billingPeriodUnit: formUnit.value,
        autoCloseLimit: Number(formAutoCloseLimit.value) || 0,
        isActive: formIsActive.value,
      });
    }
    isDialogOpen.value = false;
    await loadPlans();
  } catch (error) {
    console.error('Failed to save subscription plan:', error);
  }
}

function promptDelete(plan: SubscriptionPlanDto) {
  deletingPlanId.value = plan.id;
  isConfirmOpen.value = true;
}

async function executeDelete() {
  if (!deletingPlanId.value) return;
  try {
    await salesApiService.deleteSubscriptionPlan(deletingPlanId.value);
    await loadPlans();
  } catch (error) {
    console.error('Failed to delete subscription plan:', error);
  }
}

function formatFrequency(val: number, unit: string) {
  const unitLabel = unit === 'MONTH' ? 'Month' : unit === 'YEAR' ? 'Year' : 'Week';
  return `Every ${val} ${unitLabel}${val > 1 ? 's' : ''}`;
}

onMounted(loadPlans);
</script>

<template>
  <div class="plans-page">
    <PageHeader
      title="Subscription Plans"
      subtitle="Define recurring billing intervals (monthly, quarterly, annually) and auto-close limits for recurring sales contracts."
    >
      <template #actions>
        <v-btn
          color="primary"
          class="text-none"
          elevation="0"
          prepend-icon="mdi-plus"
          @click="openCreateDialog"
        >
          New Plan
        </v-btn>
      </template>
    </PageHeader>

    <div class="table-container">
      <DataTable
        :columns="columns"
        :rows="plans"
        :loading="isLoading"
        hide-pagination
      >
        <template #cell:name="{ item }">
          <span class="plan-name">{{ item.name }}</span>
        </template>

        <template #cell:frequency="{ item }">
          <span class="frequency-badge wp-num">
            {{ formatFrequency(item.billingPeriodValue, item.billingPeriodUnit) }}
          </span>
        </template>

        <template #cell:autoCloseLimit="{ item }">
          <span class="wp-num">
            {{ item.autoCloseLimit > 0 ? `${item.autoCloseLimit} cycles` : 'No Limit (Ongoing)' }}
          </span>
        </template>

        <template #cell:subscriptionsCount="{ item }">
          <span class="wp-num sub-count">{{ item.subscriptionsCount || 0 }} contracts</span>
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
              title="Edit Plan"
              @click="openEditDialog(item)"
            />
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              icon="mdi-delete-outline"
              title="Delete Plan"
              @click="promptDelete(item)"
            />
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Create / Edit Plan Dialog -->
    <v-dialog v-model="isDialogOpen" max-width="500px">
      <v-card class="plan-dialog-card">
        <v-card-title class="dialog-title">
          {{ editingPlanId ? 'Edit Subscription Plan' : 'New Subscription Plan' }}
        </v-card-title>
        <v-card-text class="dialog-body">
          <v-text-field
            v-model="formName"
            label="Plan Name *"
            placeholder="e.g. Bulanan (Monthly) or Tahunan (Annual)"
            variant="outlined"
            density="compact"
            class="mb-3"
          />

          <div class="period-row">
            <v-text-field
              v-model.number="formValue"
              label="Interval Value *"
              type="number"
              min="1"
              variant="outlined"
              density="compact"
              class="value-field"
            />
            <v-select
              v-model="formUnit"
              label="Billing Unit *"
              :items="unitOptions"
              item-title="title"
              item-value="value"
              variant="outlined"
              density="compact"
              class="unit-field"
            />
          </div>

          <v-text-field
            v-model.number="formAutoCloseLimit"
            label="Auto-Close Limit (Cycles, 0 = unlimited)"
            type="number"
            min="0"
            variant="outlined"
            density="compact"
            class="mb-3"
            hint="Automatically close the subscription after this number of billing cycles"
            persistent-hint
          />

          <v-switch
            v-model="formIsActive"
            label="Plan is Active"
            color="primary"
            density="compact"
            hide-details
            class="mt-2"
          />
        </v-card-text>
        <v-card-actions class="dialog-actions">
          <v-btn variant="text" class="text-none" @click="isDialogOpen = false">Cancel</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-none"
            :disabled="!formName.trim()"
            @click="savePlan"
          >
            {{ editingPlanId ? 'Save Changes' : 'Create Plan' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Confirm Delete Dialog -->
    <ConfirmDialog
      v-model="isConfirmOpen"
      title="Delete Subscription Plan"
      message="Are you sure you want to delete this subscription plan? It cannot be deleted if active contracts are assigned to it."
      confirm-text="Delete"
      cancel-text="Cancel"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.plans-page {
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

.plan-name {
  font-weight: 600;
  color: var(--erp-text-primary, #0f172a);
}

.frequency-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: var(--erp-surface-secondary, #f1f5f9);
  color: var(--erp-text-primary, #0f172a);
  font-size: 12px;
  font-weight: 500;
}

.sub-count {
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

.plan-dialog-card {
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

.period-row {
  display: flex;
  gap: 12px;
  margin-bottom: 12px;
}

.value-field {
  flex: 1;
}

.unit-field {
  flex: 2;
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
