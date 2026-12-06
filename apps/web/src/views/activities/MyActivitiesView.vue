<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import { collaborationApi } from '@/features/collaboration/api';
import { useWorkspaceStore } from '@/stores/workspace';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ActivityScheduleModal from '@/components/common/ActivityScheduleModal.vue';
import ActivityMarkDoneModal from '@/components/common/ActivityMarkDoneModal.vue';
import type { RecordActivityDto, ActivitySummaryDto, ActivityTypeDto } from '@nusa-erp/core-manifest';

const router = useRouter();
const route = useRoute();
const switchMode = useViewModeSwitch();
const workspace = useWorkspaceStore();

const loading = ref(false);
const activities = ref<RecordActivityDto[]>([]);
const summary = ref<ActivitySummaryDto | null>(null);

type ActivityFilterPreset = 'planned' | 'overdue' | 'today' | 'future' | 'done' | 'all';
const activePreset = ref<ActivityFilterPreset>('planned');
const myOnly = ref(true);
const selectedDocType = ref<string | null>(null);
const searchQuery = ref('');

// Modals
const scheduleModalOpen = ref(false);
const markDoneModalOpen = ref(false);
const selectedActivity = ref<RecordActivityDto | null>(null);

const DOC_TYPES = [
  { value: null, title: 'All Documents' },
  { value: 'CRM_RECORD', title: 'CRM Opportunities' },
  { value: 'SALES_ORDER', title: 'Sales Orders / Quotations' },
  { value: 'INVOICE', title: 'Invoices & Bills' },
  { value: 'PURCHASE_ORDER', title: 'Purchase Orders' },
  { value: 'CONTACT', title: 'Contacts' },
];

const filterOptions = computed<FilterOption[]>(() => [
  { id: 'planned', label: `Planned (${summary.value?.totalPending ?? 0})` },
  { id: 'overdue', label: `Overdue (${summary.value?.overdue ?? 0})` },
  { id: 'today', label: `Today (${summary.value?.today ?? 0})` },
  { id: 'future', label: `Upcoming (${summary.value?.future ?? 0})` },
  { id: 'done', label: 'Done' },
  { id: 'all', label: 'All' },
]);

const columns: DataTableColumn[] = [
  { key: 'urgency', label: 'Status', width: '110px' },
  { key: 'activityType', label: 'Type', width: '150px' },
  { key: 'summary', label: 'Summary' },
  { key: 'document', label: 'Document', width: '220px' },
  { key: 'dueDate', label: 'Due Date', width: '130px' },
  { key: 'assignedTo', label: 'Assigned To', width: '150px' },
];

async function loadData() {
  loading.value = true;
  try {
    const [acts, sum] = await Promise.all([
      collaborationApi.listActivities({
        myOnly: myOnly.value,
        documentType: selectedDocType.value || undefined,
        status: activePreset.value === 'done' ? 'DONE' : activePreset.value === 'planned' ? 'PLANNED' : undefined,
      }),
      collaborationApi.getActivitySummary(myOnly.value),
    ]);

    activities.value = acts;
    summary.value = sum;
  } catch (err: any) {
    console.error('Failed to load activities', err);
  } finally {
    loading.value = false;
  }
}

const filteredActivities = computed(() => {
  let list = activities.value;

  // Preset filter
  if (activePreset.value === 'overdue') {
    list = list.filter((a) => a.status === 'PLANNED' && a.urgency === 'OVERDUE');
  } else if (activePreset.value === 'today') {
    list = list.filter((a) => a.status === 'PLANNED' && a.urgency === 'TODAY');
  } else if (activePreset.value === 'future') {
    list = list.filter((a) => a.status === 'PLANNED' && a.urgency === 'PLANNED');
  } else if (activePreset.value === 'planned') {
    list = list.filter((a) => a.status === 'PLANNED');
  } else if (activePreset.value === 'done') {
    list = list.filter((a) => a.status === 'DONE');
  }

  // Search filter
  const q = searchQuery.value.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (a) =>
        a.summary.toLowerCase().includes(q) ||
        (a.note && a.note.toLowerCase().includes(q)) ||
        (a.documentNumber && a.documentNumber.toLowerCase().includes(q)) ||
        a.activityTypeName.toLowerCase().includes(q),
    );
  }

  return list;
});

// View mode lives in the query (?view=kanban) and switches inside the active tab.
const viewMode = computed<ViewMode>(() => (route.query.view === 'kanban' ? 'kanban' : 'list'));
function onViewChange(mode: ViewMode) {
  const query = { ...route.query } as Record<string, string>;
  if (mode === 'kanban') query.view = 'kanban';
  else delete query.view;
  const qs = new URLSearchParams(query).toString();
  switchMode(qs ? `${route.path}?${qs}` : route.path);
}

