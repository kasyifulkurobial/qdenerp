<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { CrmSettingsDto } from '@nusa-erp/core-manifest';
import { crmApiService } from '@/features/crm/api/crm.service';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';

/** CRM settings (Odoo: res.config.settings). Only the options Nusa's lead assignment actually supports. */
const open = useTabNavigation('crm');
const tabBack = useTabBack();

const settings = ref<CrmSettingsDto | null>(null);
const scheduledAssignmentEnabled = ref(true);
const assignmentWindowDays = ref(30);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const saved = ref(false);
const windowError = ref<string | undefined>();

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

const schedulerOff = computed(() => (settings.value?.schedulerIntervalMinutes ?? 0) <= 0);

function apply(dto: CrmSettingsDto) {
  settings.value = dto;
  scheduledAssignmentEnabled.value = dto.scheduledAssignmentEnabled;
  assignmentWindowDays.value = dto.assignmentWindowDays;
}

onMounted(async () => {
  try {
    apply(await crmApiService.getSettings());
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load the CRM settings.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([scheduledAssignmentEnabled, assignmentWindowDays], () => {
  isDirty.value = true;
  saved.value = false;
});

async function save() {
  error.value = null;
  windowError.value = undefined;
  const days = Math.floor(Number(assignmentWindowDays.value));
  if (!Number.isFinite(days) || days < 1) {
    windowError.value = 'Enter at least 1 day';
    return;
  }
  saving.value = true;
  try {
    apply(await crmApiService.updateSettings({ scheduledAssignmentEnabled: scheduledAssignmentEnabled.value, assignmentWindowDays: days }));
    setTimeout(() => {
      isDirty.value = false;
      saved.value = true;
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save the CRM settings.';
  } finally {
    saving.value = false;
  }
}

function back() {
  tabBack(() => open('/crm/pipeline', 'My Pipeline', 'mdi-view-column-outline', 'crm-pipeline'));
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
  <div class="wp-page settings-page">
    <PageHeader title="CRM Settings" subtitle="Options for how leads are assigned to salespeople.">
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || !settings" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-alert v-if="saved" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="saved = false">Settings saved.</v-alert>

    <LoadingState v-if="loading" :rows="2" :columns="2" />
    <form v-else-if="settings" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Lead assignment</h2>
        <v-switch
          v-model="scheduledAssignmentEnabled"
          label="Scheduled lead assignment"
          color="primary"
          density="compact"
          hide-details
        />
        <p class="setting-help">
          Unassigned leads are distributed to salespeople on a schedule, following each sales team's assignment rules.
          The manual Auto-Assign action on a lead always works.
        </p>
        <v-alert v-if="schedulerOff" type="info" variant="tonal" density="compact" class="mt-2">
          The assignment scheduler is switched off on the server (CRM_ASSIGNMENT_INTERVAL_MINUTES is 0), so no scheduled run happens whatever this option says.
        </v-alert>
        <p v-else class="setting-help">The scheduler runs every {{ settings.schedulerIntervalMinutes }} minutes.</p>

        <v-text-field
          v-model.number="assignmentWindowDays"
          label="Monthly limit window (days)"
          type="number"
          min="1"
          class="mt-4 window-field"
          :error-messages="windowError"
          hide-details="auto"
        />
        <p class="setting-help">Leads assigned within this many days count against a salesperson's assignment limit.</p>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Your changes to the CRM settings have not been saved."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.settings-page {
  padding: 20px var(--erp-page-pad);
}

.settings-page > * {
  width: 100%;
}

.setting-help {
  margin: 4px 0 0 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
  max-width: 640px;
}

.window-field {
  max-width: 320px;
}
</style>
