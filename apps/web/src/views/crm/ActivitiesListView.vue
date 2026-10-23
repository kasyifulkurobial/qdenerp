<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import type { ActivityQueryParams } from '@/features/crm/api/crm.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');

type ActivityFilterPreset = 'all_pending' | 'overdue' | 'completed' | 'all';
const activePreset = ref<ActivityFilterPreset>('all_pending');
const filterOptions: FilterOption[] = [
  { id: 'all_pending', label: 'Perlu ditindaklanjuti' },
  { id: 'overdue', label: 'Terlewat' },
  { id: 'completed', label: 'Selesai' },
  { id: 'all', label: 'Semua' },
];

const TYPES: Record<string, { title: string; icon: string }> = {
  CALL: { title: 'Panggilan telepon', icon: 'mdi-phone-outline' },
  EMAIL: { title: 'Email', icon: 'mdi-email-outline' },
  MEETING: { title: 'Pertemuan', icon: 'mdi-account-group-outline' },
  TODO: { title: 'Tugas', icon: 'mdi-checkbox-marked-circle-outline' },
};
const TYPE_ITEMS = Object.entries(TYPES).map(([value, t]) => ({ value, title: t.title }));

const selectedType = ref<string | null>(null);
const currentPage = ref(1);
const pageSize = ref(20);

const canManage = computed(() => authStore.hasPermission('crm.activities.manage') || authStore.hasPermission('crm.create'));

const columns: DataTableColumn[] = [
  { key: 'done', label: 'Selesai', width: '72px' },
  { key: 'title', label: 'Aktivitas' },
  { key: 'type', label: 'Jenis', width: '170px' },
  { key: 'crmRecordTitle', label: 'Terkait dengan', width: '220px' },
  { key: 'dueAt', label: 'Tenggat', width: '170px' },
  { key: 'status', label: 'Status', width: '110px' },
];

function buildQueryParams() {
  const params: ActivityQueryParams = {
    type: selectedType.value || undefined,
    page: currentPage.value,
    limit: pageSize.value,
  };
  if (activePreset.value === 'all_pending') params.status = 'PENDING';
  else if (activePreset.value === 'overdue') params.isOverdue = true;
  else if (activePreset.value === 'completed') params.status = 'COMPLETED';
  return params;
}

async function loadData() {
  await crmStore.fetchActivities(buildQueryParams());
}

onMounted(loadData);

watch([activePreset, selectedType], () => {
  currentPage.value = 1;
  loadData();
});

function handlePageChange(page: number) {
  currentPage.value = page;
  loadData();
}

function handleLimitChange(limit: number) {
  pageSize.value = limit;
  currentPage.value = 1;
  loadData();
}

// Activities are created and edited on a full page (the related lead/opportunity is chosen there)
function openNew() {
  open('/crm/activities/new', 'Aktivitas baru', 'mdi-plus-box-outline', 'activity-new');
}

function openEdit(act: CrmActivityDto) {
  open(`/crm/activities/${act.id}/edit`, act.title, 'mdi-calendar-edit', 'activity-edit', act.id);
}

async function toggleComplete(act: CrmActivityDto) {
  const nextStatus = act.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
  await crmStore.updateActivity(act.id, { status: nextStatus });
  loadData();
}

function openRecord(act: CrmActivityDto) {
  const isLead = act.crmRecordType === 'LEAD';
  const path = isLead ? `/crm/leads/${act.crmRecordId}` : `/crm/opportunities/${act.crmRecordId}`;
  const title = `${isLead ? 'Prospek' : 'Peluang'}: ${act.crmRecordTitle || 'Detail'}`;
  open(path, title, isLead ? 'mdi-account-filter-outline' : 'mdi-handshake-outline', isLead ? 'lead-detail' : 'opportunity-detail', act.crmRecordId);
}

function onRowClick(act: CrmActivityDto) {
  if (canManage.value) openEdit(act);
  else openRecord(act);
}

const OVERDUE_TONE = { label: 'Terlewat', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

const formatDue = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader title="Aktivitas" subtitle="Panggilan, email, pertemuan, dan tugas tindak lanjut untuk prospek dan peluang.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">Aktivitas baru</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4">
      <template #append>
        <div class="wp-toolbar">
          <v-select v-model="selectedType" :items="TYPE_ITEMS" label="Jenis" density="compact" hide-details clearable />
        </div>
      </template>
    </FilterToolbar>

    <DataTable
      :columns="columns"
      :rows="crmStore.activities"
      :total="crmStore.activitiesMeta.total"
      :page="crmStore.activitiesMeta.page"
      :limit="crmStore.activitiesMeta.limit"
      :loading="crmStore.isLoading"
      empty-icon="mdi-calendar-check-outline"
      :empty-title="activePreset === 'all_pending' ? 'Tidak ada tindak lanjut tertunda' : 'Tidak ada aktivitas'"
      empty-description="Aktivitas yang sesuai filter akan tampil di sini."
      :empty-action-label="canManage && activePreset !== 'completed' ? 'Aktivitas baru' : undefined"
      @empty-action="openNew"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @row-click="onRowClick"
    >
      <template #cell:done="{ item }">
        <span @click.stop @keydown.stop>
          <v-checkbox-btn
            :model-value="item.status === 'COMPLETED'"
            density="compact"
            :aria-label="item.status === 'COMPLETED' ? `Tandai belum selesai: ${item.title}` : `Tandai selesai: ${item.title}`"
            @update:model-value="toggleComplete(item)"
          />
        </span>
      </template>
      <template #cell:title="{ item }">
        <div class="wp-strong" :class="{ 'is-done': item.status === 'COMPLETED' }">{{ item.title }}</div>
        <div v-if="item.description" class="wp-muted act-desc">{{ item.description }}</div>
        <div v-if="item.assignedToName" class="wp-muted">Ditugaskan ke {{ item.assignedToName }}</div>
      </template>
      <template #cell:type="{ item }">
        <span class="act-type">
          <v-icon :icon="TYPES[item.type]?.icon ?? 'mdi-calendar-outline'" size="16" />
          {{ TYPES[item.type]?.title ?? item.type }}
        </span>
      </template>
      <template #cell:crmRecordTitle="{ item }">
        <button type="button" class="act-link" @click.stop="openRecord(item)" @keydown.stop>
          {{ item.crmRecordType === 'LEAD' ? 'Prospek' : 'Peluang' }}: {{ item.crmRecordTitle || 'Buka catatan' }}
        </button>
      </template>
      <template #cell:dueAt="{ item }">
        <span class="wp-num" :class="{ 'wp-negative': item.isOverdue }">{{ formatDue(item.dueAt) }}</span>
        <div v-if="item.completedAt" class="wp-muted wp-num">Selesai {{ formatDue(item.completedAt) }}</div>
      </template>
      <template #cell:status="{ item }">
        <ToneChip v-if="item.isOverdue && item.status === 'PENDING'" :tone="OVERDUE_TONE" />
        <ErpStatusChip v-else :status="item.status" :label="item.status === 'PENDING' ? 'Terjadwal' : undefined" />
      </template>

      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Ubah aktivitas" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Ubah aktivitas" @click="openEdit(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.crm-page {
  padding: 20px var(--erp-page-pad);
}

.is-done {
  color: var(--erp-text-secondary);
  text-decoration: line-through;
}

.act-desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.act-type {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--erp-text-secondary);
}

.act-link {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--erp-link);
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.act-link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}
</style>
