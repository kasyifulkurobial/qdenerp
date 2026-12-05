<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  computePaymentSchedule,
  type CreatePaymentTermLineDto,
  type PaymentTermDto,
  type PaymentTermValueType,
} from '@nusa-erp/core-manifest';
import { paymentTermsApi } from '@/features/invoicing/payment-terms.api';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();
const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('invoicing.manage'));

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

const name = ref('');
const note = ref('');
const sequence = ref(10);
const isActive = ref(true);

interface EditableLine {
  id?: string;
  valueType: PaymentTermValueType;
  value: number;
  days: number;
  endOfMonth: boolean;
  sequence: number;
}

const lines = ref<EditableLine[]>([
  { valueType: 'BALANCE', value: 100, days: 0, endOfMonth: false, sequence: 10 },
]);

const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const isDirty = ref(false);
const discardOpen = ref(false);

const leaveGuard = useLeaveGuard(isDirty, discardOpen);

watch([name, note, sequence, isActive, lines], () => {
  isDirty.value = true;
}, { deep: true });

function handleCancel() {
  if (isDirty.value) {
    discardOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  isDirty.value = false;
  discardOpen.value = false;
  if (leaveGuard.leave()) return;
  navigateBack();
}

const valueTypeOptions = [
  { value: 'PERCENT', title: 'Percent (%)' },
  { value: 'FIXED', title: 'Fixed Amount (IDR)' },
  { value: 'BALANCE', title: 'Balance / Remainder' },
];

function addLine() {
  const nextSeq = (lines.value.length + 1) * 10;
  lines.value.push({
    valueType: 'BALANCE',
    value: 0,
    days: 30,
    endOfMonth: false,
    sequence: nextSeq,
  });
}

function removeLine(idx: number) {
  if (lines.value.length <= 1) return;
  lines.value.splice(idx, 1);
}

// Live schedule preview for an example Rp10.000.000 invoice
const previewSchedule = computed(() => {
  try {
    return computePaymentSchedule({ lines: lines.value }, 10_000_000, new Date().toISOString().split('T')[0]!);
  } catch {
    return [];
  }
});

onMounted(async () => {
  if (!isEdit.value) return;
  loading.value = true;
  try {
    const term = await paymentTermsApi.get(id.value!);
    name.value = term.name;
    note.value = term.note || '';
    sequence.value = term.sequence;
    isActive.value = term.isActive;
    lines.value = (term.lines || []).map((l) => ({
      id: l.id,
      valueType: l.valueType,
      value: parseFloat(l.value) || 0,
      days: l.days,
      endOfMonth: l.endOfMonth,
      sequence: l.sequence,
    }));
    isDirty.value = false;
  } catch (err: any) {
    error.value = err?.message || 'Failed to load payment term';
  } finally {
    loading.value = false;
  }
});

function navigateBack() {
  const own = isEdit.value ? `invoicing:payment-term-detail:${id.value}` : 'invoicing:payment-term-new';
  tabBack(() => {
    router.push('/invoicing/payment-terms');
    workspace.closeTab(own);
  });
}

async function save() {
  if (!canManage.value) {
    error.value = 'You do not have permission to change payment terms';
    return;
  }
  if (!name.value.trim()) {
    error.value = 'Please provide a payment term name';
    return;
  }
  if (!lines.value.length) {
    error.value = 'At least one installment line is required';
    return;
  }

  saving.value = true;
  error.value = null;

  const payload = {
    name: name.value.trim(),
    note: note.value.trim() || null,
    sequence: sequence.value,
    isActive: isActive.value,
    lines: lines.value.map((l, idx) => ({
      valueType: l.valueType,
      value: l.value,
      days: l.days,
      endOfMonth: l.endOfMonth,
      sequence: (idx + 1) * 10,
    })),
  };

  try {
    if (isEdit.value) {
      await paymentTermsApi.update(id.value!, payload);
    } else {
      await paymentTermsApi.create(payload);
    }
    isDirty.value = false;
    navigateBack();
  } catch (err: any) {
    error.value = err?.message || 'Failed to save payment term';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page">
    <PageHeader
      :title="isEdit ? `Edit: ${name || 'Payment Term'}` : 'New Payment Term'"
      subtitle="Define net payment days, upfront down payments, and installment breakdowns"
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="handleCancel">
          Cancel
        </v-btn>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-check" :loading="saving" @click="save">
          Save Term
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <div v-else class="form-container">
      <v-alert v-if="error" type="error" density="compact" class="mb-4" closable @click:close="error = null">
        {{ error }}
      </v-alert>

      <v-card variant="outlined" class="pa-4 mb-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">General Information</h3>
        <v-row dense>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="name"
              label="Payment Term Name *"
              placeholder="e.g. 30 Days Net, 50% DP - 50% Final"
              variant="outlined"
              density="compact"
            />
          </v-col>
          <v-col cols="12" md="3">
            <v-text-field
              v-model.number="sequence"
              label="Sequence"
              type="number"
              variant="outlined"
              density="compact"
            />
          </v-col>
          <v-col cols="12" md="3" class="d-flex align-center">
            <v-switch v-model="isActive" label="Active" color="primary" density="compact" hide-details />
          </v-col>
          <v-col cols="12">
            <v-textarea
              v-model="note"
              label="Customer Description / Invoice Note"
              placeholder="Terms printed or displayed on customer quotations and invoices..."
              variant="outlined"
              density="compact"
              rows="2"
            />
          </v-col>
        </v-row>
      </v-card>

      <!-- Terms Lines -->
      <v-card variant="outlined" class="pa-4 mb-4">
        <div class="d-flex align-center justify-space-between mb-3">
          <div>
            <h3 class="text-subtitle-1 font-weight-bold">Due Terms & Installments</h3>
            <span class="text-caption text-muted">Configure the calculation rules and schedule days</span>
          </div>
          <v-btn variant="outlined" size="small" prepend-icon="mdi-plus" @click="addLine">
            Add Installment Line
          </v-btn>
        </div>

        <v-table density="compact" class="wp-table mb-4">
          <thead>
            <tr>
              <th style="width: 25%">Calculation Type</th>
              <th style="width: 20%">Value</th>
              <th style="width: 20%">Due In (Days)</th>
              <th style="width: 25%">End of Month</th>
              <th style="width: 10%">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(line, idx) in lines" :key="idx">
              <td>
                <v-select
                  v-model="line.valueType"
                  :items="valueTypeOptions"
                  variant="outlined"
                  density="compact"
                  hide-details
                />
              </td>
              <td>
                <v-text-field
                  v-if="line.valueType !== 'BALANCE'"
                  v-model.number="line.value"
                  type="number"
                  variant="outlined"
                  density="compact"
                  hide-details
                />
                <span v-else class="text-caption text-muted">Remaining Balance</span>
              </td>
              <td>
                <v-text-field
                  v-model.number="line.days"
                  type="number"
                  variant="outlined"
                  density="compact"
                  hide-details
                  suffix="days"
                />
              </td>
              <td>
                <v-checkbox
                  v-model="line.endOfMonth"
                  label="End of Month"
                  density="compact"
                  hide-details
                />
              </td>
              <td>
                <v-btn
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  color="error"
                  :disabled="lines.length <= 1"
                  title="Remove line"
                  @click="removeLine(idx)"
                />
              </td>
            </tr>
          </tbody>
        </v-table>

        <!-- Live Example Calculation -->
        <div class="pa-3 rounded bg-grey-lighten-4">
          <div class="text-caption font-weight-bold mb-1">Example Calculation (Sample Invoice: Rp 10.000.000,00)</div>
          <div v-for="item in previewSchedule" :key="item.sequence" class="text-caption d-flex justify-space-between py-1">
            <span>Installment #{{ item.sequence }} (Due: {{ item.dueDate }})</span>
            <span class="font-weight-medium">Rp {{ item.amount.toLocaleString('id-ID') }} ({{ item.percentage }}%)</span>
          </div>
        </div>
      </v-card>
    </div>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard Changes"
      message="You have unsaved changes. Are you sure you want to discard them?"
      confirm-text="Discard"
      color="warning"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
}
.form-container {
  width: 100%;
}
.wp-table {
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}
</style>
