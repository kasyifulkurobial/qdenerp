<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ProjectDetailDto, ProjectTaskDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { projectsApi } from '@/features/projects/projects.service';
import { localDayIso } from '@/features/pos/pos.meta';

const route = useRoute();
const open = useTabNavigation('service-projects');
const tabBack = useTabBack();
const project = ref<ProjectDetailDto | null>(null);
const tasks = ref<ProjectTaskDto[]>([]);
const taskId = ref<string | null>(null);
const date = ref(localDayIso());
const hours = ref<number>(1);
const mins = ref<number>(0);
const description = ref('');
const billable = ref(true);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
// One key per entry: a double submit or a retry after a lost response records it once
let key = crypto.randomUUID();

onMounted(async () => {
  try {
    const id = route.params.id as string;
    [project.value, tasks.value] = await Promise.all([projectsApi.getProject(id), projectsApi.getTasks(id)]);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The project could not be loaded';
  } finally {
    loading.value = false;
  }
});

const minutes = computed(() => Math.round((hours.value || 0) * 60 + (mins.value || 0)));
const problem = computed(() => {
  if (minutes.value < 1 || minutes.value > 1440) return 'Duration must be between 1 minute and 24 hours';
  if (description.value.trim().length < 3) return 'Describe the work';
  if (date.value > localDayIso()) return 'The date cannot be in the future';
  return null;
});

async function save() {
  error.value = problem.value;
  if (problem.value || !project.value) return;
  saving.value = true;
  try {
    await projectsApi.logTime(project.value.id, { idempotencyKey: key, taskId: taskId.value, date: date.value, minutes: minutes.value, description: description.value.trim(), billable: billable.value });
    key = crypto.randomUUID();
    open(`/projects/${project.value.id}`, project.value.title, 'mdi-briefcase-outline', 'project', project.value.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The time could not be logged';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Log time" :subtitle="project ? `${project.number}, ${project.title}` : ''">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving || !project" @click="tabBack(() => open(`/projects/${project!.id}`, project!.title, 'mdi-briefcase-outline', 'project', project!.id))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || Boolean(problem)" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="2" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-text-field v-model="date" type="date" label="Date *" :max="localDayIso()" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="hours" type="number" min="0" max="24" label="Hours" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="mins" type="number" min="0" max="59" label="Minutes" density="comfortable" variant="outlined" />
          <v-select v-model="taskId" :items="tasks.map((t) => ({ value: t.id, title: t.title }))" label="Task" clearable density="comfortable" variant="outlined" />
        </div>
        <v-textarea v-model="description" label="Work description *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" />
        <v-checkbox v-model="billable" label="Billable to the customer" density="compact" hide-details color="primary" />
        <p class="wp-hint mt-2">At most 24 hours per day. Entries are submitted for approval; billing is still done manually through invoices.</p>
      </section>
    </template>
  </div>
</template>
