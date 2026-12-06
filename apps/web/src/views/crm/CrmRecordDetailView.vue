<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import PriorityStars from '@/components/erp/PriorityStars.vue';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useOpportunitySalesButtons } from '@/features/sales/composables/useSalesSmartButtons';
import { crmApiService, type CrmActivityPlan } from '@/features/crm/api/crm.service';
import ConvertLeadModal from './ConvertLeadModal.vue';
import OpportunityLostModal from './OpportunityLostModal.vue';
import RecordChatter from '@/components/common/RecordChatter.vue';

const route = useRoute();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();
const openTab = useTabNavigation('crm');

const recordId = computed(() => String(route.params.id));
const record = computed(() => crmStore.currentRecord);

const isLead = computed(() => record.value?.recordType === 'LEAD');
const isOpportunity = computed(() => record.value?.recordType === 'OPPORTUNITY');

const isConvertModalOpen = ref(false);
const isLostModalOpen = ref(false);
const activitiesEl = ref<HTMLElement | null>(null);

const canUpdate = computed(() => authStore.hasPermission('crm.update'));

// Quotations / Orders of this opportunity (Sales); each button appears only once such a document exists
const salesButtons = useOpportunitySalesButtons(
  computed(() => (isOpportunity.value ? record.value?.id : undefined)),
  computed(() => record.value?.version),
);

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!record.value) return [];
  const items: SmartButtonItem[] = [...salesButtons.value];
  items.push({
    id: 'activities',
    label: 'Activities',
    icon: 'mdi-calendar-check-outline',
    count: record.value.activities?.length ?? 0,
    onClick: () => activitiesEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  });
  if (record.value.contactId) {
    items.push({
      id: 'contact',
      label: 'Contact',
      icon: 'mdi-account-outline',
      module: 'contacts',
      onClick: () => openContactDetail(record.value!.contactId!),
    });
  }
  return items;
});

const registry = useModuleRegistryStore();
const canQuote = computed(
  () => isOpportunity.value && record.value?.status !== 'LOST' && registry.isModuleInstalled('sales') && authStore.hasPermission('sales.create'),
);

/** Header actions: the next workflow step is the filled button; destructive ones sit in "More". */
const actions = computed<RecordAction[]>(() => {
  const r = record.value;
  if (!r) return [];
  const list: RecordAction[] = [];
  if (isLead.value && r.status === 'ACTIVE' && canUpdate.value) {
    list.push({ id: 'convert', label: 'Convert to opportunity', icon: 'mdi-transit-connection-variant', primary: true, onClick: () => (isConvertModalOpen.value = true) });
    if (!r.ownerId) {
      list.push({ id: 'auto-assign', label: 'Auto-Assign', icon: 'mdi-account-arrow-right-outline', onClick: handleAutoAssign });
    }
    list.push({ id: 'lost', label: 'Mark as lost', icon: 'mdi-close-circle-outline', danger: true, onClick: () => (isLostModalOpen.value = true) });
  }
  // A lost or archived lead comes back as a lead (a converted one is an opportunity already)
  if (isLead.value && r.status !== 'ACTIVE' && canUpdate.value) {
    list.push({ id: 'reopen', label: 'Reopen', icon: 'mdi-refresh', onClick: handleReopen });
  }
  if (canQuote.value) list.push({ id: 'quote', label: 'New quotation', icon: 'mdi-file-document-plus-outline', primary: true, onClick: newQuotation });
  if (isOpportunity.value && canUpdate.value) {
    if (r.status === 'ACTIVE') {
      list.push({ id: 'won', label: 'Mark as won', icon: 'mdi-trophy-outline', onClick: handleMarkWon });
      list.push({ id: 'lost', label: 'Mark as lost', icon: 'mdi-close-circle-outline', danger: true, onClick: () => (isLostModalOpen.value = true) });
    } else {
      list.push({ id: 'reopen', label: 'Reopen', icon: 'mdi-refresh', onClick: handleReopen });
    }
  }
  if (canUpdate.value && r.status === 'ACTIVE') list.push({ id: 'launch-plan', label: 'Launch plan', icon: 'mdi-clipboard-play-outline', secondary: true, onClick: openLaunchPlan });
  if (canUpdate.value) list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: handleEditRecord });
  return list;
});

