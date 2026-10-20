<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import LoadingState from '@/components/common/LoadingState.vue';
import OpportunityFormModal from './OpportunityFormModal.vue';

const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const isOppModalOpen = ref(false);
const initialStageIdForNew = ref<string | undefined>(undefined);
const draggedOppId = ref<string | null>(null);
const dragOverStageId = ref<string | null>(null);
const isMovingStage = ref(false);
const moveErrorMessage = ref<string | null>(null);

const canUpdate = authStore.hasPermission('crm.update');
const canCreate = authStore.hasPermission('crm.create');

onMounted(async () => {
  await crmStore.fetchPipeline();
});

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function openOppDetail(opp: CrmRecordListItemDto) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-detail',
    recordId: opp.id,
    title: `Peluang: ${opp.title}`,
    icon: 'mdi-handshake-outline',
    path: `/crm/opportunities/${opp.id}`,
    closable: true,
  });
  router.push(`/crm/opportunities/${opp.id}`);
}

function openCreateModal(stageId?: string) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-new',
    title: 'Peluang Baru',
    icon: 'mdi-plus-circle-outline',
    path: stageId ? `/crm/opportunities/new?stageId=${stageId}` : '/crm/opportunities/new',
    closable: true,
  });
  router.push(stageId ? `/crm/opportunities/new?stageId=${stageId}` : '/crm/opportunities/new');
}

// -------------------------------------------------------------
// DRAG & DROP HANDLERS (Native HTML5)
// -------------------------------------------------------------
function handleDragStart(event: DragEvent, opp: CrmRecordListItemDto) {
  if (!canUpdate) return;
  draggedOppId.value = opp.id;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', opp.id);
  }
}

function handleDragEnter(stageId: string) {
  if (canUpdate) {
    dragOverStageId.value = stageId;
  }
}

function handleDragLeave(stageId: string) {
  if (dragOverStageId.value === stageId) {
    dragOverStageId.value = null;
  }
}

function handleDragOver(event: DragEvent) {
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
}

async function handleDrop(event: DragEvent, targetStageId: string) {
  event.preventDefault();
  dragOverStageId.value = null;
  const oppId = draggedOppId.value || event.dataTransfer?.getData('text/plain');
  draggedOppId.value = null;

  if (!oppId || !canUpdate) return;

  await executeStageChange(oppId, targetStageId);
}

// -------------------------------------------------------------
// ACCESSIBLE KEYBOARD / MENU STAGE MOVE
// -------------------------------------------------------------
async function executeStageChange(oppId: string, targetStageId: string) {
  isMovingStage.value = true;
  moveErrorMessage.value = null;
  try {
    await crmStore.changeOpportunityStage(oppId, targetStageId);
  } catch (err: any) {
    moveErrorMessage.value = err.message || 'Gagal memindahkan tahapan peluang.';
  } finally {
    isMovingStage.value = false;
  }
}
</script>

