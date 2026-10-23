<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ProjectDetailDto, ProjectTaskDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { projectsApi } from '@/features/projects/projects.service';
import { localDayIso } from '@/features/pos/pos.meta';

const route = useRoute();
const open = useTabNavigation('service-projects');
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
    error.value = err instanceof Error ? err.message : 'Gagal memuat proyek';
  } finally {
    loading.value = false;
  }
});

const minutes = computed(() => Math.round((hours.value || 0) * 60 + (mins.value || 0)));
const problem = computed(() => {
  if (minutes.value < 1 || minutes.value > 1440) return 'Durasi 1 menit sampai 24 jam';
  if (description.value.trim().length < 3) return 'Isi keterangan pekerjaan';
  if (date.value > localDayIso()) return 'Tanggal tidak boleh di masa depan';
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
    error.value = err instanceof Error ? err.message : 'Gagal mencatat waktu';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Catat Waktu" :subtitle="project ? `${project.number}, ${project.title}` : ''">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving || !project" @click="open(`/projects/${project!.id}`, project!.title, 'mdi-briefcase-outline', 'project', project!.id)">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || Boolean(problem)" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="2" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-text-field v-model="date" type="date" label="Tanggal *" :max="localDayIso()" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="hours" type="number" min="0" max="24" label="Jam" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="mins" type="number" min="0" max="59" label="Menit" density="comfortable" variant="outlined" />
          <v-select v-model="taskId" :items="tasks.map((t) => ({ value: t.id, title: t.title }))" label="Tugas" clearable density="comfortable" variant="outlined" />
        </div>
        <v-textarea v-model="description" label="Keterangan pekerjaan *" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="500" />
        <v-checkbox v-model="billable" label="Dapat ditagihkan ke pelanggan" density="compact" hide-details color="primary" />
        <p class="wp-hint mt-2">Total per hari maksimal 24 jam. Catatan diajukan untuk disetujui; penagihan tetap dibuat manual melalui faktur.</p>
      </section>
    </template>
  </div>
</template>
