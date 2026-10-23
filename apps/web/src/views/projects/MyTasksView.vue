<script setup lang="ts">
import { onMounted } from 'vue';
import type { ProjectTaskDto, ProjectTaskStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { projectsApi } from '@/features/projects/projects.service';
import { PRIORITY_LABEL, TASK_STATUS } from '@/features/projects/projects.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const open = useTabNavigation('service-projects');
const list = useRequest(() => projectsApi.getMyTasks());
onMounted(() => list.run());
const columns: DataTableColumn[] = [
  { key: 'title', label: 'Tugas' },
  { key: 'priority', label: 'Prioritas', width: '120px' },
  { key: 'dueDate', label: 'Tenggat', width: '130px' },
  { key: 'status', label: 'Status', width: '160px' },
];
const openTask = (t: ProjectTaskDto) => open(`/projects/tasks/${t.id}`, t.title, 'mdi-checkbox-marked-circle-outline', 'task', t.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Tugas Saya" subtitle="Tugas yang ditugaskan kepada Anda di semua proyek perusahaan aktif." />
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination empty-icon="mdi-checkbox-marked-circle-outline" empty-title="Tidak ada tugas" empty-description="Tugas muncul setelah pengelola proyek menugaskannya kepada Anda." @row-click="openTask">
      <template #cell:title="{ item }"><span class="wp-strong">{{ item.title }}</span><div v-if="item.milestoneName" class="wp-muted">{{ item.milestoneName }}</div></template>
      <template #cell:priority="{ item }">{{ PRIORITY_LABEL[item.priority as keyof typeof PRIORITY_LABEL] }}</template>
      <template #cell:dueDate="{ item }">{{ formatDate(item.dueDate) }}</template>
      <template #cell:status="{ item }"><ToneChip :tone="TASK_STATUS[item.status as ProjectTaskStatus]" /></template>
    </DataTable>
  </div>
</template>