<template>
  <div class="pa-6 kanban-container" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Header -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
      <div>
        <div class="d-flex align-center ga-2">
          <h1 class="text-h5 font-weight-bold text-primary mb-0">Pipeline Penjualan (Sales Funnel)</h1>
          <v-chip size="small" color="primary" variant="tonal" class="font-weight-bold">
            {{ crmStore.pipelineBoard?.totalActiveOpportunities || 0 }} Peluang Aktif
          </v-chip>
        </div>
        <p class="text-body-2 text-medium-emphasis mb-0 mt-1">
          Total Nilai Pipeline:
          <strong class="text-success">{{ formatIdr(crmStore.pipelineBoard?.totalPipelineRevenue) }}</strong>
        </p>
      </div>

      <div class="d-flex ga-2">
        <v-btn
          variant="outlined"
          color="primary"
          prepend-icon="mdi-table"
          class="text-none font-weight-medium rounded-lg"
          @click="router.push('/crm/opportunities')"
        >
          Tampilan Tabel
        </v-btn>
        <v-btn
          v-if="canCreate"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium rounded-lg"
          @click="openCreateModal()"
        >
          Buat Peluang
        </v-btn>
      </div>
    </div>

    <!-- Error Alert if Drag/Move fails -->
    <v-alert
      v-if="moveErrorMessage"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-4"
      closable
      @click:close="moveErrorMessage = null"
    >
      {{ moveErrorMessage }}
    </v-alert>

    <!-- Loading State -->
    <LoadingState v-if="crmStore.isLoading && !crmStore.pipelineBoard" message="Memuat papan Kanban pipeline..." />

    <!-- Kanban Columns Grid -->
    <div
      v-else-if="crmStore.pipelineBoard"
      class="d-flex ga-4 overflow-x-auto pb-4 kanban-board"
    >
      <div
        v-for="col in crmStore.pipelineBoard.stages"
        :key="col.stage.id"
        class="kanban-column d-flex flex-column rounded-lg border bg-surface"
        :class="{ 'is-drop-target': dragOverStageId === col.stage.id }"
        @dragover="handleDragOver"
        @dragenter.prevent="handleDragEnter(col.stage.id)"
        @dragleave.prevent="handleDragLeave(col.stage.id)"
        @drop="handleDrop($event, col.stage.id)"
      >
        <!-- Column Header -->
        <div class="pa-3 border-b bg-surface-variant d-flex align-center justify-space-between rounded-t-lg">
          <div>
            <div class="font-weight-bold text-body-2 d-flex align-center ga-2">
              <span>{{ col.stage.name }}</span>
              <v-badge
                :content="col.opportunityCount"
                color="primary"
                inline
              />
            </div>
            <div class="text-caption text-success font-weight-bold">
              {{ formatIdr(col.totalRevenue) }}
            </div>
          </div>

          <v-btn
            v-if="canCreate"
            icon="mdi-plus"
            size="x-small"
            variant="text"
            color="primary"
            @click="openCreateModal(col.stage.id)"
          />
        </div>

        <!-- Cards Area -->
        <div class="pa-3 flex-grow-1 d-flex flex-column ga-3 overflow-y-auto card-dropzone">
          <v-card
            v-for="opp in col.opportunities"
            :key="opp.id"
            class="kanban-card pa-3 rounded-lg border cursor-grab bg-surface"
            elevation="1"
            :draggable="canUpdate"
            @dragstart="handleDragStart($event, opp)"
            @click="openOppDetail(opp)"
          >
            <!-- Card Header: Title & Priority -->
            <div class="d-flex align-start justify-space-between ga-2 mb-1">
              <div class="font-weight-bold text-body-2 text-primary card-title">
                {{ opp.title }}
              </div>
              <v-chip
                size="x-small"
                :color="
                  opp.priority === 'URGENT'
                    ? 'error'
                    : opp.priority === 'HIGH'
                    ? 'warning'
                    : opp.priority === 'MEDIUM'
                    ? 'info'
                    : 'secondary'
                "
                variant="flat"
                class="font-weight-bold"
              >
                {{ opp.priority }}
              </v-chip>
            </div>

            <!-- Customer / Contact -->
            <div class="d-flex align-center ga-1 text-caption text-medium-emphasis mb-2">
              <v-icon size="14">mdi-account-outline</v-icon>
              <span class="text-truncate">{{ opp.contactName || 'Tanpa Kontak' }}</span>
            </div>

            <!-- Expected Revenue & Probability -->
            <div class="d-flex align-center justify-space-between mb-2">
              <div class="text-caption font-weight-bold text-success">
                {{ formatIdr(opp.expectedRevenue) }}
              </div>
              <div class="text-caption text-medium-emphasis">
                {{ opp.probability }}% win
              </div>
            </div>

            <!-- Footer: Closing Date & Move Action Menu -->
            <div class="d-flex align-center justify-space-between border-t pt-2 mt-1">
              <div class="text-caption text-medium-emphasis d-flex align-center ga-1">
                <v-icon size="14">mdi-calendar-clock-outline</v-icon>
                <span>{{ opp.expectedClosingDate ? new Date(opp.expectedClosingDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '-' }}</span>
              </div>

              <!-- Accessible Stage Move Menu -->
              <v-menu v-if="canUpdate" location="bottom end">
                <template #activator="{ props: menuProps }">
                  <v-btn
                    v-bind="menuProps"
                    icon="mdi-dots-vertical"
                    size="x-small"
                    variant="text"
                    @click.stop
                  />
                </template>
                <v-list density="compact" class="py-1">
                  <v-list-subheader class="text-caption">Pindahkan ke Tahapan:</v-list-subheader>
                  <v-list-item
                    v-for="targetStage in crmStore.pipelineBoard.stages"
                    :key="targetStage.stage.id"
                    :disabled="targetStage.stage.id === col.stage.id"
                    density="compact"
                    @click="executeStageChange(opp.id, targetStage.stage.id)"
                  >
                    <v-list-item-title class="text-caption font-weight-medium">
                      {{ targetStage.stage.name }}
                    </v-list-item-title>
                  </v-list-item>
                </v-list>
              </v-menu>
            </div>
          </v-card>

          <!-- Empty Stage Column Placeholder -->
          <div
            v-if="col.opportunities.length === 0"
            class="text-center py-8 text-caption text-medium-emphasis d-flex flex-column align-center justify-center border-dashed rounded-lg"
          >
            <v-icon size="24" color="secondary" class="mb-1">mdi-inbox-outline</v-icon>
            <span>Tarik kartu ke kolom ini</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Modals -->
    <OpportunityFormModal
      v-model="isOppModalOpen"
      :initial-stage-id="initialStageIdForNew"
      @saved="crmStore.fetchPipeline"
    />
  </div>
</template>

<style scoped>
.kanban-board {
  min-height: calc(100vh - 160px);
}
.kanban-column {
  width: 320px;
  min-width: 320px;
  max-height: calc(100vh - 170px);
  transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.kanban-column.is-drop-target {
  background-color: #EAF3EB !important;
  border: 2px dashed #79A88B !important;
  box-shadow: 0 0 12px rgba(121, 168, 139, 0.3) !important;
}
.card-dropzone {
  min-height: 200px;
}
.kanban-card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.kanban-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08) !important;
}
.cursor-grab {
  cursor: grab;
}
.cursor-grab:active {
  cursor: grabbing;
}
.card-title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
