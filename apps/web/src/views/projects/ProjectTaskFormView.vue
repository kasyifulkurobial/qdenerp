<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CompanyUserDto, ProjectDetailDto, ProjectTaskDto, ProjectTaskPriority, ProjectTaskStatus } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { projectsApi } from '@/features/projects/projects.service';
import { PRIORITY_LABEL, TASK_STATUS, formatMinutes } from '@/features/projects/projects.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const open = useTabNavigation('service-projects');
const tabBack = useTabBack();
// /projects/:id/tasks/new (create, :id = project) or /projects/tasks/:id (detail + edit, :id = task)
const taskId = computed(() => (route.name === 'project-task' ? (route.params.id as string) : undefined));
const existing = ref<ProjectTaskDto | null>(null);
const project = ref<ProjectDetailDto | null>(null);
const users = ref<CompanyUserDto[]>([]);
const title = ref('');
const description = ref('');
const status = ref<ProjectTaskStatus>('TODO');
const priority = ref<ProjectTaskPriority>('MEDIUM');
const assigneeId = ref<string | null>(null);
const milestoneId = ref<string | null>(null);
const dueDate = ref('');
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const canEdit = computed(() => (taskId.value ? auth.hasPermission('projects.tasks.update') : auth.hasPermission('projects.manage')));

onMounted(async () => {
  try {
    users.value = await projectsApi.getUsers();
    if (taskId.value) {
      const t = await projectsApi.getTask(taskId.value);
      existing.value = t;
      project.value = await projectsApi.getProject(t.projectId);
      title.value = t.title;
      description.value = t.description ?? '';
      status.value = t.status;
      priority.value = t.priority;
      assigneeId.value = t.assigneeId;
      milestoneId.value = t.milestoneId;
      dueDate.value = t.dueDate ?? '';
    } else {
      project.value = await projectsApi.getProject(route.params.id as string);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The task could not be loaded';
  } finally {
    loading.value = false;
  }
});

async function save() {
  error.value = null;
  if (title.value.trim().length < 2) {
    error.value = 'Enter a task title';
    return;
  }
  saving.value = true;
  const payload = { title: title.value.trim(), description: description.value.trim() || null, status: status.value, priority: priority.value, assigneeId: assigneeId.value, milestoneId: milestoneId.value, dueDate: dueDate.value || null, version: existing.value?.version };
  try {
    if (existing.value) existing.value = await projectsApi.updateTask(existing.value.id, payload);
    else await projectsApi.createTask(project.value!.id, payload);
    open(`/projects/${project.value!.id}`, project.value!.title, 'mdi-briefcase-outline', 'project', project.value!.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The task could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? existing.title : 'New task'" :subtitle="project ? `${project.number}, ${project.title}${existing ? `, ${formatMinutes(existing.loggedMinutes)} logged` : ''}` : ''">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => (project ? open(`/projects/${project.id}`, project.title, 'mdi-briefcase-outline', 'project', project.id) : router.push('/projects')))">{{ canEdit ? 'Discard' : 'Back' }}</v-btn>
        <v-btn v-if="canEdit" color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-text-field v-model="title" label="Title *" density="comfortable" variant="outlined" maxlength="200" :disabled="!canEdit" />
          <v-select v-model="status" :items="(Object.keys(TASK_STATUS) as ProjectTaskStatus[]).map((s) => ({ value: s, title: TASK_STATUS[s].label }))" label="Status" density="comfortable" variant="outlined" :disabled="!canEdit" />
          <v-select v-model="priority" :items="(Object.keys(PRIORITY_LABEL) as ProjectTaskPriority[]).map((s) => ({ value: s, title: PRIORITY_LABEL[s] }))" label="Priority" density="comfortable" variant="outlined" :disabled="!canEdit" />
          <v-select v-model="assigneeId" :items="users.map((u) => ({ value: u.id, title: u.fullName }))" label="Assignee" clearable density="comfortable" variant="outlined" :disabled="!canEdit" />
          <v-select v-model="milestoneId" :items="(project?.milestones ?? []).map((m) => ({ value: m.id, title: m.name }))" label="Milestone" clearable density="comfortable" variant="outlined" :disabled="!canEdit" />
          <AppDatePicker v-model="dueDate" label="Due date" :disabled="!canEdit" />
        </div>
        <v-textarea v-model="description" label="Description" rows="4" auto-grow density="comfortable" variant="outlined" maxlength="5000" :disabled="!canEdit" />
      </section>
    </template>
  </div>
</template>
