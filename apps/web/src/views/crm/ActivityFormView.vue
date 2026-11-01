<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmActivityDto, CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useCrmStore } from '@/stores/crm';
import { crmApiService } from '@/features/crm/api/crm.service';

/**
 * Full-page create/edit of a CRM activity. Opened from a lead/opportunity (record preset via ?recordId) or from the
 * activity list, where the related lead or opportunity is chosen here.
 */
const route = useRoute();
const crmStore = useCrmStore();
const open = useTabNavigation('crm');

const activityId = computed(() => (typeof route.params.id === 'string' ? route.params.id : null));
const presetRecordId = typeof route.query.recordId === 'string' ? route.query.recordId : '';
const isEditing = computed(() => Boolean(activityId.value));

type ActivityType = 'CALL' | 'EMAIL' | 'MEETING' | 'TODO';
type ActivityStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';
const TYPES: Array<{ value: ActivityType; title: string; icon: string }> = [
  { value: 'CALL', title: 'Phone call', icon: 'mdi-phone-outline' },
  { value: 'EMAIL', title: 'Email', icon: 'mdi-email-outline' },
  { value: 'MEETING', title: 'Meeting', icon: 'mdi-account-group-outline' },
  { value: 'TODO', title: 'To-do', icon: 'mdi-checkbox-marked-circle-outline' },
];
const STATUSES: Array<{ value: ActivityStatus; title: string }> = [
  { value: 'PENDING', title: 'Scheduled' },
  { value: 'COMPLETED', title: 'Done' },
  { value: 'CANCELLED', title: 'Cancelled' },
];

const recordId = ref(presetRecordId);
const recordLabel = ref('');
const type = ref<ActivityType>('CALL');
const title = ref('');
const description = ref('');
const dueDate = ref('');
const dueTime = ref('10:00');
const status = ref<ActivityStatus>('PENDING');
const error = ref<string | null>(null);
const saving = ref(false);
const loading = ref(true);
const notFound = ref(false);

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

// Lead/opportunity picker (search on the server)
const records = ref<CrmRecordListItemDto[]>([]);
const recordSearch = ref('');
const recordItems = computed(() =>
  records.value.map((r) => ({ id: r.id, title: `${r.recordType === 'LEAD' ? 'Lead' : 'Opportunity'}: ${r.title}${r.contactName ? `, ${r.contactName}` : ''}` })),
);
let searchTimer: ReturnType<typeof setTimeout> | undefined;
async function loadRecords(search = '') {
  const [leads, opps] = await Promise.all([
    crmApiService.getLeads({ search, limit: 25 }).catch(() => null),
    crmApiService.getOpportunities({ search, limit: 25 }).catch(() => null),
  ]);
  records.value = [...(leads?.data ?? []), ...(opps?.data ?? [])];
}
watch(recordSearch, (q) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadRecords(q ?? ''), 300);
});

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

onMounted(async () => {
  if (activityId.value) {
    try {
      const a: CrmActivityDto = await crmApiService.getActivityById(activityId.value);
      const due = new Date(a.dueAt);
      recordId.value = a.crmRecordId;
      recordLabel.value = `${a.crmRecordType === 'LEAD' ? 'Lead' : 'Opportunity'}: ${a.crmRecordTitle ?? ''}`;
      type.value = a.type;
      title.value = a.title;
      description.value = a.description ?? '';
      dueDate.value = toDate(due);
      dueTime.value = `${pad(due.getHours())}:${pad(due.getMinutes())}`;
      status.value = a.status;
    } catch {
      notFound.value = true;
    }
  } else {
    dueDate.value = toDate(new Date(Date.now() + 86_400_000));
    if (presetRecordId) {
      const label = typeof route.query.recordTitle === 'string' ? route.query.recordTitle : '';
      recordLabel.value = label;
    } else {
      await loadRecords();
    }
  }
  loading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch([recordId, type, title, description, dueDate, dueTime, status], () => (isDirty.value = true));

/** Back to where the activity was opened from: its lead/opportunity, or the activity list. */
function back() {
  const from = typeof route.query.from === 'string' && route.query.from.startsWith('/') ? route.query.from : null;
  if (from) open(from, 'CRM', 'mdi-handshake-outline', 'record-from');
  else open('/crm/activities', 'Activities', 'mdi-calendar-check-outline', 'activities');
}

async function save() {
  error.value = null;
  if (!recordId.value) return void (error.value = 'Choose the related lead or opportunity.');
  if (!title.value.trim()) return void (error.value = 'Enter a title for the activity.');
  if (!dueDate.value) return void (error.value = 'Enter a due date.');
  saving.value = true;
  try {
    const dueAt = new Date(`${dueDate.value}T${dueTime.value || '10:00'}:00`).toISOString();
    const body = { type: type.value, title: title.value.trim(), description: description.value.trim() || undefined, dueAt };
    if (activityId.value) await crmStore.updateActivity(activityId.value, { ...body, status: status.value });
    else await crmStore.createActivity({ ...body, crmRecordId: recordId.value });
    isDirty.value = false;
    back();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save the activity.';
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
  <div class="wp-page activity-form">
    <PageHeader :title="isEditing ? 'Edit activity' : 'New activity'" subtitle="A call, email, meeting or to-do for a lead or opportunity.">
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This activity was not found or has been deleted.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-skeleton-loader v-if="loading" type="article" />

    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Activity</h2>
        <div class="wp-form-grid">
          <v-text-field v-if="isEditing || presetRecordId" :model-value="recordLabel || 'Related CRM record'" label="Related to" readonly />
          <v-autocomplete
            v-else
            v-model="recordId"
            v-model:search="recordSearch"
            :items="recordItems"
            item-value="id"
            label="Lead or opportunity *"
            no-filter
            no-data-text="Type to search leads and opportunities"
          />
          <v-select v-model="type" :items="TYPES" item-value="value" label="Type *">
            <template #item="{ props: p, item }">
              <v-list-item v-bind="p" :prepend-icon="item.raw.icon" />
            </template>
          </v-select>
        </div>
        <v-text-field v-model="title" label="Title *" class="mt-1" />
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Schedule</h2>
        <div class="wp-form-grid">
          <AppDatePicker v-model="dueDate" label="Due date *" required />
          <v-text-field v-model="dueTime" type="time" label="Time" />
          <v-select v-if="isEditing" v-model="status" :items="STATUSES" item-value="value" label="Status" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Notes</h2>
        <v-textarea v-model="description" label="Agenda or outcome" rows="4" auto-grow />
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Your changes to this activity have not been saved."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.activity-form {
  padding: 20px var(--erp-page-pad);
}

.activity-form > * {
  width: 100%;
}
</style>
