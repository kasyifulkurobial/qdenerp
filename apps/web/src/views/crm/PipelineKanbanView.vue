<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import type { CrmRecordListItemDto, SalesTeamDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';
import { commercialApi } from '@/features/commercial/api';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import PriorityStars from '@/components/erp/PriorityStars.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');
const switchMode = useViewModeSwitch();

const draggedOppId = ref<string | null>(null);
const dragOverStageId = ref<string | null>(null);
const isMovingStage = ref(false);
const moveErrorMessage = ref<string | null>(null);

// Filters
const myOnly = ref(false);
const selectedTeamId = ref<string | null>(null);
const salesTeams = ref<SalesTeamDto[]>([]);
const teamFilterItems = computed(() => [
  { id: null, name: 'All Sales Teams' },
  ...salesTeams.value,
]);

// Collapsed / folded columns set
const foldedStageIds = ref<Set<string>>(new Set());

const canUpdate = computed(() => authStore.hasPermission('crm.update'));
const canCreate = computed(() => authStore.hasPermission('crm.create'));

onMounted(async () => {
  await Promise.all([
    loadPipeline(),
    loadSalesTeams(),
  ]);
});

async function loadSalesTeams() {
  try {
    const teams = await commercialApi.listSalesTeams();
    salesTeams.value = teams;
  } catch {
    // Non-fatal
  }
}

async function loadPipeline() {
  await crmStore.fetchPipeline({
    teamId: selectedTeamId.value || undefined,
    myOnly: myOnly.value,
  });

  // Initialize folded columns based on stage.isFolded from backend
  if (crmStore.pipelineBoard) {
    const set = new Set<string>();
    for (const col of crmStore.pipelineBoard.stages) {
      if (col.stage.isFolded) {
        set.add(col.stage.id);
      }
    }
    foldedStageIds.value = set;
  }
}

async function handleFilterChange() {
  await loadPipeline();
}

function toggleFold(stageId: string) {
  const next = new Set(foldedStageIds.value);
  if (next.has(stageId)) {
    next.delete(stageId);
  } else {
    next.add(stageId);
  }
  foldedStageIds.value = next;
}

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const subtitle = computed(() => {
  const board = crmStore.pipelineBoard;
  if (!board) return 'Drag an opportunity card to the next stage, or use the card menu.';
  return `${board.totalActiveOpportunities} active opportunities · pipeline value ${formatIdr(board.totalPipelineRevenue)}`;
});

function openOppDetail(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, opp.title, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}

function openCreate(stageId?: string) {
  const path = stageId ? `/crm/opportunities/new?stageId=${stageId}` : '/crm/opportunities/new';
  open(path, 'New opportunity', 'mdi-plus-circle-outline', 'opportunity-new');
}