const RECORD_TONES: Record<string, { label: string; color: string; bg: string }> = {
  ACTIVE: { label: 'Active', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' },
  WON: { label: 'Won', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  LOST: { label: 'Lost', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
  CONVERTED: { label: 'Converted', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  ARCHIVED: { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' },
};
const statusTone = computed(() => {
  const st = record.value?.status;
  if (!st) return null;
  return RECORD_TONES[st] ?? { label: st, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
});
const stageSteps = computed(() => (isOpportunity.value ? crmStore.stages.map((st) => ({ key: st.id, label: st.name })) : []));

const subtitle = computed(() => {
  if (!record.value) return '';
  const who = record.value.contactName || record.value.contact?.name;
  return [isLead.value ? 'Lead' : 'Opportunity', who].filter(Boolean).join(' · ');
});

/** New quotation for this opportunity: opens the form in this tab, customer and opportunity preset. */
const openSalesTab = useTabNavigation('sales');
function newQuotation() {
  const r = record.value!;
  const q = new URLSearchParams({ opportunityId: r.id });
  const name = r.contactName || r.contact?.name || '';
  if (r.contactId) q.set('customerId', r.contactId);
  // Without a linked contact the form looks the customer up by this name (or offers to create it)
  if (name) q.set('customerName', name);
  openSalesTab(`/sales/quotations/new?${q}`, 'New quotation', 'mdi-file-document-plus-outline', 'quotation-new');
}

function handleEditRecord() {
  if (!record.value) return;
  const path = isLead.value ? `/crm/leads/${record.value.id}/edit` : `/crm/opportunities/${record.value.id}/edit`;
  openTab(path, `Edit ${record.value.title}`, isLead.value ? 'mdi-account-edit-outline' : 'mdi-pencil-outline', isLead.value ? 'lead-edit' : 'opportunity-edit', record.value.id);
}

async function loadRecord() {
  if (!recordId.value) return;
  if (crmStore.stages.length === 0) await crmStore.fetchStages();

  if (route.path.includes('/crm/leads')) await crmStore.fetchLeadById(recordId.value);
  else await crmStore.fetchOpportunityById(recordId.value);

  if (record.value) {
    const isLd = record.value.recordType === 'LEAD';
    workspaceStore.updateTabTitle(
      `crm:${isLd ? 'lead-detail' : 'opportunity-detail'}:${record.value.id}`,
      record.value.title,
    );
  }
}

onMounted(loadRecord);
watch(() => route.params.id, loadRecord);

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const formatDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const canMoveStage = computed(() => canUpdate.value && isOpportunity.value && record.value?.status === 'ACTIVE');

async function handleStageClick(stageId: string) {
  if (!canMoveStage.value || stageId === record.value?.stageId) return;
  await crmStore.changeOpportunityStage(record.value!.id, stageId);
  await loadRecord();
}

async function handleMarkWon() {
  if (!record.value) return;
  await crmStore.markOpportunityWon(record.value.id);
  await loadRecord();
}

async function handleReopen() {
  if (!record.value) return;
  await crmStore.reopenOpportunity(record.value.id, isLead.value ? 'leads' : 'opportunities');
  await loadRecord();
}

// Launch an activity plan: schedules the plan's activities on this record
const isPlanOpen = ref(false);
const activityPlans = ref<CrmActivityPlan[]>([]);
const planId = ref<string | null>(null);
const planDate = ref(new Date().toISOString().slice(0, 10));
const planError = ref<string | null>(null);
const isLaunching = ref(false);

async function openLaunchPlan() {
  planError.value = null;
  planId.value = null;
  planDate.value = new Date().toISOString().slice(0, 10);
  isPlanOpen.value = true;
  try {
    activityPlans.value = (await crmApiService.listActivityPlans({ isActive: true, limit: 100 })).data;
  } catch (err) {
    planError.value = err instanceof Error ? err.message : 'Could not load activity plans.';
  }
}

async function launchPlan() {
  if (!record.value || !planId.value) return;
  isLaunching.value = true;
  planError.value = null;
  try {
    await crmApiService.launchActivityPlan(isLead.value ? 'leads' : 'opportunities', record.value.id, { planId: planId.value, date: planDate.value || undefined });
    isPlanOpen.value = false;
    await loadRecord();
  } catch (err) {
    planError.value = err instanceof Error ? err.message : 'Could not launch the activity plan.';
  } finally {
    isLaunching.value = false;
  }
}

const isAutoAssigning = ref(false);
async function handleAutoAssign() {
  if (!record.value) return;
  isAutoAssigning.value = true;
  try {
    await crmApiService.autoAssignSingleLead(record.value.id);
    await loadRecord();
  } catch (err: any) {
    console.error('Failed to auto-assign lead', err);
  } finally {
    isAutoAssigning.value = false;
  }
}

async function toggleActivityComplete(act: CrmActivityDto) {
  const nextStatus = act.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
  await crmStore.updateActivity(act.id, { status: nextStatus });
  await loadRecord();
}

// Activities open on a full page; the record is preset and the page returns here afterwards
function openAddActivity() {
  if (!record.value) return;
  const q = new URLSearchParams({ recordId: record.value.id, recordTitle: record.value.title, from: route.fullPath });
  openTab(`/crm/activities/new?${q}`, 'New activity', 'mdi-plus-box-outline', 'activity-new');
}

function openEditActivity(act: CrmActivityDto) {
  openTab(`/crm/activities/${act.id}/edit?${new URLSearchParams({ from: route.fullPath })}`, act.title, 'mdi-calendar-edit', 'activity-edit', act.id);
}

const openContactsTab = useTabNavigation('contacts');
function openContactDetail(contactId: string) {
  openContactsTab(`/contacts/${contactId}`, record.value?.contactName || 'Contact', 'mdi-account-outline', 'contact-detail', contactId);
}

const OVERDUE_TONE = { label: 'Overdue', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
</script>

<template>
  <div class="wp-page record-page">
    <LoadingState v-if="crmStore.isLoading && !record" :rows="4" :columns="3" />

    <div v-else-if="record">
      <RecordHeader
        :title="record.title"
        :subtitle="subtitle"
        :status="statusTone"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="stageSteps"
        :current-step="record.stageId"
        :steps-clickable="canMoveStage"
        @step="handleStageClick"
      />

      <v-alert v-if="crmStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ crmStore.error }}</v-alert>
      <!-- Won Alert Banner -->
      <v-alert v-if="record.status === 'WON'" type="success" variant="tonal" density="comfortable" class="mb-4">
        <div class="d-flex align-center">
          <v-icon icon="mdi-trophy" class="mr-2" />
          <div>
            <strong>Deal Won!</strong>
            <span v-if="record.dateClosed" class="ml-2 text-caption">Closed on {{ formatDateTime(record.dateClosed) }}</span>
          </div>
        </div>
      </v-alert>

      <!-- Lost Reason Alert Banner -->
      <v-alert v-if="record.status === 'LOST'" type="error" variant="tonal" density="comfortable" class="mb-4">
        <div class="d-flex flex-column">
          <div class="d-flex align-center">
            <v-icon icon="mdi-close-circle" class="mr-2" />
            <strong>Lost Opportunity: {{ record.lostReason || record.lostReasonName || 'Reason unspecified' }}</strong>
          </div>
          <div v-if="record.lostReasonDetail" class="mt-1 text-caption font-italic pl-6">
            "{{ record.lostReasonDetail }}"
          </div>
        </div>
      </v-alert>

      <article class="wp-card record-main-card">
        <section class="wp-doc-section">
            <h2 class="wp-doc-section-title">Value and priority</h2>
            <dl class="wp-facts">
              <div>
                <dt>Expected revenue</dt>
                <dd>{{ formatIdr(record.expectedRevenue) }}</dd>
              </div>
              <div>
                <dt>Probability</dt>
                <dd>
                  {{ record.probability }}%
                  <v-progress-linear :model-value="record.probability" color="primary" height="4" rounded class="mt-1 prob-bar" aria-hidden="true" />
                </dd>
              </div>
              <div v-if="isOpportunity">
                <dt>Expected closing</dt>
                <dd>{{ record.expectedClosingDate ? new Date(record.expectedClosingDate).toLocaleDateString('en-GB', { dateStyle: 'long' }) : 'Not set' }}</dd>
              </div>
              <div>
                <dt>Priority</dt>
                <dd class="d-flex align-center gap-2">
                  <PriorityStars
                    :model-value="record.priorityStars ?? (record.priority === 'HIGH' || record.priority === 'URGENT' ? 3 : record.priority === 'MEDIUM' ? 2 : 1)"
                    readonly
                    size="small"
                  />
                  <ErpStatusChip :status="record.priority" />
                </dd>
              </div>
              <div>
                <dt>Sales Team</dt>
                <dd>{{ (record as any).team?.name || record.teamName || '—' }}</dd>
              </div>
              <div>
                <dt>Tags</dt>
                <dd>
                  <div v-if="record.tags && record.tags.length > 0" class="d-flex flex-wrap gap-1">
                    <v-chip
                      v-for="tag in record.tags"
                      :key="tag.id"
                      size="x-small"
                      variant="flat"
                      :style="tag.colorHex ? { backgroundColor: tag.colorHex + '22', color: tag.colorHex, border: `1px solid ${tag.colorHex}` } : undefined"
                    >
                      {{ tag.name }}
                    </v-chip>
                  </div>
                  <span v-else>—</span>
                </dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{{ record.source || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="wp-doc-section">
            <div class="section-head">
              <h2 class="wp-doc-section-title">Contact</h2>
              <v-btn v-if="record.contactId" variant="text" size="small" prepend-icon="mdi-open-in-new" @click="openContactDetail(record.contactId)">
                Open contact
              </v-btn>
            </div>
            <dl class="wp-facts">
              <div>
                <dt>Contact name</dt>
                <dd>{{ record.contactName || record.contact?.name || 'Not linked' }}</dd>
              </div>
              <div v-if="record.contactTitle">
                <dt>Job position</dt>
                <dd>{{ record.contactTitle }}</dd>
              </div>
              <div>
                <dt>Salesperson</dt>
                <dd>{{ record.owner?.fullName || 'Unassigned' }}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{{ record.email || '—' }}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{{ record.phone || '—' }}</dd>
              </div>
              <div v-if="record.website">
                <dt>Website</dt>
                <dd>
                  <a
                    :href="record.website.startsWith('http') ? record.website : `https://${record.website}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="d-inline-flex align-center gap-1 text-decoration-underline"
                  >
                    {{ record.website }}
                    <v-icon icon="mdi-open-in-new" size="13" />
                  </a>
                </dd>
              </div>
              <div v-if="record.street || record.city || record.province || record.postalCode">
                <dt>Address</dt>
                <dd>
                  <div>{{ [record.street, record.street2].filter(Boolean).join(', ') }}</div>
                  <div>{{ [record.city, record.province, record.postalCode].filter(Boolean).join(', ') }}</div>
                </dd>
              </div>
            </dl>
          </section>

          <section v-if="record.utmCampaignName || record.utmMediumName || record.utmSourceName || record.utmCampaignId || record.utmMediumId || record.utmSourceId" class="wp-doc-section">
            <h2 class="wp-doc-section-title">Marketing & Tracking</h2>
            <dl class="wp-facts">
              <div>
                <dt>Campaign</dt>
                <dd>{{ record.utmCampaignName || (record as any).utmCampaign?.name || '—' }}</dd>
              </div>
              <div>
                <dt>Medium</dt>
                <dd>{{ record.utmMediumName || (record as any).utmMedium?.name || '—' }}</dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{{ record.utmSourceName || (record as any).utmSource?.name || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section v-if="record.description" class="wp-doc-section">
            <h2 class="wp-doc-section-title">Notes</h2>
            <p class="record-notes">{{ record.description }}</p>
          </section>

      </article>

      <!-- Universal Collaboration: Activities & Chatter -->
      <div ref="activitiesEl">
        <RecordChatter
          document-type="CRM_RECORD"
          :document-id="record.id"
          :document-number="record.title"
          class="mt-4"
        />
      </div>
    </div>

    <ConvertLeadModal v-model="isConvertModalOpen" :lead="record" @converted="loadRecord" />
    <OpportunityLostModal v-model="isLostModalOpen" :opportunity="record" @confirmed="loadRecord" />

    <v-dialog v-model="isPlanOpen" max-width="440">
      <v-card class="pa-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-1">Launch activity plan</h3>
        <p class="text-body-2 text-medium-emphasis mb-3">Schedules the plan's activities on this {{ isLead ? 'lead' : 'opportunity' }}.</p>
        <v-alert v-if="planError" type="error" variant="tonal" density="compact" class="mb-3">{{ planError }}</v-alert>
        <v-select v-model="planId" :items="activityPlans" item-title="name" item-value="id" label="Activity plan *" variant="outlined" density="compact" class="mb-3" no-data-text="No active activity plans" />
        <v-text-field v-model="planDate" type="date" label="Plan date" variant="outlined" density="compact" class="mb-3" />
        <div class="d-flex justify-end gap-2">
          <v-btn variant="outlined" :disabled="isLaunching" @click="isPlanOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="isLaunching" :disabled="!planId" @click="launchPlan">Launch plan</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.record-page {
  padding: 20px var(--erp-page-pad);
}

.record-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 16px;
}

.stage-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.stage-step {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  color: var(--erp-text-secondary);
  font-size: var(--erp-fs-table);
  cursor: pointer;
}

.stage-step:hover:not(:disabled):not(.current) {
  background-color: var(--erp-hover);
}

.stage-step:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.stage-step.current {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
  color: var(--erp-text-primary);
  font-weight: 600;
  cursor: default;
}

.stage-step:disabled {
  cursor: default;
}

.record-main-card {
  width: 100%;
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.section-head .wp-doc-section-title {
  margin: 0;
}

.prob-bar {
  max-width: 160px;
}

.record-notes {
  margin: 0;
  white-space: pre-wrap;
  color: var(--erp-text-primary);
}

.meta-facts dd {
  font-size: var(--erp-fs-table);
  font-weight: 400;
}

.record-id {
  overflow-wrap: anywhere;
}
</style>
