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
  { key: 'sequence', label: 'Urutan', width: '100px' },
  { key: 'name', label: 'Nama tahapan' },
  { key: 'isDefault', label: 'Tahapan awal', width: '160px' },
];

const DEFAULT_TONE = { label: 'Tahapan awal', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };

function openNew() {
  open('/crm/stages/new', 'Tahapan baru', 'mdi-plus-box-outline', 'stage-new');
}

function openEdit(stage: CrmStageDto) {
  if (!canManage.value) return;
  open(`/crm/stages/${stage.id}/edit`, `Ubah: ${stage.name}`, 'mdi-pencil-outline', 'stage-edit', stage.id);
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
    errorMessage.value = err instanceof Error ? err.message : 'Gagal menghapus tahapan pipeline.';
  }
}
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader title="Tahapan pipeline" subtitle="Nama dan urutan langkah yang dilalui peluang di papan pipeline.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">Tahapan baru</v-btn>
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
      empty-title="Belum ada tahapan"
      empty-description="Tambahkan tahapan agar peluang dapat dipindahkan di papan pipeline."
      :empty-action-label="canManage ? 'Tahapan baru' : undefined"
      @empty-action="openNew"
      @row-click="openEdit"
    >
      <template #cell:sequence="{ item }"><span class="wp-num">{{ item.sequence }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:isDefault="{ item }">
        <ToneChip v-if="item.isDefault" :tone="DEFAULT_TONE" />
        <span v-else class="wp-muted">—</span>
      </template>
      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Ubah tahapan" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Ubah tahapan" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip :text="item.isDefault ? 'Tahapan awal tidak dapat dihapus' : 'Hapus tahapan'" location="top">
          <template #activator="{ props: tip }">
            <span v-bind="tip">
              <v-btn
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                color="error"
                aria-label="Hapus tahapan"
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
      title="Hapus tahapan?"
      :message="`Tahapan '${stageToDelete?.name}' hanya dapat dihapus jika tidak ada peluang aktif di dalamnya.`"
      confirm-text="Hapus"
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