function switchView(mode: ViewMode) {
  if (mode === 'list') switchMode('/crm/pipeline/list');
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

async function executeStageChange(oppId: string, targetStageId: string) {
  isMovingStage.value = true;
  moveErrorMessage.value = null;
  try {
    await crmStore.changeOpportunityStage(oppId, targetStageId);
    // Reload to ensure aggregate numbers and won flags sync accurately
    await loadPipeline();
  } catch (err) {
    moveErrorMessage.value = err instanceof Error ? err.message : 'Could not move the opportunity to that stage.';
  } finally {
    isMovingStage.value = false;
  }
}

async function updatePriorityStars(opp: CrmRecordListItemDto, newStars: number) {
  if (!canUpdate.value) return;
  try {
    opp.priorityStars = newStars;
    await crmStore.updateOpportunity(opp.id, { priorityStars: newStars });
  } catch (err) {
    moveErrorMessage.value = err instanceof Error ? err.message : 'Could not update priority.';
  }
}

const formatClosing = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No closing date';
</script>

<template>
  <div class="wp-page kanban-page">
    <PageHeader title="Pipeline" :subtitle="subtitle">
      <template #actions>
        <v-btn
          v-if="canCreate"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none new-opportunity-btn"
          @click="openCreate()"
        >
          New opportunity
        </v-btn>
      </template>
    </PageHeader>

    <!-- Top Filter Controls Bar -->
    <div class="kanban-filters">
      <div class="filter-left">
        <v-btn
          :variant="myOnly ? 'flat' : 'outlined'"
          :color="myOnly ? 'primary' : undefined"
          prepend-icon="mdi-account"
          class="filter-toggle text-none"
          @click="myOnly = !myOnly; handleFilterChange()"
        >
          My Pipeline
        </v-btn>

        <div class="team-select-wrapper">
          <v-select
            v-model="selectedTeamId"
            :items="teamFilterItems"
            item-title="name"
            item-value="id"
            density="compact"
            variant="outlined"
            hide-details
            class="team-select"
            prepend-inner-icon="mdi-account-group-outline"
            @update:model-value="handleFilterChange"
          />
        </div>
      </div>

      <div class="filter-right">
        <ViewSwitcher model-value="kanban" @update:model-value="switchView" />
      </div>
    </div>

    <v-alert v-if="moveErrorMessage" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="moveErrorMessage = null">
      {{ moveErrorMessage }}
    </v-alert>

    <LoadingState v-if="crmStore.isLoading && !crmStore.pipelineBoard" :rows="4" :columns="4" />

    <div v-else-if="crmStore.pipelineBoard" class="kanban-board" :aria-busy="isMovingStage">
      <template v-for="col in crmStore.pipelineBoard.stages" :key="col.stage.id">
        <!-- Folded (Collapsed) Column Strip -->
        <div
          v-if="foldedStageIds.has(col.stage.id)"
          class="kanban-column is-folded"
          :class="{ 'is-drop-target': dragOverStageId === col.stage.id }"
          @dragover="handleDragOver"
          @dragenter.prevent="handleDragEnter(col.stage.id)"
          @dragleave.prevent="handleDragLeave(col.stage.id)"
          @drop="handleDrop($event, col.stage.id)"
          @click="toggleFold(col.stage.id)"
        >
          <div class="folded-head">
            <v-tooltip text="Expand column" location="right">
              <template #activator="{ props: tip }">
                <v-btn v-bind="tip" icon="mdi-chevron-right" size="x-small" variant="text" @click.stop="toggleFold(col.stage.id)" />
              </template>
            </v-tooltip>
            <span class="folded-count">{{ col.opportunityCount }}</span>
          </div>
          <div class="folded-title">
            <span>{{ col.stage.name }}</span>
            <v-icon v-if="col.stage.isWonStage" icon="mdi-trophy" size="14" color="success" class="ml-1" />
          </div>
          <div class="folded-total">{{ formatIdr(col.totalRevenue) }}</div>
        </div>

        <!-- Normal (Expanded) Column -->
        <section
          v-else
          class="kanban-column"
          :class="{
            'is-drop-target': dragOverStageId === col.stage.id,
            'is-won-stage': col.stage.isWonStage,
          }"
          :aria-label="col.stage.name"
          @dragover="handleDragOver"
          @dragenter.prevent="handleDragEnter(col.stage.id)"
          @dragleave.prevent="handleDragLeave(col.stage.id)"
          @drop="handleDrop($event, col.stage.id)"
        >
          <header class="column-head">
            <div class="column-heading">
              <div class="column-title">
                <span class="stage-name">{{ col.stage.name }}</span>
                <v-chip v-if="col.stage.isWonStage" size="x-small" color="success" variant="flat" class="won-stage-chip">
                  <v-icon icon="mdi-trophy" size="12" start />
                  Won
                </v-chip>
                <span class="column-count">{{ col.opportunityCount }}</span>
                <v-tooltip v-if="col.stage.requirements" :text="col.stage.requirements" location="top" max-width="320">
                  <template #activator="{ props: reqProps }">
                    <v-icon v-bind="reqProps" icon="mdi-information-outline" size="14" class="req-icon" />
                  </template>
                </v-tooltip>
              </div>
              <div class="column-total">{{ formatIdr(col.totalRevenue) }}</div>
            </div>

            <div class="column-actions">
              <v-tooltip text="Collapse column" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="tip" icon="mdi-chevron-left" size="x-small" variant="text" @click="toggleFold(col.stage.id)" />
                </template>
              </v-tooltip>
              <v-tooltip v-if="canCreate" :text="`New opportunity in ${col.stage.name}`" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="tip" icon="mdi-plus" size="small" variant="text" :aria-label="`New opportunity in ${col.stage.name}`" @click="openCreate(col.stage.id)" />
                </template>
              </v-tooltip>
            </div>
          </header>

          <div class="cards">
            <article
              v-for="opp in col.opportunities"
              :key="opp.id"
              class="kanban-card"
              :class="{
                'is-won': opp.status === 'WON',
                'is-lost': opp.status === 'LOST',
              }"
              :draggable="canUpdate"
              tabindex="0"
              :aria-label="`${opp.title}, ${opp.contactName || 'no contact'}`"
              @dragstart="handleDragStart($event, opp)"
              @click="openOppDetail(opp)"
              @keydown.enter.self="openOppDetail(opp)"
            >
              <!-- Card Top Header -->
              <div class="card-top">
                <div class="card-title">{{ opp.title }}</div>
                <div class="card-badges">
                  <span v-if="opp.status === 'WON'" class="card-status-badge is-won">
                    <v-icon icon="mdi-check-circle" size="12" start /> WON
                  </span>
                  <span v-else-if="opp.status === 'LOST'" class="card-status-badge is-lost" :title="opp.lostReasonDetail || opp.lostReason || 'Lost'">
                    <v-icon icon="mdi-close-circle" size="12" start /> LOST
                  </span>
                  <ErpStatusChip v-else :status="opp.priority" class="priority" />
                </div>
              </div>

              <!-- Contact & Team Info -->
              <div class="card-meta">
                <div class="card-contact">
                  <v-icon icon="mdi-domain" size="13" class="meta-icon" />
                  <span>{{ opp.contactName || 'No contact' }}</span>
                </div>
                <div v-if="opp.teamName" class="card-team">
                  <v-icon icon="mdi-account-group-outline" size="13" class="meta-icon" />
                  <span>{{ opp.teamName }}</span>
                </div>
              </div>

              <!-- Multi-Tag Badges -->
              <div v-if="opp.tags && opp.tags.length > 0" class="card-tags">
                <span
                  v-for="tag in opp.tags"
                  :key="tag.id"
                  class="tag-pill"
                  :style="tag.colorHex ? { backgroundColor: tag.colorHex + '22', color: tag.colorHex, borderColor: tag.colorHex + '55' } : {}"
                >
                  {{ tag.name }}
                </span>
              </div>

              <!-- Revenue & Probability -->
              <div class="card-figures">
                <span class="wp-num wp-strong revenue-val">{{ formatIdr(opp.expectedRevenue) }}</span>
                <span class="wp-num wp-muted prob-val">{{ opp.probability }}%</span>
              </div>

              <!-- Card Footer: Star Rating + Closing Date + Menu -->
              <div class="card-foot">
                <div class="card-foot-left">
                  <PriorityStars
                    :model-value="opp.priorityStars ?? 0"
                    :readonly="!canUpdate"
                    size="small"
                    @change="(stars) => updatePriorityStars(opp, stars)"
                  />
                  <span class="wp-muted card-date">
                    <v-icon icon="mdi-calendar-clock-outline" size="13" />
                    {{ formatClosing(opp.expectedClosingDate) }}
                  </span>
                </div>

                <v-menu v-if="canUpdate" location="bottom end">
                  <template #activator="{ props: menuProps }">
                    <v-btn
                      v-bind="menuProps"
                      icon="mdi-dots-vertical"
                      size="small"
                      variant="text"
                      aria-label="Move to stage"
                      title="Move to stage"
                      @click.stop
                    />
                  </template>
                  <v-list density="compact">
                    <v-list-subheader>Move to stage</v-list-subheader>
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
              No opportunities yet.{{ canUpdate ? ' Drag a card here or move one with its card menu.' : '' }}
            </p>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.kanban-page {
  padding: 16px var(--erp-page-pad, 20px);
}

