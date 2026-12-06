<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ActivityTypeDto } from '@nusa-erp/core-manifest';
import { collaborationApi } from '@/features/collaboration/api';
import { commercialApi } from '@/features/commercial/api';
import {
  crmApiService,
  type ActivityPlanDelayFrom,
  type ActivityPlanDelayUnit,
  type ActivityPlanResponsibleType,
  type CrmActivityPlanTemplate,
} from '@/features/crm/api/crm.service';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';

/** Full-page create/edit of an activity plan and its ordered activity templates. */
const route = useRoute();
const open = useTabNavigation('crm');
const tabBack = useTabBack();

const planId = computed(() => (typeof route.params.id === 'string' ? route.params.id : null));
const isEditing = computed(() => Boolean(planId.value));

interface Row extends CrmActivityPlanTemplate {
  key: number;
}
let keySeed = 0;

const name = ref('');
const isActive = ref(true);
const rows = ref<Row[]>([]);
const originalName = ref('');
const activityTypes = ref<ActivityTypeDto[]>([]);
const users = ref<Array<{ id: string; fullName: string }>>([]);

const loading = ref(true);
const saving = ref(false);
const notFound = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string; rows?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

const responsibleItems: Array<{ title: string; value: ActivityPlanResponsibleType }> = [
  { title: 'Salesperson', value: 'SALESPERSON' },
  { title: 'Other', value: 'OTHER' },
];
const unitItems: Array<{ title: string; value: ActivityPlanDelayUnit }> = [
  { title: 'Days', value: 'DAYS' },
  { title: 'Weeks', value: 'WEEKS' },
  { title: 'Months', value: 'MONTHS' },
];
const fromItems: Array<{ title: string; value: ActivityPlanDelayFrom }> = [
  { title: 'Plan date', value: 'PLAN_DATE' },
  { title: 'Previous activity', value: 'PREVIOUS_ACTIVITY' },
];

function blankRow(): Row {
  const last = rows.value[rows.value.length - 1];
  return {
    key: ++keySeed,
    sequence: (last?.sequence ?? 0) + 10,
    activityTypeId: '',
    summary: '',
    note: '',
    responsibleType: 'SALESPERSON',
    responsibleUserId: null,
    delayCount: 0,
    delayUnit: 'DAYS',
    delayFrom: rows.value.length ? 'PREVIOUS_ACTIVITY' : 'PLAN_DATE',
  };
}

onMounted(async () => {
  try {
    const [types, companyUsers] = await Promise.all([collaborationApi.listActivityTypes(false), commercialApi.getCompanyUsers()]);
    activityTypes.value = types;
    users.value = companyUsers;
    if (isEditing.value) {
      const plan = await crmApiService.getActivityPlan(planId.value!);
      name.value = plan.name;
      originalName.value = plan.name;
      isActive.value = plan.isActive;
      rows.value = [...plan.templates]
        .sort((a, b) => a.sequence - b.sequence)
        .map((t) => ({ ...t, key: ++keySeed, summary: t.summary ?? '', note: t.note ?? '' }));
    } else {
      rows.value = [blankRow()];
    }
  } catch (e) {
    if (isEditing.value) notFound.value = true;
    error.value = e instanceof Error ? e.message : 'Could not load the activity plan.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, isActive, rows], () => (isDirty.value = true), { deep: true });

function addRow() {
  rows.value.push(blankRow());
}

function removeRow(key: number) {
  rows.value = rows.value.filter((r) => r.key !== key);
}

function back() {
  tabBack(() => open('/crm/activity-plans', 'Activity Plans', 'mdi-clipboard-list-outline', 'crm-activity-plans'));
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Enter the plan name';
  if (rows.value.length === 0) errors.value.rows = 'Add at least one activity';
  else if (rows.value.some((r) => !r.activityTypeId)) errors.value.rows = 'Choose an activity type on every line';
  else if (rows.value.some((r) => r.responsibleType === 'OTHER' && !r.responsibleUserId)) errors.value.rows = 'Choose the responsible user on lines assigned to Other';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    const payload = {
      name: name.value.trim(),
      isActive: isActive.value,
      templates: rows.value.map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        sequence: Math.floor(Number(r.sequence) || 0),
        activityTypeId: r.activityTypeId,
        summary: r.summary?.trim() || null,
        note: r.note?.trim() || null,
        responsibleType: r.responsibleType,
        responsibleUserId: r.responsibleType === 'OTHER' ? r.responsibleUserId : null,
        delayCount: Math.max(0, Math.floor(Number(r.delayCount) || 0)),
        delayUnit: r.delayUnit,
        delayFrom: r.delayFrom,
      })),
    };
    if (isEditing.value) await crmApiService.updateActivityPlan(planId.value!, payload);
    else await crmApiService.createActivityPlan(payload);
    isDirty.value = false;
    back();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save the activity plan.';
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else back();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  back();
}
</script>

