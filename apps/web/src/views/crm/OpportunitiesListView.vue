<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import OpportunityFormModal from './OpportunityFormModal.vue';
import OpportunityLostModal from './OpportunityLostModal.vue';

const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// Filter Presets
type FilterPreset = 'all' | 'won' | 'lost' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Peluang Aktif', icon: 'mdi-handshake-outline' },
  { id: 'won', label: 'Menang (Won)', icon: 'mdi-trophy-outline' },
  { id: 'lost', label: 'Kalah (Lost)', icon: 'mdi-close-circle-outline' },
  { id: 'archived', label: 'Arsip', icon: 'mdi-archive-outline' },
];

const searchQuery = ref('');
const selectedStageId = ref<string>('');
const selectedPriority = ref<string>('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

// Modals
const isFormModalOpen = ref(false);
const selectedOppForEdit = ref<CrmRecordListItemDto | null>(null);

const isLostModalOpen = ref(false);
const selectedOppForLost = ref<CrmRecordListItemDto | null>(null);

// Permissions
const canCreate = computed(() => authStore.hasPermission('crm.create'));
const canUpdate = computed(() => authStore.hasPermission('crm.update'));

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Judul Peluang / PIC', sortable: true },
  { key: 'stageName', label: 'Tahapan Pipeline' },
  { key: 'expectedRevenue', label: 'Estimasi Nilai', align: 'right', sortable: true },
  { key: 'probability', label: 'Probabilitas', align: 'center', width: '120px' },
  { key: 'expectedClosingDate', label: 'Target Closing', width: '130px' },
  { key: 'status', label: 'Status', align: 'center', width: '110px' },
];

const stageSelectItems = computed(() => {
  return [
    { value: '', title: 'Semua Tahapan' },
    ...crmStore.stages.map((s) => ({ value: s.id, title: s.name })),
  ];
});

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    stageId: selectedStageId.value || undefined,
    priority: selectedPriority.value || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  switch (activePreset.value) {
    case 'won':
      params.status = 'WON';
      break;
    case 'lost':
      params.status = 'LOST';
      break;
    case 'archived':
      params.status = 'ARCHIVED';
      break;
    default:
      params.status = 'ACTIVE';
      break;
  }

  return params;
}

async function loadData() {
  if (crmStore.stages.length === 0) {
    await crmStore.fetchStages();
  }
  await crmStore.fetchOpportunities(buildQueryParams());
}

onMounted(() => {
  loadData();
});

watch([activePreset, selectedStageId, selectedPriority], () => {
  currentPage.value = 1;
  loadData();
});

function handleSearch(q: string) {
  searchQuery.value = q;
  currentPage.value = 1;
  loadData();
}

function handleSort(columnKey: string) {
  if (sortBy.value === columnKey) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = columnKey;
    sortOrder.value = 'asc';
  }
  loadData();
}

function handlePageChange(page: number) {
  currentPage.value = page;
  loadData();
}

function handleLimitChange(limit: number) {
  pageSize.value = limit;
  currentPage.value = 1;
  loadData();
}

function openCreateModal() {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-new',
    title: 'Peluang Baru',
    icon: 'mdi-plus-circle-outline',
    path: '/crm/opportunities/new',
    closable: true,
  });
  router.push('/crm/opportunities/new');
}

function openEditModal(opp: CrmRecordListItemDto) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-edit',
    recordId: opp.id,
    title: `Edit: ${opp.title}`,
    icon: 'mdi-pencil-outline',
    path: `/crm/opportunities/${opp.id}/edit`,
    closable: true,
  });
  router.push(`/crm/opportunities/${opp.id}/edit`);
}

function openLostModal(opp: CrmRecordListItemDto) {
  selectedOppForLost.value = opp;
  isLostModalOpen.value = true;
}

async function handleMarkWon(opp: CrmRecordListItemDto) {
  await crmStore.markOpportunityWon(opp.id);
  loadData();
}

async function handleReopen(opp: CrmRecordListItemDto) {
  await crmStore.reopenOpportunity(opp.id);
  loadData();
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

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}
</script>

