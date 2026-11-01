<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProjectListItemDto, ProjectStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { projectsApi } from '@/features/projects/projects.service';
import { PROJECT_STATUS } from '@/features/projects/projects.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const open = useTabNavigation('service-projects');
const filter = ref<'all' | ProjectStatus>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);
const customerId = computed(() => (route.query.customerId as string) || undefined);
const list = useRequest(() => projectsApi.getProjects({ status: filter.value === 'all' ? undefined : filter.value, search: search.value.trim() || undefined, customerId: customerId.value, page: page.value, limit: limit.value }));
watch([filter, search], () => (page.value = 1));
watch([filter, search, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [{ id: 'all', label: 'All' }, ...(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((s) => ({ id: s, label: PROJECT_STATUS[s].label }))];
const columns: DataTableColumn[] = [
  { key: 'number', label: 'Number', width: '150px' },
  { key: 'title', label: 'Project' },
  { key: 'customerName', label: 'Customer', width: '200px' },
  { key: 'dueDate', label: 'Due date', width: '120px' },
  { key: 'progress', label: 'Progress', width: '170px' },
  { key: 'status', label: 'Status', width: '130px' },
];
const openProject = (p: ProjectListItemDto) => open(`/projects/${p.id}`, p.title, 'mdi-briefcase-outline', 'project', p.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Projects" subtitle="Service projects per customer with tasks, milestones and timesheets.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('projects.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/projects/new', 'New Project', 'mdi-plus-box-outline', 'project-new')">New project</v-btn>
      </template>
    </PageHeader>
    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append><SearchField v-model="search" placeholder="Search title, number or customer…" /></template>
    </FilterToolbar>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-briefcase-outline"
      empty-title="No projects yet"
      empty-description="Create a project for a customer, then break it down into tasks and milestones."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openProject"
    >
      <template #cell:number="{ item }"><span class="wp-code">{{ item.number }}</span></template>
      <template #cell:title="{ item }"><span class="wp-strong">{{ item.title }}</span><div class="wp-muted">{{ item.ownerName ?? 'no responsible' }}</div></template>
      <template #cell:customerName="{ item }"><span class="wp-muted">{{ item.customerName }}</span></template>
      <template #cell:dueDate="{ item }">{{ formatDate(item.dueDate) }}</template>
      <template #cell:progress="{ item }">
        <div class="bar" role="progressbar" :aria-valuenow="item.progress" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: `${item.progress}%` }" /></div>
        <span class="wp-muted">{{ item.doneTaskCount }}/{{ item.taskCount }} tasks</span>
      </template>
      <template #cell:status="{ item }"><ToneChip :tone="PROJECT_STATUS[item.status as ProjectStatus]" /></template>
    </DataTable>
  </div>
</template>

<style scoped>
.bar {
  height: 6px;
  background-color: var(--erp-disabled-bg);
  border-radius: 3px;
  overflow: hidden;
  margin-bottom: 2px;
}

.bar span {
  display: block;
  height: 100%;
  background-color: var(--erp-action);
}
</style>
