<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProjectDetailDto, ProjectTaskDto, ProjectTaskStatus, TimeEntryDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { projectsApi } from '@/features/projects/projects.service';
import { PRIORITY_LABEL, PROJECT_STATUS, TASK_STATUS, TIME_STATUS, formatMinutes } from '@/features/projects/projects.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('service-projects');
const p = ref<ProjectDetailDto | null>(null);
const tasks = ref<ProjectTaskDto[]>([]);
const entries = ref<TimeEntryDto[]>([]);
const view = ref<ViewMode>('kanban');
const loading = ref(true);
const error = ref<string | null>(null);
const canManage = computed(() => auth.hasPermission('projects.manage'));
const canMove = (t: ProjectTaskDto) => auth.hasPermission('projects.tasks.update') && (canManage.value || t.assigneeId === auth.user?.id);

async function load() {
  loading.value = true;
  try {
    const id = route.params.id as string;
    const [proj, ts, es] = await Promise.all([projectsApi.getProject(id), projectsApi.getTasks(id), projectsApi.getTimeEntries({ projectId: id, limit: 20 })]);
    p.value = proj;
    tasks.value = ts;
    entries.value = es.items;
    workspace.updateTabTitle(`service-projects:project:${proj.id}`, proj.title);
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat proyek';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'project-detail' && load(), { immediate: true });

const columns = (Object.keys(TASK_STATUS) as ProjectTaskStatus[]).map((k) => ({ key: k, label: TASK_STATUS[k].label }));

/** Drag-and-drop and the per-card status menu both persist through the move endpoint (version-checked). */
async function move(t: ProjectTaskDto, status: string, index: number) {
  error.value = null;
  try {
    const updated = await projectsApi.moveTask(t.id, t.version, status as ProjectTaskStatus, index);
    tasks.value = tasks.value.map((x) => (x.id === t.id ? updated : x));
    p.value = await projectsApi.getProject(p.value!.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Tugas gagal dipindahkan';
    tasks.value = await projectsApi.getTasks(p.value!.id);
  }
}

const taskColumns: DataTableColumn[] = [
  { key: 'title', label: 'Tugas' },
  { key: 'assigneeName', label: 'Penerima', width: '170px' },
  { key: 'priority', label: 'Prioritas', width: '110px' },
  { key: 'dueDate', label: 'Tenggat', width: '120px' },
  { key: 'loggedMinutes', label: 'Waktu', width: '100px' },
  { key: 'status', label: 'Status', width: '150px' },
];
const openTask = (t: ProjectTaskDto) => open(`/projects/tasks/${t.id}`, t.title, 'mdi-checkbox-marked-circle-outline', 'task', t.id);

// Milestones: small inline form (name + date), not a modal
const msName = ref('');
const msDate = ref('');
async function addMilestone() {
  if (msName.value.trim().length < 2) return;
  try {
    p.value = await projectsApi.addMilestone(p.value!.id, { name: msName.value.trim(), dueDate: msDate.value || null });
    msName.value = msDate.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menambah milestone';
  }
}
async function toggleMilestone(m: ProjectDetailDto['milestones'][number]) {
  try {
    p.value = await projectsApi.updateMilestone(m.id, { name: m.name, dueDate: m.dueDate, completed: !m.completedAt });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal mengubah milestone';
  }
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  const v = p.value;
  if (!v) return [];
  return [
    { id: `prj-customer-${v.id}`, icon: 'mdi-account-outline', label: 'Pelanggan', count: v.customerName, to: `/contacts/${v.customerId}`, module: 'contacts', permission: 'contacts.read' },
    { id: `prj-so-${v.id}`, icon: 'mdi-cart-outline', label: 'Pesanan Penjualan', count: v.salesOrderNumber ?? 0, disabled: !v.salesOrderId, disabledTooltip: 'Belum ditautkan', to: v.salesOrderId ? `/sales/orders/${v.salesOrderId}` : undefined, module: 'sales', permission: 'sales.read' },
    {
      id: `prj-inv-${v.id}`,
      icon: 'mdi-receipt-text-outline',
      label: 'Faktur',
      count: v.invoiceCount,
      disabled: !v.salesOrderId || !v.invoiceCount,
      disabledTooltip: 'Faktur dibaca dari pesanan penjualan yang ditautkan',
      to: v.salesOrderId ? { path: '/invoicing/customer-invoices', query: { salesOrderId: v.salesOrderId } } : undefined,
      module: 'invoicing',
      permission: 'invoicing.read',
    },
    { id: `prj-tasks-${v.id}`, icon: 'mdi-checkbox-marked-circle-outline', label: 'Tugas', count: `${v.doneTaskCount}/${v.taskCount}`, onClick: () => document.getElementById('prj-tasks')?.scrollIntoView({ behavior: 'smooth' }) },
    { id: `prj-time-${v.id}`, icon: 'mdi-timer-outline', label: 'Timesheet', count: formatMinutes(v.loggedMinutes), onClick: () => open(`/projects/timesheets?projectId=${v.id}`, `Timesheet ${v.number}`, 'mdi-timer-outline', 'timesheets', `projectId=${v.id}`) },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !p" :rows="5" :columns="4" />
    <EmptyState v-else-if="error && !p" icon="mdi-alert-circle-outline" title="Proyek tidak dapat dimuat" :description="error" />
    <template v-else-if="p">
      <PageHeader :title="p.title" :subtitle="[p.number, p.customerName, p.startDate || p.dueDate ? `${formatDate(p.startDate)} – ${formatDate(p.dueDate)}` : null].filter(Boolean).join(', ')">
        <template #actions>
          <v-btn v-if="auth.hasPermission('projects.time.log') && (p.status === 'ACTIVE' || p.status === 'ON_HOLD')" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-timer-plus-outline" @click="open(`/projects/${p.id}/time/new`, 'Catat Waktu', 'mdi-timer-plus-outline', 'time-new', p.id)">Catat waktu</v-btn>
          <v-btn v-if="canManage" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" @click="open(`/projects/${p.id}/edit`, `Edit ${p.number}`, 'mdi-pencil-outline', 'project-edit', p.id)">Ubah</v-btn>
          <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open(`/projects/${p.id}/tasks/new`, 'Tugas Baru', 'mdi-plus-box-outline', 'task-new', p.id)">Tugas</v-btn>
        </template>
      </PageHeader>
      <div class="mb-4"><ToneChip :tone="PROJECT_STATUS[p.status]" /></div>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

      <section class="wp-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="wp-facts mt-4">
          <div><dt>Progres</dt><dd>{{ p.progress }}% ({{ p.doneTaskCount }}/{{ p.taskCount }} tugas)</dd></div>
          <div><dt>Penanggung jawab</dt><dd>{{ p.ownerName ?? '—' }}</dd></div>
          <div><dt>Waktu tercatat</dt><dd>{{ formatMinutes(p.loggedMinutes) }}</dd></div>
          <div><dt>Waktu disetujui</dt><dd>{{ formatMinutes(p.approvedMinutes) }}</dd></div>
        </dl>
        <p v-if="p.description" class="wp-hint mt-3">{{ p.description }}</p>
      </section>

      <section class="wp-card mb-4" aria-label="Milestone">
        <h2 class="wp-section-title">Milestone</h2>
        <p v-if="p.milestones.length === 0" class="wp-hint">Belum ada milestone.</p>
        <div v-for="m in p.milestones" :key="m.id" class="ms">
          <v-checkbox :model-value="Boolean(m.completedAt)" :disabled="!canManage" density="compact" hide-details color="primary" :aria-label="`Milestone ${m.name} selesai`" @update:model-value="toggleMilestone(m)" />
          <span :class="{ done: m.completedAt }">{{ m.name }}</span>
          <span class="wp-muted">{{ formatDate(m.dueDate) }}, {{ m.doneTaskCount }}/{{ m.taskCount }} tugas</span>
        </div>
        <div v-if="canManage" class="wp-toolbar mt-2">
          <v-text-field v-model="msName" label="Milestone baru" density="compact" variant="outlined" hide-details maxlength="200" @keydown.enter="addMilestone" />
          <v-text-field v-model="msDate" type="date" label="Tenggat" density="compact" variant="outlined" hide-details />
          <v-btn variant="outlined" color="primary" class="text-none" @click="addMilestone">Tambah</v-btn>
        </div>
      </section>

      <section id="prj-tasks" class="mb-4" aria-label="Tugas">
        <div class="head-row">
          <h2 class="wp-section-title mb-0">Tugas</h2>
          <ViewSwitcher v-model="view" :available-views="['kanban', 'list']" />
        </div>
        <KanbanBoard v-if="view === 'kanban'" class="mt-3" :columns="columns" :items="tasks" :column-of="(t) => t.status" :can-drop="(t) => canMove(t)" @move="move" @open="openTask">
          <template #card="{ item }">
            <button type="button" class="card-title" @click="openTask(item)">{{ item.title }}</button>
            <div class="wp-muted">{{ item.assigneeName ?? 'Belum ditugaskan' }}, {{ PRIORITY_LABEL[item.priority] }}{{ item.dueDate ? `, ${formatDate(item.dueDate)}` : '' }}</div>
            <select v-if="canMove(item)" class="status-select" :value="item.status" :aria-label="`Status ${item.title}`" @change="move(item, ($event.target as HTMLSelectElement).value, 0)">
              <option v-for="c in columns" :key="c.key" :value="c.key">{{ c.label }}</option>
            </select>
          </template>
        </KanbanBoard>
        <DataTable v-else class="mt-3" :columns="taskColumns" :rows="tasks" hide-pagination empty-icon="mdi-checkbox-marked-circle-outline" empty-title="Belum ada tugas" empty-description="Tambahkan tugas dan tetapkan penerimanya." @row-click="openTask">
          <template #cell:title="{ item }"><span class="wp-strong">{{ item.title }}</span><div v-if="item.milestoneName" class="wp-muted">{{ item.milestoneName }}</div></template>
          <template #cell:assigneeName="{ item }"><span class="wp-muted">{{ item.assigneeName ?? '—' }}</span></template>
          <template #cell:priority="{ item }">{{ PRIORITY_LABEL[item.priority as keyof typeof PRIORITY_LABEL] }}</template>
          <template #cell:dueDate="{ item }">{{ formatDate(item.dueDate) }}</template>
          <template #cell:loggedMinutes="{ item }"><span class="wp-num">{{ formatMinutes(item.loggedMinutes) }}</span></template>
          <template #cell:status="{ item }"><ToneChip :tone="TASK_STATUS[item.status as ProjectTaskStatus]" /></template>
        </DataTable>
      </section>

      <section class="wp-card" aria-label="Waktu terbaru">
        <h2 class="wp-section-title">Waktu terbaru</h2>
        <p v-if="entries.length === 0" class="wp-hint">Belum ada catatan waktu{{ auth.hasPermission('projects.time.approve') ? '' : ' Anda' }}.</p>
        <div v-for="e in entries" :key="e.id" class="entry">
          <span class="wp-strong">{{ formatMinutes(e.minutes) }}</span>
          <span>{{ e.description }}<span class="wp-muted">, {{ e.userName }}, {{ formatDate(e.date) }}{{ e.taskTitle ? `, ${e.taskTitle}` : '' }}{{ e.billable ? '' : ', tidak ditagihkan' }}</span></span>
          <ToneChip :tone="TIME_STATUS[e.status]" />
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.head-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.ms {
  display: flex;
  align-items: center;
  gap: 8px;
  border-top: 1px solid var(--erp-divider);
}

.ms .done {
  text-decoration: line-through;
  color: var(--erp-text-muted);
}

.card-title {
  background: none;
  border: none;
  padding: 0;
  text-align: left;
  font: inherit;
  font-weight: 600;
  color: var(--erp-text-primary);
  cursor: pointer;
}

.card-title:focus-visible,
.status-select:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.status-select {
  width: 100%;
  margin-top: 8px;
  padding: 4px 6px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-size: 12px;
  background-color: var(--erp-surface);
  color: var(--erp-text-primary);
}

.entry {
  display: grid;
  grid-template-columns: 70px 1fr auto;
  gap: 10px;
  align-items: center;
  padding: 8px 0;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
}
</style>
