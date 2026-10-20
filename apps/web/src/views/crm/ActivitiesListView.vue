<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ActivityFormModal from './ActivityFormModal.vue';

const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// Filter Presets
type ActivityFilterPreset = 'all_pending' | 'overdue' | 'today' | 'completed' | 'all';
const activePreset = ref<ActivityFilterPreset>('all_pending');
const filterOptions: FilterOption[] = [
  { id: 'all_pending', label: 'Perlu Ditindaklanjuti', icon: 'mdi-clock-outline' },
  { id: 'overdue', label: 'Terlewat (Overdue)', icon: 'mdi-alert-circle-outline' },
  { id: 'completed', label: 'Selesai', icon: 'mdi-checkbox-marked-circle-outline' },
  { id: 'all', label: 'Semua Riwayat', icon: 'mdi-calendar-range-outline' },
];

const selectedType = ref<string>('');
const isModalOpen = ref(false);
const selectedActivityForEdit = ref<CrmActivityDto | null>(null);

const canManage = computed(() => authStore.hasPermission('crm.activities.manage') || authStore.hasPermission('crm.create'));

function buildQueryParams() {
  const params: any = {
    type: selectedType.value || undefined,
    limit: 50,
  };

  switch (activePreset.value) {
    case 'all_pending':
      params.status = 'PENDING';
      break;
    case 'overdue':
      params.isOverdue = true;
      break;
    case 'completed':
      params.status = 'COMPLETED';
      break;
  }

  return params;
}

async function loadData() {
  await crmStore.fetchActivities(buildQueryParams());
}

onMounted(() => {
  loadData();
});

watch([activePreset, selectedType], () => {
  loadData();
});

function openCreateModal() {
  selectedActivityForEdit.value = null;
  isModalOpen.value = true;
}

function openEditModal(act: CrmActivityDto) {
  selectedActivityForEdit.value = act;
  isModalOpen.value = true;
}

async function toggleComplete(act: CrmActivityDto) {
  const nextStatus = act.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
  await crmStore.updateActivity(act.id, { status: nextStatus });
  loadData();
}

function openRecordDetail(act: CrmActivityDto) {
  const isLead = act.crmRecordType === 'LEAD';
  const path = isLead ? `/crm/leads/${act.crmRecordId}` : `/crm/opportunities/${act.crmRecordId}`;
  const title = `${isLead ? 'Lead' : 'Peluang'}: ${act.crmRecordTitle || 'Detail'}`;

  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: isLead ? 'lead-detail' : 'opportunity-detail',
    recordId: act.crmRecordId,
    title,
    icon: isLead ? 'mdi-account-filter-outline' : 'mdi-handshake-outline',
    path,
    closable: true,
  });

  router.push(path);
}
</script>