<template>
  <div class="pa-6" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Page Header -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-6">
      <div>
        <h1 class="text-h5 font-weight-bold text-primary mb-1">Daftar Peluang Penjualan (Opportunities)</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Kelola proyek dan kesepakatan transaksi dari tahap kualifikasi hingga negosiasi kontrak final.
        </p>
      </div>

      <div class="d-flex ga-2">
        <v-btn
          variant="outlined"
          color="primary"
          prepend-icon="mdi-view-column-outline"
          class="text-none font-weight-medium rounded-lg"
          @click="router.push('/crm/pipeline')"
        >
          Lihat Papan Kanban
        </v-btn>
        <v-btn
          v-if="canCreate"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium rounded-lg"
          @click="openCreateModal"
        >
          Buat Peluang Baru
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

    <!-- Search & Filters Bar -->
    <v-card class="pa-4 mb-4 rounded-lg border bg-surface" elevation="0">
      <v-row dense align="center">
        <v-col cols="12" md="6">
          <SearchField
            v-model="searchQuery"
            placeholder="Cari judul peluang, nama pelanggan, email, atau no. telepon..."
            @search="handleSearch"
          />
        </v-col>

        <v-col cols="6" md="3">
          <v-select
            v-model="selectedStageId"
            :items="stageSelectItems"
            item-value="value"
            item-title="title"
            label="Tahapan Pipeline"
            variant="outlined"
            density="compact"
            hide-details
            clearable
          />
        </v-col>

        <v-col cols="6" md="3">
          <v-select
            v-model="selectedPriority"
            :items="[
              { value: '', title: 'Semua Prioritas' },
              { value: 'LOW', title: 'Rendah' },
              { value: 'MEDIUM', title: 'Sedang' },
              { value: 'HIGH', title: 'Tinggi' },
              { value: 'URGENT', title: 'Mendesak' },
            ]"
            item-value="value"
            item-title="title"
            label="Prioritas"
            variant="outlined"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
      </v-row>
    </v-card>

    <!-- Shared DataTable -->
    <DataTable
      :columns="columns"
      :rows="crmStore.opportunities"
      :total="crmStore.oppsMeta.total"
      :page="crmStore.oppsMeta.page"
      :limit="crmStore.oppsMeta.limit"
      :loading="crmStore.isLoading"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-title="Belum ada peluang penjualan"
      empty-description="Buat peluang baru atau konversikan prospek yang memenuhi kualifikasi."
      @sort="handleSort"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @row-click="openOppDetail"
    >
      <!-- Title & Contact Cell -->
      <template #cell:title="{ item }">
        <div class="font-weight-bold text-body-2 text-primary cursor-pointer" @click.stop="openOppDetail(item)">
          {{ item.title }}
        </div>
        <div class="text-caption text-medium-emphasis">
          {{ item.contactName || 'Tanpa Kontak Tertaut' }}
        </div>
      </template>

      <!-- Stage Cell -->
      <template #cell:stageName="{ item }">
        <v-chip size="x-small" variant="tonal" color="primary" class="font-weight-bold">
          {{ item.stageName || '-' }}
        </v-chip>
      </template>

      <!-- Expected Revenue Cell -->
      <template #cell:expectedRevenue="{ item }">
        <span class="font-weight-bold text-caption text-success">
          {{ formatIdr(item.expectedRevenue) }}
        </span>
      </template>

      <!-- Probability Cell -->
      <template #cell:probability="{ item }">
        <div class="d-flex align-center ga-2 justify-center">
          <v-progress-linear
            :model-value="item.probability"
            color="primary"
            height="5"
            rounded
            style="width: 50px;"
          />
          <span class="text-caption font-weight-bold">{{ item.probability }}%</span>
        </div>
      </template>

      <!-- Closing Date Cell -->
      <template #cell:expectedClosingDate="{ item }">
        <span class="text-caption text-medium-emphasis">
          {{ item.expectedClosingDate ? new Date(item.expectedClosingDate).toLocaleDateString('id-ID') : '-' }}
        </span>
      </template>

      <!-- Status Cell -->
      <template #cell:status="{ item }">
        <v-chip
          size="x-small"
          :color="item.status === 'WON' ? 'success' : item.status === 'LOST' ? 'error' : 'info'"
          variant="flat"
          class="font-weight-bold text-uppercase"
        >
          {{ item.status }}
        </v-chip>
      </template>

      <!-- Actions Column -->
      <template #actions="{ item }">
        <div class="d-flex ga-1 justify-end" @click.stop>
          <!-- Won Action -->
          <v-tooltip v-if="canUpdate && item.status === 'ACTIVE'" text="Tandai Menang (Won)" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-bind="tipProps"
                icon="mdi-trophy-outline"
                size="x-small"
                variant="text"
                color="success"
                @click="handleMarkWon(item)"
              />
            </template>
          </v-tooltip>

          <!-- Lost Action -->
          <v-tooltip v-if="canUpdate && item.status === 'ACTIVE'" text="Tandai Kalah (Lost)" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-bind="tipProps"
                icon="mdi-close-circle-outline"
                size="x-small"
                variant="text"
                color="error"
                @click="openLostModal(item)"
              />
            </template>
          </v-tooltip>

          <!-- Reopen Action -->
          <v-tooltip v-if="canUpdate && (item.status === 'WON' || item.status === 'LOST')" text="Buka Kembali" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-bind="tipProps"
                icon="mdi-refresh"
                size="x-small"
                variant="text"
                color="primary"
                @click="handleReopen(item)"
              />
            </template>
          </v-tooltip>

          <!-- Edit Action -->
          <v-tooltip text="Edit Peluang" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-if="canUpdate"
                v-bind="tipProps"
                icon="mdi-pencil-outline"
                size="x-small"
                variant="text"
                color="primary"
                @click="openEditModal(item)"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
    </DataTable>

    <!-- Modals -->
    <OpportunityFormModal
      v-model="isFormModalOpen"
      :opportunity="selectedOppForEdit"
      @saved="loadData"
    />

    <OpportunityLostModal
      v-model="isLostModalOpen"
      :opportunity="selectedOppForLost"
      @confirmed="loadData"
    />
  </div>
</template>

<style scoped>
.cursor-pointer {
  cursor: pointer;
}
</style>
