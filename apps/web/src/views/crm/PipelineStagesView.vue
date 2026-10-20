<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { CrmStageDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PipelineStageModal from './PipelineStageModal.vue';

const crmStore = useCrmStore();
const authStore = useAuthStore();

const isModalOpen = ref(false);
const selectedStageForEdit = ref<CrmStageDto | null>(null);

const isDeleteModalOpen = ref(false);
const stageToDelete = ref<CrmStageDto | null>(null);
const errorMessage = ref<string | null>(null);

const canManage = authStore.hasPermission('crm.stages.manage');

async function loadStages() {
  await crmStore.fetchStages();
}

onMounted(() => {
  loadStages();
});

function openCreateModal() {
  selectedStageForEdit.value = null;
  isModalOpen.value = true;
}

function openEditModal(stage: CrmStageDto) {
  selectedStageForEdit.value = stage;
  isModalOpen.value = true;
}

function openDeleteModal(stage: CrmStageDto) {
  stageToDelete.value = stage;
  isDeleteModalOpen.value = true;
}

async function handleConfirmDelete() {
  if (!stageToDelete.value) return;
  errorMessage.value = null;
  try {
    await crmStore.deleteStage(stageToDelete.value.id);
    isDeleteModalOpen.value = false;
    stageToDelete.value = null;
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menghapus tahapan pipeline.';
  }
}
</script>

<template>
  <div class="pa-6" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Page Header -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-6">
      <div>
        <h1 class="text-h5 font-weight-bold text-primary mb-1">Konfigurasi Tahapan Pipeline</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Atur nama dan urutan langkah corong penjualan yang dilalui oleh peluang bisnis perusahaan Anda.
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
          Tambah Tahapan Baru
        </v-btn>
      </div>
    </div>

    <!-- Error Alert -->
    <v-alert
      v-if="errorMessage"
      type="error"
      variant="tonal"
      density="compact"
      class="mb-4"
      closable
      @click:close="errorMessage = null"
    >
      {{ errorMessage }}
    </v-alert>

    <!-- Loading State -->
    <LoadingState v-if="crmStore.isLoading && crmStore.stages.length === 0" message="Memuat tahapan pipeline..." />

    <!-- Stages Table -->
    <v-card v-else class="rounded-lg border bg-surface" elevation="0">
      <v-table density="comfortable">
        <thead>
          <tr>
            <th class="text-caption font-weight-bold" style="width: 100px;">Urutan</th>
            <th class="text-caption font-weight-bold">Nama Tahapan Pipeline</th>
            <th class="text-caption font-weight-bold" style="width: 140px;">Status Default</th>
            <th class="text-caption font-weight-bold text-right" style="width: 140px;">Aksi</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="st in crmStore.stages" :key="st.id">
            <td class="font-weight-bold text-caption">
              <v-chip size="x-small" variant="tonal" color="primary">
                #{{ st.sequence }}
              </v-chip>
            </td>
            <td>
              <div class="font-weight-bold text-body-2">{{ st.name }}</div>
            </td>
            <td>
              <v-chip
                v-if="st.isDefault"
                size="x-small"
                color="primary"
                variant="flat"
                class="font-weight-bold"
              >
                Default Awal
              </v-chip>
              <span v-else class="text-caption text-medium-emphasis">-</span>
            </td>
            <td class="text-right">
              <div class="d-flex ga-1 justify-end">
                <v-btn
                  v-if="canManage"
                  icon="mdi-pencil-outline"
                  size="small"
                  variant="text"
                  color="primary"
                  @click="openEditModal(st)"
                />
                <v-btn
                  v-if="canManage"
                  icon="mdi-delete-outline"
                  size="small"
                  variant="text"
                  color="error"
                  :disabled="st.isDefault"
                  @click="openDeleteModal(st)"
                />
              </div>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <!-- Modals -->
    <PipelineStageModal
      v-model="isModalOpen"
      :stage="selectedStageForEdit"
      @saved="loadStages"
    />

    <ConfirmDialog
      v-model="isDeleteModalOpen"
      title="Konfirmasi Hapus Tahapan Pipeline"
      :message="`Apakah Anda yakin ingin menghapus tahapan '${stageToDelete?.name}'? Tindakan ini hanya diizinkan jika tidak ada peluang aktif pada tahapan ini.`"
      confirm-text="Ya, Hapus"
      confirm-color="error"
      @confirm="handleConfirmDelete"
    />
  </div>
</template>
