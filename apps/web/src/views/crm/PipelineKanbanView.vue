<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');

const draggedOppId = ref<string | null>(null);
const dragOverStageId = ref<string | null>(null);
const isMovingStage = ref(false);
const moveErrorMessage = ref<string | null>(null);

const canUpdate = computed(() => authStore.hasPermission('crm.update'));
const canCreate = computed(() => authStore.hasPermission('crm.create'));

onMounted(async () => {
  await crmStore.fetchPipeline();
});

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const subtitle = computed(() => {
  const board = crmStore.pipelineBoard;
  if (!board) return 'Seret kartu peluang ke tahapan berikutnya, atau gunakan menu pada kartu.';
  return `${board.totalActiveOpportunities} peluang aktif · nilai pipeline ${formatIdr(board.totalPipelineRevenue)}`;
});

function openOppDetail(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, `Peluang: ${opp.title}`, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}

function openCreate(stageId?: string) {
  const path = stageId ? `/crm/opportunities/new?stageId=${stageId}` : '/crm/opportunities/new';
  open(path, 'Peluang baru', 'mdi-plus-circle-outline', 'opportunity-new');
}

function switchView(mode: ViewMode) {
  if (mode === 'list') open('/crm/opportunities', 'Daftar Peluang', 'mdi-handshake-outline', 'opportunities');
}

// Drag and drop (native HTML5)
function handleDragStart(event: DragEvent, opp: CrmRecordListItemDto) {
  if (!canUpdate.value) return;
  draggedOppId.value = opp.id;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', opp.id);
  }
}

function handleDragEnter(stageId: string) {
  if (canUpdate.value) dragOverStageId.value = stageId;
}

function handleDragLeave(stageId: string) {
  if (dragOverStageId.value === stageId) dragOverStageId.value = null;
}

function handleDragOver(event: DragEvent) {
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
}

async function handleDrop(event: DragEvent, targetStageId: string) {
  event.preventDefault();
  dragOverStageId.value = null;
  const oppId = draggedOppId.value || event.dataTransfer?.getData('text/plain');
  draggedOppId.value = null;
  if (!oppId || !canUpdate.value) return;
  await executeStageChange(oppId, targetStageId);
}

// Keyboard / menu alternative to dragging
async function executeStageChange(oppId: string, targetStageId: string) {
  isMovingStage.value = true;
  moveErrorMessage.value = null;
  try {
    await crmStore.changeOpportunityStage(oppId, targetStageId);
  } catch (err) {
    moveErrorMessage.value = err instanceof Error ? err.message : 'Gagal memindahkan tahapan peluang.';
  } finally {
    isMovingStage.value = false;
  }
}

const formatClosing = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : 'Tanpa target';
</script>