<template>
  <div class="pa-6" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Page Header -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-6">
      <div>
        <h1 class="text-h5 font-weight-bold text-primary mb-1">Aktivitas & Tindak Lanjut Penjualan</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Pantau jadwal panggilan telepon, email penawaran, janji temu klien, dan tugas follow-up harian tim.
        </p>
      </div>

      <div class="d-flex ga-2">
        <v-btn
          v-if="canManage"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium rounded-lg"
          @click="openCreateModal"
        >
          Jadwalkan Aktivitas
        </v-btn>
      </div>
    </div>

    <!-- Filter Presets Toolbar -->
    <div class="mb-4">
      <FilterToolbar
        v-model="activePreset"
        :options="filterOptions"
      />
    </div>

    <!-- Type Filter Chips -->
    <div class="d-flex align-center ga-2 mb-4">
      <span class="text-caption font-weight-bold text-medium-emphasis">Tipe Interaksi:</span>
      <v-chip-group v-model="selectedType" mandatory selected-class="text-primary font-weight-bold">
        <v-chip value="" filter size="small" variant="outlined">Semua Tipe</v-chip>
        <v-chip value="CALL" filter size="small" variant="outlined">
          <v-icon start size="14" color="info">mdi-phone-outline</v-icon>
          Panggilan Telepon
        </v-chip>
        <v-chip value="EMAIL" filter size="small" variant="outlined">
          <v-icon start size="14" color="warning">mdi-email-outline</v-icon>
          Email
        </v-chip>
        <v-chip value="MEETING" filter size="small" variant="outlined">
          <v-icon start size="14" color="success">mdi-account-group-outline</v-icon>
          Meeting
        </v-chip>
        <v-chip value="TODO" filter size="small" variant="outlined">
          <v-icon start size="14" color="secondary">mdi-checkbox-marked-circle-outline</v-icon>
          To-do
        </v-chip>
      </v-chip-group>
    </div>

    <!-- Loading State -->
    <LoadingState v-if="crmStore.isLoading && crmStore.activities.length === 0" message="Memuat agenda aktivitas..." />

    <!-- Empty State -->
    <EmptyState
      v-else-if="crmStore.activities.length === 0"
      title="Tidak ada agenda aktivitas"
      message="Semua agenda follow-up telah selesai atau belum ada aktivitas yang dijadwalkan."
    />

    <!-- Activities Cards List -->
    <div v-else class="d-flex flex-column ga-3">
      <v-card
        v-for="act in crmStore.activities"
        :key="act.id"
        class="pa-4 rounded-lg border bg-surface"
        :class="{ 'border-error bg-error-lighten-5': act.isOverdue }"
        elevation="0"
      >
        <div class="d-flex align-center justify-space-between flex-wrap ga-3">
          <div class="d-flex align-start ga-3 flex-grow-1">
            <!-- Complete Checkbox -->
            <v-checkbox-btn
              :model-value="act.status === 'COMPLETED'"
              color="success"
              density="compact"
              class="mt-1"
              @update:model-value="toggleComplete(act)"
            />

            <!-- Type Icon Avatar -->
            <v-avatar
              size="40"
              :color="
                act.type === 'MEETING'
                  ? 'success'
                  : act.type === 'CALL'
                  ? 'info'
                  : act.type === 'EMAIL'
                  ? 'warning'
                  : 'secondary'
              "
              variant="tonal"
            >
              <v-icon size="20">
                {{
                  act.type === 'MEETING'
                    ? 'mdi-account-group-outline'
                    : act.type === 'CALL'
                    ? 'mdi-phone-outline'
                    : act.type === 'EMAIL'
                    ? 'mdi-email-outline'
                    : 'mdi-checkbox-marked-circle-outline'
                }}
              </v-icon>
            </v-avatar>

            <!-- Details -->
            <div>
              <div class="d-flex align-center ga-2 flex-wrap mb-1">
                <span
                  class="font-weight-bold text-body-1"
                  :class="{ 'text-decoration-line-through text-medium-emphasis': act.status === 'COMPLETED' }"
                >
                  {{ act.title }}
                </span>

                <v-chip
                  v-if="act.isOverdue"
                  size="x-small"
                  color="error"
                  variant="flat"
                  class="font-weight-bold"
                >
                  Terlewat (Overdue)
                </v-chip>

                <v-chip
                  v-if="act.status === 'COMPLETED'"
                  size="x-small"
                  color="success"
                  variant="flat"
                  class="font-weight-bold"
                >
                  Selesai
                </v-chip>
              </div>

              <!-- Linked Record -->
              <div class="text-caption text-medium-emphasis d-flex align-center ga-2 mb-1">
                <span>Terkait:</span>
                <span
                  class="font-weight-bold text-primary cursor-pointer text-decoration-underline"
                  @click="openRecordDetail(act)"
                >
                  {{ act.crmRecordTitle || 'Buka Record' }}
                </span>
                <span v-if="act.assignedToName">• Ditugaskan ke: <strong>{{ act.assignedToName }}</strong></span>
              </div>

              <div v-if="act.description" class="text-body-2 text-medium-emphasis mt-1">
                {{ act.description }}
              </div>
            </div>
          </div>

          <!-- Due Date & Action -->
          <div class="d-flex align-center ga-3">
            <div class="text-right">
              <div class="text-caption font-weight-bold d-flex align-center ga-1 justify-end">
                <v-icon size="14" :color="act.isOverdue ? 'error' : 'secondary'">mdi-calendar-clock-outline</v-icon>
                <span :class="{ 'text-error': act.isOverdue }">
                  {{ new Date(act.dueAt).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }}
                </span>
              </div>
              <div v-if="act.completedAt" class="text-caption text-success font-weight-medium">
                Selesai: {{ new Date(act.completedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}
              </div>
            </div>

            <v-btn
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              color="primary"
              @click="openEditModal(act)"
            />
          </div>
        </div>
      </v-card>
    </div>

    <!-- Modals -->
    <ActivityFormModal
      v-model="isModalOpen"
      :activity="selectedActivityForEdit"
      @saved="loadData"
    />
  </div>
</template>

<style scoped>
.cursor-pointer {
  cursor: pointer;
}
</style>
