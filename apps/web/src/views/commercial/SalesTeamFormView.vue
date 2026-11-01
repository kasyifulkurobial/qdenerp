<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { SalesTeamDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

const name = ref('');
const leaderId = ref<string | null>(null);
const invoicingTarget = ref<number>(100_000_000);
const sequence = ref(10);
const isActive = ref(true);
const memberIds = ref<string[]>([]);

const users = ref<Array<{ id: string; fullName: string }>>([]);

const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const isDirty = ref(false);
const discardOpen = ref(false);

const leaveGuard = useLeaveGuard(isDirty, discardOpen);

watch([name, leaderId, invoicingTarget, sequence, isActive, memberIds], () => {
  isDirty.value = true;
}, { deep: true });

onMounted(async () => {
  loading.value = true;
  try {
    users.value = await commercialApi.getCompanyUsers();
    if (isEdit.value) {
      const team = await commercialApi.getSalesTeam(id.value!);
      name.value = team.name;
      leaderId.value = team.leaderId;
      invoicingTarget.value = parseFloat(team.invoicingTarget) || 0;
      sequence.value = team.sequence;
      isActive.value = team.isActive;
      memberIds.value = (team.members || []).map((m) => m.userId);
      isDirty.value = false;
    }
  } catch (err: any) {
    error.value = err?.message || 'Failed to load sales team';
  } finally {
    loading.value = false;
  }
});

function navigateBack() {
  const own = isEdit.value ? `crm:sales-team-detail:${id.value}` : 'crm:sales-team-new';
  tabBack(() => {
    router.push('/crm/sales-teams');
    workspace.closeTab(own);
  });
}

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

async function save() {
  if (!name.value.trim()) {
    error.value = 'Sales team name is required';
    return;
  }

  saving.value = true;
  error.value = null;

  const payload = {
    name: name.value.trim(),
    leaderId: leaderId.value || null,
    invoicingTarget: invoicingTarget.value,
    sequence: sequence.value,
    isActive: isActive.value,
    memberIds: memberIds.value,
  };

  try {
    if (isEdit.value) {
      await commercialApi.updateSalesTeam(id.value!, payload);
    } else {
      await commercialApi.createSalesTeam(payload);
    }
    isDirty.value = false;
    navigateBack();
  } catch (err: any) {
    error.value = err?.message || 'Failed to save sales team';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page">
    <PageHeader
      :title="isEdit ? `Edit: ${name || 'Sales Team'}` : 'New Sales Team'"
      subtitle="Configure team leadership, commercial quota/target, and member assignments"
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="handleCancel">
          Cancel
        </v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-check" :loading="saving" @click="save">
          Save Team
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" message="Loading sales team details..." />

    <div v-else class="form-container">
      <v-alert v-if="error" type="error" density="compact" class="mb-4" closable @click:close="error = null">
        {{ error }}
      </v-alert>

      <v-card variant="outlined" class="pa-4 mb-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">Team Details</h3>
        <v-row dense>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="name"
              label="Team Name *"
              placeholder="e.g. Inbound Sales, Enterprise B2B, Regional JKT"
              variant="outlined"
              density="compact"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="leaderId"
              :items="users"
              item-title="fullName"
              item-value="id"
              label="Team Leader"
              variant="outlined"
              density="compact"
              clearable
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model.number="invoicingTarget"
              label="Monthly Invoicing Target (IDR)"
              type="number"
              variant="outlined"
              density="compact"
              prefix="Rp"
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
        </v-row>
      </v-card>

      <v-card variant="outlined" class="pa-4 mb-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-1">Team Members</h3>
        <p class="text-caption text-muted mb-3">Select the active company users who belong to this sales team</p>
        <v-select
          v-model="memberIds"
          :items="users"
          item-title="fullName"
          item-value="id"
          label="Assign Members"
          multiple
          chips
          closable-chips
          variant="outlined"
          density="compact"
        />
      </v-card>
    </div>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard Changes"
      message="You have unsaved changes. Are you sure you want to discard them?"
      confirm-text="Discard"
      confirm-tone="warning"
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
</style>