// Kanban groups use the same urgency classification as the list status column.
const kanbanColumns = computed(() => {
  const cols = [
    { key: 'OVERDUE', label: 'Overdue', tone: 'var(--erp-status-error)' },
    { key: 'TODAY', label: 'Today', tone: 'var(--erp-status-warning)' },
    { key: 'PLANNED', label: 'Planned' },
  ];
  if (filteredActivities.value.some((a) => a.status !== 'PLANNED')) cols.push({ key: 'DONE', label: 'Done / cancelled' });
  return cols;
});
const columnOf = (a: RecordActivityDto) => (a.status === 'PLANNED' ? a.urgency : 'DONE');

function openMarkDone(act: RecordActivityDto) {
  selectedActivity.value = act;
  markDoneModalOpen.value = true;
}

function handleDoneAndNext(nextType: ActivityTypeDto) {
  loadData();
}

async function handleCancel(act: RecordActivityDto) {
  if (!confirm(`Cancel activity "${act.summary}"?`)) return;
  try {
    await collaborationApi.cancelActivity(act.id);
    await loadData();
  } catch (err: any) {
    alert(err.message || 'Failed to cancel activity');
  }
}

function openDocument(act: RecordActivityDto) {
  let path = '';
  let moduleId = 'workspace';
  let title = act.documentNumber || 'Document';

  if (act.documentType === 'CRM_RECORD') {
    path = `/crm/opportunities/${act.documentId}`;
    moduleId = 'crm';
    title = act.documentNumber || 'CRM Opportunity';
  } else if (act.documentType === 'SALES_ORDER') {
    path = `/sales/orders/${act.documentId}`;
    moduleId = 'sales';
    title = act.documentNumber || 'Sales Order';
  } else if (act.documentType === 'INVOICE') {
    path = `/invoicing/invoices/${act.documentId}`;
    moduleId = 'invoicing';
    title = act.documentNumber || 'Invoice';
  } else if (act.documentType === 'PURCHASE_ORDER') {
    path = `/purchase/orders/${act.documentId}`;
    moduleId = 'purchase';
    title = act.documentNumber || 'Purchase Order';
  } else if (act.documentType === 'CONTACT') {
    path = `/contacts/${act.documentId}`;
    moduleId = 'contacts';
    title = act.documentNumber || 'Contact';
  }

  if (path) {
    workspace.openTab({
      moduleId,
      viewId: `doc-${act.documentId}`,
      title,
      icon: 'mdi-file-document-outline',
      path,
      closable: true,
    });
    router.push(path);
  }
}

function getDocumentTypeLabel(type: string): string {
  if (type === 'CRM_RECORD') return 'CRM Opportunity';
  if (type === 'SALES_ORDER') return 'Sales Order';
  if (type === 'INVOICE') return 'Invoice';
  if (type === 'PURCHASE_ORDER') return 'Purchase Order';
  if (type === 'CONTACT') return 'Contact';
  return type;
}

watch([activePreset, myOnly, selectedDocType], () => {
  loadData();
});

onMounted(() => {
  loadData();
});
</script>