<template>
  <div class="wp-page kanban-page">
    <PageHeader title="Pipeline penjualan" :subtitle="subtitle">
      <template #actions>
        <ViewSwitcher model-value="kanban" @update:model-value="switchView" />
        <v-btn v-if="canCreate" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate()">Peluang baru</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="moveErrorMessage" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="moveErrorMessage = null">
      {{ moveErrorMessage }}
    </v-alert>

    <LoadingState v-if="crmStore.isLoading && !crmStore.pipelineBoard" :rows="4" :columns="4" />

    <div v-else-if="crmStore.pipelineBoard" class="kanban-board" :aria-busy="isMovingStage">
      <section
        v-for="col in crmStore.pipelineBoard.stages"
        :key="col.stage.id"
        class="kanban-column"
        :class="{ 'is-drop-target': dragOverStageId === col.stage.id }"
        :aria-label="col.stage.name"
        @dragover="handleDragOver"
        @dragenter.prevent="handleDragEnter(col.stage.id)"
        @dragleave.prevent="handleDragLeave(col.stage.id)"
        @drop="handleDrop($event, col.stage.id)"
      >
        <header class="column-head">
          <div class="column-heading">
            <div class="column-title">
              <span>{{ col.stage.name }}</span>
              <span class="column-count">{{ col.opportunityCount }}</span>
            </div>
            <div class="column-total">{{ formatIdr(col.totalRevenue) }}</div>
          </div>
          <v-tooltip v-if="canCreate" :text="`Peluang baru di ${col.stage.name}`" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-plus" size="small" variant="text" :aria-label="`Peluang baru di ${col.stage.name}`" @click="openCreate(col.stage.id)" />
            </template>
          </v-tooltip>
        </header>

        <div class="cards">
          <article
            v-for="opp in col.opportunities"
            :key="opp.id"
            class="kanban-card"
            :draggable="canUpdate"
            tabindex="0"
            :aria-label="`${opp.title}, ${opp.contactName || 'tanpa kontak'}`"
            @dragstart="handleDragStart($event, opp)"
            @click="openOppDetail(opp)"
            @keydown.enter.self="openOppDetail(opp)"
          >
            <div class="card-top">
              <div class="card-title">{{ opp.title }}</div>
              <ErpStatusChip :status="opp.priority" class="priority" />
            </div>
            <div class="card-contact">{{ opp.contactName || 'Tanpa kontak' }}</div>
            <div class="card-figures">
              <span class="wp-num wp-strong">{{ formatIdr(opp.expectedRevenue) }}</span>
              <span class="wp-num wp-muted">{{ opp.probability }}%</span>
            </div>
            <div class="card-foot">
              <span class="wp-muted card-date">
                <v-icon icon="mdi-calendar-clock-outline" size="14" />
                {{ formatClosing(opp.expectedClosingDate) }}
              </span>
              <v-menu v-if="canUpdate" location="bottom end">
                <template #activator="{ props: menuProps }">
                  <v-btn
                    v-bind="menuProps"
                    icon="mdi-dots-vertical"
                    size="small"
                    variant="text"
                    aria-label="Pindahkan ke tahapan"
                    title="Pindahkan ke tahapan"
                    @click.stop
                  />
                </template>
                <v-list density="compact">
                  <v-list-subheader>Pindahkan ke tahapan</v-list-subheader>
                  <v-list-item
                    v-for="targetStage in crmStore.pipelineBoard.stages"
                    :key="targetStage.stage.id"
                    :disabled="targetStage.stage.id === col.stage.id"
                    :title="targetStage.stage.name"
                    @click="executeStageChange(opp.id, targetStage.stage.id)"
                  />
                </v-list>
              </v-menu>
            </div>
          </article>

          <p v-if="col.opportunities.length === 0" class="empty-stage">
            Belum ada peluang.{{ canUpdate ? ' Seret kartu ke sini atau pindahkan lewat menu kartu.' : '' }}
          </p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.kanban-page {
  padding: 20px var(--erp-page-pad);
}

.kanban-board {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 8px;
  min-height: calc(100vh - 220px);
}

.kanban-column {
  display: flex;
  flex-direction: column;
  flex: 0 0 300px;
  max-height: calc(100vh - 200px);
  background-color: var(--erp-background);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.kanban-column.is-drop-target {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
}

.column-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 8px 10px 12px;
  border-bottom: 1px solid var(--erp-divider);
}

.column-heading {
  min-width: 0;
}

.column-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: var(--erp-fs-table);
  font-weight: 600;
  color: var(--erp-text-primary);
}

.column-count,
.column-total {
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.column-count {
  font-weight: 600;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 auto;
  min-height: 160px;
  padding: 10px;
  overflow-y: auto;
}

.kanban-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 10px 12px 6px;
  cursor: pointer;
}

.kanban-card[draggable='true'] {
  cursor: grab;
}

.kanban-card[draggable='true']:active {
  cursor: grabbing;
}

.kanban-card:hover {
  border-color: var(--erp-border-strong);
}

.kanban-card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.card-title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: var(--erp-fs-table);
  font-weight: 600;
  color: var(--erp-text-primary);
}

.priority {
  flex-shrink: 0;
}

.card-contact {
  margin-top: 2px;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-figures {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: var(--erp-fs-table);
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding-top: 4px;
  border-top: 1px solid var(--erp-divider);
}

.card-date {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.empty-stage {
  margin: 8px 2px;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-muted);
}

@media (max-width: 599px) {
  .kanban-column {
    flex-basis: 260px;
  }
}
</style>