<template>
  <div class="wp-page plan-form">
    <PageHeader
      :title="isEditing ? `Edit activity plan ${originalName}` : 'New activity plan'"
      subtitle="Launching a plan on a lead or opportunity schedules each activity below, relative to the plan date or the previous activity."
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This activity plan was not found or has been deleted.</v-alert>
    <v-alert v-else-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <form v-else-if="!notFound" @submit.prevent="save">
      <div class="wp-card">
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Plan name *" placeholder="e.g. Follow up after demo" maxlength="120" :error-messages="errors.name" autofocus />
          <v-switch v-model="isActive" label="Active" color="primary" density="compact" hide-details />
        </div>
      </div>

      <div class="wp-card mt-4">
        <div class="d-flex align-center mb-3">
          <h2 class="text-subtitle-1 font-weight-bold">Activities</h2>
          <v-spacer />
          <v-btn variant="outlined" size="small" prepend-icon="mdi-plus" @click="addRow">Add activity</v-btn>
        </div>
        <v-alert v-if="errors.rows" type="error" variant="tonal" density="compact" class="mb-3">{{ errors.rows }}</v-alert>

        <p v-if="rows.length === 0" class="wp-muted">No activities yet. Add the first step of the plan.</p>
        <div v-for="(row, index) in rows" :key="row.key" class="step">
          <div class="step-head">
            <span class="step-index">{{ index + 1 }}</span>
            <v-text-field v-model.number="row.sequence" label="Sequence" type="number" density="compact" hide-details class="step-seq" />
            <v-spacer />
            <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" aria-label="Remove activity" title="Remove activity" @click="removeRow(row.key)" />
          </div>
          <div class="step-grid">
            <v-select
              v-model="row.activityTypeId"
              :items="activityTypes"
              item-title="name"
              item-value="id"
              label="Activity type *"
              density="compact"
              hide-details
            />
            <v-text-field v-model="row.summary" label="Summary" maxlength="200" density="compact" hide-details />
            <v-select v-model="row.responsibleType" :items="responsibleItems" label="Assignment" density="compact" hide-details />
            <v-select
              v-model="row.responsibleUserId"
              :items="users"
              item-title="fullName"
              item-value="id"
              label="Assigned to"
              density="compact"
              hide-details
              clearable
              :disabled="row.responsibleType !== 'OTHER'"
            />
            <v-text-field v-model.number="row.delayCount" label="Interval" type="number" min="0" density="compact" hide-details />
            <v-select v-model="row.delayUnit" :items="unitItems" label="Unit" density="compact" hide-details />
            <v-select v-model="row.delayFrom" :items="fromItems" label="Counted from" density="compact" hide-details />
          </div>
          <v-textarea v-model="row.note" label="Note" rows="2" auto-grow density="compact" hide-details class="mt-3" />
        </div>
      </div>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Your changes to this activity plan have not been saved."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.plan-form {
  padding: 20px var(--erp-page-pad);
}

.plan-form > * {
  width: 100%;
}

.step {
  padding: 12px 0 16px;
  border-top: 1px solid var(--erp-border);
}

.step-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.step-index {
  font-weight: 600;
  color: var(--erp-text-secondary);
  min-width: 20px;
}

.step-seq {
  max-width: 120px;
}

.step-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 960px) {
  .step-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .step-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