<template>
  <div class="my-activities-view">
    <PageHeader
      title="My Activities"
      subtitle="Universal activity tracker and follow-up schedules across all business records"
    >
      <template #actions>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="schedule-btn"
          @click="scheduleModalOpen = true"
        >
          Schedule Activity
        </v-btn>
      </template>
    </PageHeader>

    <div class="activities-toolbar">
      <!-- Preset Filter Tabs -->
      <FilterToolbar
        :model-value="activePreset"
        :options="filterOptions"
        @update:model-value="activePreset = $event as ActivityFilterPreset"
      />

      <div class="filter-controls-row">
        <!-- Document Type Dropdown -->
        <v-select
          v-model="selectedDocType"
          :items="DOC_TYPES"
          item-title="title"
          item-value="value"
          variant="outlined"
          density="compact"
          hide-details
          class="doc-type-select"
        />

        <!-- Scope Toggle: My Activities vs All Activities -->
        <v-btn-toggle
          v-model="myOnly"
          mandatory
          density="compact"
          color="primary"
          variant="outlined"
          class="scope-toggle"
        >
          <v-btn :value="true" class="scope-btn">My Activities</v-btn>
          <v-btn :value="false" class="scope-btn">All Team</v-btn>
        </v-btn-toggle>

        <ViewSwitcher class="view-switch" :model-value="viewMode" :available-views="['list', 'kanban']" @update:model-value="onViewChange" />

        <!-- Search Field -->
        <v-text-field
          v-model="searchQuery"
          prepend-inner-icon="mdi-magnify"
          placeholder="Search activities..."
          variant="outlined"
          density="compact"
          hide-details
          clearable
          class="search-input"
        />
      </div>
    </div>

    <KanbanBoard
      v-if="viewMode === 'kanban'"
      :columns="kanbanColumns"
      :items="filteredActivities"
      :column-of="columnOf"
      disabled
      class="activities-kanban"
      :aria-busy="loading"
    >
      <template #card="{ item }">
        <div class="k-card">
          <div class="k-head">
            <v-icon :icon="item.activityTypeIcon" size="16" class="k-icon" />
            <span class="type-name k-type">{{ item.activityTypeName }}</span>
            <v-spacer />
            <span
              class="due-date-text"
              :class="{ overdue: item.status === 'PLANNED' && item.urgency === 'OVERDUE', today: item.status === 'PLANNED' && item.urgency === 'TODAY' }"
            >{{ item.dueDate }}</span>
          </div>
          <div class="summary-title k-summary" :title="item.summary">{{ item.summary }}</div>
          <div v-if="item.feedback" class="feedback-text k-clamp" :title="item.feedback">Outcome: {{ item.feedback }}</div>
          <div v-else-if="item.note" class="note-text k-clamp" :title="item.note">{{ item.note }}</div>
          <button type="button" class="doc-link-btn k-doc" title="Open document in workspace tab" @click.stop="openDocument(item)">
            <span class="doc-badge">{{ getDocumentTypeLabel(item.documentType) }}</span>
            <span class="doc-num k-doc-num">{{ item.documentNumber || 'View Record' }}</span>
            <v-icon icon="mdi-arrow-top-right" size="14" />
          </button>
          <div class="k-foot">
            <span class="assignee-text k-assignee" :title="item.assignedToName">
              <v-icon icon="mdi-account-outline" size="14" class="mr-1" />{{ item.assignedToName }}
            </span>
            <div v-if="item.status === 'PLANNED'" class="actions-cell">
              <v-btn size="x-small" variant="flat" color="primary" class="action-done-btn mr-1" title="Mark Done" aria-label="Mark done" @click.stop="openMarkDone(item)">
                <v-icon icon="mdi-check" size="14" />
              </v-btn>
              <v-btn size="x-small" variant="text" color="error" icon="mdi-close" title="Cancel Activity" aria-label="Cancel activity" @click.stop="handleCancel(item)" />
            </div>
            <ErpStatusChip v-else :status="item.status" />
          </div>
        </div>
      </template>
    </KanbanBoard>

    <!-- Data Table -->
    <DataTable
      v-else
      :columns="columns"
      :rows="filteredActivities"
      :loading="loading"
      :clickable-rows="false"
      item-key="id"
      class="activities-table"
    >
      <!-- Urgency / Status Column -->
      <template #cell:urgency="{ item }">
        <span
          class="urgency-chip"
          :class="{
            overdue: item.status === 'PLANNED' && item.urgency === 'OVERDUE',
            today: item.status === 'PLANNED' && item.urgency === 'TODAY',
            planned: item.status === 'PLANNED' && item.urgency === 'PLANNED',
            done: item.status === 'DONE',
            cancelled: item.status === 'CANCELLED',
          }"
        >
          <v-icon
            :icon="
              item.status === 'DONE'
                ? 'mdi-check-circle'
                : item.urgency === 'OVERDUE'
                ? 'mdi-alert-circle'
                : item.urgency === 'TODAY'
                ? 'mdi-clock-alert'
                : 'mdi-calendar-check'
            "
            size="12"
            class="mr-1"
          />
          {{ item.status === 'DONE' ? 'Done' : item.urgency }}
        </span>
      </template>

      <!-- Activity Type -->
      <template #cell:activityType="{ item }">
        <div class="type-cell">
          <v-icon :icon="item.activityTypeIcon" size="16" class="mr-2" color="var(--erp-link)" />
          <span class="type-name">{{ item.activityTypeName }}</span>
        </div>
      </template>

      <!-- Summary & Notes -->
      <template #cell:summary="{ item }">
        <div class="summary-cell">
          <div class="summary-title">{{ item.summary }}</div>
          <div v-if="item.feedback" class="feedback-text">
            <v-icon icon="mdi-comment-check-outline" size="12" class="mr-1" color="var(--erp-status-success)" />
            Outcome: {{ item.feedback }}
          </div>
          <div v-else-if="item.note" class="note-text text-truncate">
            {{ item.note }}
          </div>
        </div>
      </template>

      <!-- Document Link -->
      <template #cell:document="{ item }">
        <button
          type="button"
          class="doc-link-btn"
          title="Open document in workspace tab"
          @click="openDocument(item)"
        >
          <span class="doc-badge">{{ getDocumentTypeLabel(item.documentType) }}</span>
          <span class="doc-num">{{ item.documentNumber || 'View Record' }}</span>
          <v-icon icon="mdi-arrow-top-right" size="14" class="ml-1" />
        </button>
      </template>

      <!-- Due Date -->
      <template #cell:dueDate="{ item }">
        <span
          class="due-date-text"
          :class="{
            overdue: item.status === 'PLANNED' && item.urgency === 'OVERDUE',
            today: item.status === 'PLANNED' && item.urgency === 'TODAY',
          }"
        >
          {{ item.dueDate }}
        </span>
      </template>

      <!-- Assigned To -->
      <template #cell:assignedTo="{ item }">
        <span class="assignee-text">{{ item.assignedToName }}</span>
      </template>

      <!-- Actions -->
      <template #actions="{ item }">
        <div class="actions-cell">
          <template v-if="item.status === 'PLANNED'">
            <v-btn
              size="x-small"
              variant="flat"
              color="primary"
              class="action-done-btn mr-1"
              title="Mark Done"
              @click="openMarkDone(item)"
            >
              <v-icon icon="mdi-check" size="14" />
            </v-btn>
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              icon="mdi-close"
              title="Cancel Activity"
              @click="handleCancel(item)"
            />
          </template>
          <span v-else class="text-caption text-disabled">—</span>
        </div>
      </template>
    </DataTable>

    <!-- Modals -->
    <ActivityScheduleModal
      v-model="scheduleModalOpen"
      document-type="CRM_RECORD"
      document-id="general"
      document-number="General Schedule"
      @scheduled="loadData"
    />

    <ActivityMarkDoneModal
      v-model="markDoneModalOpen"
      :activity="selectedActivity"
      @done="loadData"
      @done-and-next="handleDoneAndNext"
    />
  </div>