.kanban-filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  gap: 12px;
}

.filter-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.filter-right {
  display: flex;
  align-items: center;
  margin-left: auto;
}

.filter-right :deep(.view-switcher-group) {
  width: 170px;
}

.new-opportunity-btn {
  width: 170px !important;
  min-width: 170px !important;
  height: 40px !important;
  justify-content: center;
}

.filter-toggle {
  height: 40px !important;
  min-height: 40px !important;
  font-size: 13px;
  font-weight: 500;
  border-radius: var(--erp-radius-md, 8px);
  padding: 0 16px;
}

.team-select-wrapper {
  width: 240px;
}

.team-select :deep(.v-field) {
  border-radius: var(--erp-radius-md, 8px);
  min-height: 40px;
  height: 40px;
}

.team-select :deep(.v-field__field) {
  height: 100%;
  display: flex;
  align-items: center;
}

.team-select :deep(.v-field__input) {
  min-height: 40px;
  height: 40px;
  padding-top: 0;
  padding-bottom: 0;
  display: flex;
  align-items: center;
}

.team-select :deep(.v-select__selection) {
  display: flex;
  align-items: center;
  margin: 0;
  font-size: 13px;
  line-height: normal;
  color: var(--erp-text-secondary, #64748b);
}

.team-select :deep(.v-field__prepend-inner),
.team-select :deep(.v-field__append-inner) {
  align-items: center;
  padding-top: 0;
  padding-bottom: 0;
}

.kanban-board {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 12px;
  min-height: calc(100vh - 230px);
  align-items: flex-start;
}

/* Normal Expanded Column */
.kanban-column {
  display: flex;
  flex-direction: column;
  flex: 0 0 300px;
  max-height: calc(100vh - 210px);
  background-color: var(--erp-background, #f8fafc);
  border: 1px solid var(--erp-border, #e2e8f0);
  border-radius: var(--erp-radius-lg, 10px);
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.kanban-column.is-won-stage {
  border-top: 3px solid var(--erp-success, #10b981);
}

.kanban-column.is-drop-target {
  background-color: var(--erp-primary-soft, #f0fdf4);
  border-color: var(--erp-primary, #0f766e);
}

/* Folded Column */
.kanban-column.is-folded {
  flex: 0 0 46px;
  width: 46px;
  min-width: 46px;
  cursor: pointer;
  padding: 10px 4px;
  background-color: var(--erp-surface, #ffffff);
  border: 1px dashed var(--erp-border, #cbd5e1);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 16px;
  user-select: none;
}

.kanban-column.is-folded:hover {
  background-color: var(--erp-primary-soft, #f0fdf4);
  border-color: var(--erp-primary, #0f766e);
}

.folded-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.folded-count {
  font-size: 11px;
  font-weight: 700;
  color: var(--erp-text-secondary, #64748b);
  background: var(--erp-background, #f1f5f9);
  padding: 2px 6px;
  border-radius: 10px;
}

.folded-title {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary, #1e293b);
  letter-spacing: 0.5px;
  white-space: nowrap;
}

.folded-total {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-muted, #94a3b8);
  white-space: nowrap;
}

/* Column Head */
.column-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 10px 8px 12px;
  border-bottom: 1px solid var(--erp-divider, #e2e8f0);
}

.column-heading {
  min-width: 0;
  flex: 1;
}

.column-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--erp-fs-table, 13px);
  font-weight: 600;
  color: var(--erp-text-primary, #0f172a);
}

.stage-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.won-stage-chip {
  font-weight: 700;
  font-size: 10px;
}

.column-count {
  font-size: 11px;
  font-weight: 700;
  color: var(--erp-text-secondary, #64748b);
  background: var(--erp-surface, #ffffff);
  border: 1px solid var(--erp-border, #cbd5e1);
  padding: 0 5px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.req-icon {
  color: var(--erp-text-muted, #94a3b8);
  cursor: help;
}

.column-total {
  font-size: 11px;
  color: var(--erp-text-secondary, #64748b);
  font-variant-numeric: tabular-nums;
  margin-top: 2px;
}

.column-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

/* Cards List */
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
  background-color: var(--erp-surface, #ffffff);
  border: 1px solid var(--erp-border, #e2e8f0);
  border-radius: var(--erp-radius-md, 8px);
  padding: 10px 12px 8px;
  cursor: pointer;
  transition: transform 0.1s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  position: relative;
}

.kanban-card[draggable='true'] {
  cursor: grab;
}

.kanban-card[draggable='true']:active {
  cursor: grabbing;
}

.kanban-card:hover {
  border-color: var(--erp-border-strong, #94a3b8);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
}

.kanban-card.is-won {
  border-left: 3px solid var(--erp-success, #10b981);
}

.kanban-card.is-lost {
  border-left: 3px solid #94a3b8;
  opacity: 0.85;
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
  font-size: var(--erp-fs-table, 13px);
  font-weight: 600;
  color: var(--erp-text-primary, #0f172a);
  line-height: 1.35;
}

.card-badges {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
}

.card-status-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  letter-spacing: 0.3px;
}

.card-status-badge.is-won {
  background-color: #ecfdf5;
  color: #065f46;
}

.card-status-badge.is-lost {
  background-color: #f1f5f9;
  color: #475569;
}

.card-meta {
  margin-top: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.card-contact,
.card-team {
  font-size: 11px;
  color: var(--erp-text-secondary, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}

.meta-icon {
  color: var(--erp-text-muted, #94a3b8);
}

.card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}

.tag-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--erp-background, #f1f5f9);
  color: var(--erp-text-secondary, #475569);
  border: 1px solid var(--erp-border, #e2e8f0);
}

.card-figures {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}

.revenue-val {
  font-size: 13px;
  font-weight: 700;
}

.prob-val {
  font-size: 11px;
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px solid var(--erp-divider, #f1f5f9);
}

.card-foot-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-date {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
}

.empty-stage {
  margin: 12px 4px;
  font-size: var(--erp-fs-meta, 12px);
  color: var(--erp-text-muted, #94a3b8);
  font-style: italic;
  text-align: center;
}

@media (max-width: 599px) {
  .kanban-column {
    flex-basis: 260px;
  }
}
</style>
