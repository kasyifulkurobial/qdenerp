<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { TimeEntryDto, TimeEntryStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { projectsApi } from '@/features/projects/projects.service';
import { TIME_STATUS, formatMinutes } from '@/features/projects/projects.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const canApprove = computed(() => auth.hasPermission('projects.time.approve'));
const filter = ref<'all' | TimeEntryStatus | 'mine'>(canApprove.value ? 'SUBMITTED' : 'mine');
const page = ref(1);
const limit = ref(50);
const projectId = computed(() => (route.query.projectId as string) || undefined);
const error = ref<string | null>(null);

const list = useRequest(() =>
  projectsApi.getTimeEntries({
    projectId: projectId.value,
    user: filter.value === 'mine' ? 'me' : undefined,
    status: filter.value !== 'all' && filter.value !== 'mine' ? filter.value : undefined,
    page: page.value,
    limit: limit.value,
  }),
);
watch(filter, () => (page.value = 1));
watch([filter, page, limit], () => list.run(), { immediate: true });

const filters = computed<FilterOption[]>(() => [
  { id: 'mine', label: 'Milik saya' },
  ...(canApprove.value ? [{ id: 'SUBMITTED', label: 'Perlu persetujuan' }, { id: 'APPROVED', label: 'Disetujui' }, { id: 'REJECTED', label: 'Ditolak' }, { id: 'all', label: 'Semua' }] : []),
]);
const columns: DataTableColumn[] = [
  { key: 'date', label: 'Tanggal', width: '120px' },
  { key: 'userName', label: 'Pengguna', width: '170px' },
  { key: 'description', label: 'Pekerjaan' },
  { key: 'minutes', label: 'Durasi', width: '100px' },
  { key: 'status', label: 'Status', width: '230px' },
];
const total = computed(() => (list.data.value?.items ?? []).reduce((s, e) => s + e.minutes, 0));

async function decide(e: TimeEntryDto, status: 'APPROVED' | 'REJECTED') {
  error.value = null;
  try {
    const updated = await projectsApi.setTimeStatus(e.id, e.version, status);
    if (list.data.value) list.data.value = { ...list.data.value, items: list.data.value.items.map((x) => (x.id === e.id ? updated : x)) };
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memproses persetujuan';
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Timesheet" subtitle="Catatan waktu per proyek. Disetujui oleh pengguna lain yang berwenang; tidak ada faktur yang dibuat otomatis dari timesheet." />
    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />
    <v-alert v-if="error || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error || list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :clickable-rows="false"
      empty-icon="mdi-timer-outline"
      empty-title="Tidak ada catatan waktu"
      empty-description="Catat waktu dari halaman proyek."
      @update:page="page = $event"
      @update:limit="limit = $event"
    >
      <template #cell:date="{ item }">{{ formatDate(item.date) }}</template>
      <template #cell:userName="{ item }"><span class="wp-muted">{{ item.userName }}</span></template>
      <template #cell:description="{ item }">{{ item.description }}<div class="wp-muted">{{ item.taskTitle ?? 'Tanpa tugas' }}{{ item.billable ? ', ditagihkan' : ', tidak ditagihkan' }}</div></template>
      <template #cell:minutes="{ item }"><span class="wp-num">{{ formatMinutes(item.minutes) }}</span></template>
      <template #cell:status="{ item }">
        <ToneChip :tone="TIME_STATUS[item.status as TimeEntryStatus]" />
        <template v-if="canApprove && item.status === 'SUBMITTED' && item.userId !== auth.user?.id">
          <v-btn size="x-small" variant="text" color="primary" class="text-none ml-1" @click="decide(item, 'APPROVED')">Setujui</v-btn>
          <v-btn size="x-small" variant="text" color="error" class="text-none" @click="decide(item, 'REJECTED')">Tolak</v-btn>
        </template>
        <span v-else-if="item.approvedByName" class="wp-muted"> {{ item.approvedByName }}</span>
      </template>
    </DataTable>
    <p class="wp-hint mt-2">Total di halaman ini: {{ formatMinutes(total) }}</p>
  </div>
</template>