</template>

<style scoped>
.my-activities-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
}

.schedule-btn {
  border-radius: var(--erp-radius-md, 8px);
  font-weight: 600;
  text-transform: none !important;
}

.activities-toolbar {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.filter-controls-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.doc-type-select {
  max-width: 240px;
}

.scope-toggle {
  height: 40px;
  border-radius: var(--erp-radius-md, 8px);
  border-color: var(--erp-border-strong);
}

.scope-btn {
  text-transform: none !important;
  font-weight: 600;
  font-size: 13px;
}

.search-input {
  max-width: 280px;
}

/* TABLE CELLS */
.urgency-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 700;
}

.urgency-chip.overdue {
  background-color: var(--erp-status-error-bg);
  color: var(--erp-status-error);
}

.urgency-chip.today {
  background-color: var(--erp-status-warning-bg);
  color: var(--erp-status-warning);
}

.urgency-chip.planned {
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}

.urgency-chip.done {
  background-color: var(--erp-status-success-bg);
  color: var(--erp-status-success);
}

.urgency-chip.cancelled {
  background-color: var(--erp-disabled-bg);
  color: var(--erp-text-secondary);
}

.type-cell {
  display: flex;
  align-items: center;
}

.type-name {
  font-weight: 600;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.summary-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.summary-title {
  font-weight: 600;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.note-text {
  font-size: 12px;
  color: var(--erp-text-secondary);
  max-width: 320px;
}

.feedback-text {
  font-size: 12px;
  color: var(--erp-status-success);
  font-style: italic;
}

.doc-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  color: var(--erp-link);
  transition: all 0.15s ease;
}

.doc-link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.doc-link-btn:hover {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-border-strong);
}

.doc-badge {
  font-size: 10px;
  font-weight: 700;
  color: var(--erp-text-secondary);
  text-transform: uppercase;
}

.doc-num {
  font-weight: 600;
  color: var(--erp-text-primary);
}

.due-date-text {
  font-size: 12px;
  font-weight: 500;
  color: var(--erp-text-secondary);
}

.due-date-text.overdue {
  color: var(--erp-status-error);
  font-weight: 700;
}

.due-date-text.today {
  color: var(--erp-status-warning);
  font-weight: 700;
}

.assignee-text {
  font-size: 13px;
  color: var(--erp-text-primary);
}

.actions-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.k-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.k-head,
.k-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.k-icon {
  color: var(--erp-link);
  flex: 0 0 auto;
}
.k-type,
.k-assignee,
.k-doc-num {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.k-summary,
.k-clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.k-doc {
  align-self: flex-start;
  max-width: 100%;
}
.k-foot {
  justify-content: space-between;
}
.k-assignee {
  display: inline-flex;
  align-items: center;
}

.action-done-btn {
  border-radius: 4px;
}
</style>
