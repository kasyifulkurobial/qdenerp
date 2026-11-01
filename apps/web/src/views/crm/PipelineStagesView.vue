<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CrmStageDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ToneChip from '@/components/common/ToneChip.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');

const canManage = computed(() => authStore.hasPermission('crm.stages.manage'));

const isDeleteOpen = ref(false);
const stageToDelete = ref<CrmStageDto | null>(null);
const errorMessage = ref<string | null>(null);

onMounted(() => crmStore.fetchStages());

const rows = computed(() => [...crmStore.stages].sort((a, b) => a.sequence - b.sequence));

const columns: DataTableColumn[] = [
  { key: 'sequence', label: 'Sequence', width: '90px' },
  { key: 'name', label: 'Stage name', width: '220px' },
  { key: 'options', label: 'Properties', width: '240px' },
  { key: 'requirements', label: 'Requirements' },
];

const DEFAULT_TONE = { label: 'Initial', color: 'var(--erp-status-info)', bg: 'var(--erp-status-info-bg)' };
const WON_TONE = { label: 'Won Stage', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const FOLDED_TONE = { label: 'Folded', color: 'var(--erp-muted)', bg: 'rgba(0, 0, 0, 0.05)' };

function openNew() {
  open('/crm/stages/new', 'New stage', 'mdi-plus-box-outline', 'stage-new');
}

function openEdit(stage: CrmStageDto) {
  if (!canManage.value) return;
  open(`/crm/stages/${stage.id}/edit`, `Edit ${stage.name}`, 'mdi-pencil-outline', 'stage-edit', stage.id);
}

function askDelete(stage: CrmStageDto) {
  stageToDelete.value = stage;
  isDeleteOpen.value = true;
}

async function confirmDelete() {
  if (!stageToDelete.value) return;
  errorMessage.value = null;
  try {
    await crmStore.deleteStage(stageToDelete.value.id);
    isDeleteOpen.value = false;
    stageToDelete.value = null;
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Could not delete the stage.';
  }
}
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader title="Stages" subtitle="The names and order of the steps an opportunity moves through on the pipeline board.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">New stage</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="errorMessage" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="errorMessage = null">
      {{ errorMessage }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="crmStore.isLoading"
      :total="rows.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-view-column-outline"
      empty-title="No stages yet"
      empty-description="Add stages so opportunities can move across the pipeline board."
      :empty-action-label="canManage ? 'New stage' : undefined"
      @empty-action="openNew"
      @row-click="openEdit"
    >
      <template #cell:sequence="{ item }"><span class="wp-num">{{ item.sequence }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:options="{ item }">
        <div class="d-flex align-center flex-wrap gap-1">
          <ToneChip v-if="item.isDefault" :tone="DEFAULT_TONE" />
          <ToneChip v-if="item.isWonStage" :tone="WON_TONE" />
          <ToneChip v-if="item.isFolded" :tone="FOLDED_TONE" />
          <span v-if="!item.isDefault && !item.isWonStage && !item.isFolded" class="wp-muted">—</span>
        </div>
      </template>
      <template #cell:requirements="{ item }">
        <span v-if="item.requirements" class="text-caption text-truncate d-inline-block" style="max-width: 380px;" :title="item.requirements">
          {{ item.requirements }}
        </span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Edit stage" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit stage" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip :text="item.isDefault ? 'The initial stage cannot be deleted' : 'Delete stage'" location="top">
          <template #activator="{ props: tip }">
            <span v-bind="tip">
              <v-btn
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                color="error"
                aria-label="Delete stage"
                :disabled="item.isDefault"
                @click="askDelete(item)"
              />
            </span>
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Delete stage?"
      :message="`The stage '${stageToDelete?.name}' can only be deleted when it has no active opportunities.`"
      confirm-text="Delete"
      color="error"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.crm-page {
  padding: 20px var(--erp-page-pad);
}
</style>
