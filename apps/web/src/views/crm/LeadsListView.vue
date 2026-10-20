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
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LeadFormModal from './LeadFormModal.vue';
import ConvertLeadModal from './ConvertLeadModal.vue';

const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

// Filter Presets
type FilterPreset = 'all' | 'high_priority' | 'with_revenue' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua Prospek Aktif', icon: 'mdi-account-filter-outline' },
  { id: 'high_priority', label: 'Prioritas Tinggi', icon: 'mdi-flag-outline' },
  { id: 'with_revenue', label: 'Potensi Nilai Tinggi', icon: 'mdi-currency-usd' },
  { id: 'archived', label: 'Arsip', icon: 'mdi-archive-outline' },
];

const searchQuery = ref('');
const selectedPriority = ref<string>('');
const selectedSource = ref<string>('');
const sortBy = ref<string>('createdAt');
const sortOrder = ref<'asc' | 'desc'>('desc');
const currentPage = ref(1);
const pageSize = ref(20);

// Modals
const isFormModalOpen = ref(false);
const selectedLeadForEdit = ref<CrmRecordListItemDto | null>(null);

const isConvertModalOpen = ref(false);
const selectedLeadForConvert = ref<CrmRecordListItemDto | null>(null);

const isArchiveModalOpen = ref(false);
const leadToArchive = ref<CrmRecordListItemDto | null>(null);

// Permissions
const canCreate = computed(() => authStore.hasPermission('crm.create'));
const canUpdate = computed(() => authStore.hasPermission('crm.update'));
const canArchive = computed(() => authStore.hasPermission('crm.archive'));

const columns: DataTableColumn[] = [
  { key: 'title', label: 'Judul Prospek', sortable: true },
  { key: 'contactName', label: 'Kontak / Calon Klien' },
  { key: 'source', label: 'Sumber' },
  { key: 'expectedRevenue', label: 'Estimasi Nilai', align: 'right', sortable: true },
  { key: 'priority', label: 'Prioritas', align: 'center', width: '110px' },
  { key: 'createdAt', label: 'Dibuat', width: '130px' },
];

function buildQueryParams() {
  const params: any = {
    search: searchQuery.value.trim() || undefined,
    priority: selectedPriority.value || undefined,
    source: selectedSource.value || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  switch (activePreset.value) {
    case 'high_priority':
      params.priority = 'HIGH';
      params.status = 'ACTIVE';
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
  await crmStore.fetchLeads(buildQueryParams());
}

onMounted(() => {
  loadData();
});

watch([activePreset, selectedPriority, selectedSource], () => {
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
    viewId: 'lead-new',
    title: 'Lead Baru',
    icon: 'mdi-account-plus-outline',
    path: '/crm/leads/new',
    closable: true,
  });
  router.push('/crm/leads/new');
}

function openEditModal(lead: CrmRecordListItemDto) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'lead-edit',
    recordId: lead.id,
    title: `Edit: ${lead.title}`,
    icon: 'mdi-account-edit-outline',
    path: `/crm/leads/${lead.id}/edit`,
    closable: true,
  });
  router.push(`/crm/leads/${lead.id}/edit`);
}

function openConvertModal(lead: CrmRecordListItemDto) {
  selectedLeadForConvert.value = lead;
  isConvertModalOpen.value = true;
}

function openArchiveModal(lead: CrmRecordListItemDto) {
  leadToArchive.value = lead;
  isArchiveModalOpen.value = true;
}

async function handleConfirmArchive() {
  if (!leadToArchive.value) return;
  await crmStore.archiveLead(leadToArchive.value.id);
  isArchiveModalOpen.value = false;
  leadToArchive.value = null;
  loadData();
}

function openLeadDetail(lead: CrmRecordListItemDto) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'lead-detail',
    recordId: lead.id,
    title: `Lead: ${lead.title}`,
    icon: 'mdi-account-filter-outline',
    path: `/crm/leads/${lead.id}`,
    closable: true,
  });
  router.push(`/crm/leads/${lead.id}`);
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
        <h1 class="text-h5 font-weight-bold text-primary mb-1">Manajemen Prospek (Leads)</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Kumpulkan, kualifikasi calon pelanggan, dan konversikan prospek potensial menjadi peluang transaksi.
        </p>
      </div>

      <div class="d-flex ga-2">
        <v-btn
          v-if="canCreate"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none font-weight-medium rounded-lg"
          @click="openCreateModal"
        >
          Tambah Prospek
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
            placeholder="Cari judul prospek, nama kontak, email, atau no. telepon..."
            @search="handleSearch"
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

        <v-col cols="6" md="3">
          <v-select
            v-model="selectedSource"
            :items="[
              { value: '', title: 'Semua Sumber' },
              { value: 'Website', title: 'Website' },
              { value: 'Referral', title: 'Referral' },
              { value: 'Exhibition', title: 'Exhibition' },
              { value: 'Cold Call', title: 'Cold Call' },
              { value: 'Social Media', title: 'Social Media' },
            ]"
            item-value="value"
            item-title="title"
            label="Sumber (Source)"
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
      :rows="crmStore.leads"
      :total="crmStore.leadsMeta.total"
      :page="crmStore.leadsMeta.page"
      :limit="crmStore.leadsMeta.limit"
      :loading="crmStore.isLoading"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-title="Belum ada data prospek"
      empty-description="Mulai tambahkan prospek bisnis potensial untuk melacak jalur kesepakatan penjualan."
      @sort="handleSort"
      @update:page="handlePageChange"
      @update:limit="handleLimitChange"
      @row-click="openLeadDetail"
    >
      <!-- Title & Contact Cell -->
      <template #cell:title="{ item }">
        <div class="font-weight-bold text-body-2 text-primary cursor-pointer" @click.stop="openLeadDetail(item)">
          {{ item.title }}
        </div>
        <div v-if="item.email || item.phone" class="text-caption text-medium-emphasis">
          {{ item.email }} {{ item.phone ? `• ${item.phone}` : '' }}
        </div>
      </template>

      <!-- Expected Revenue Cell -->
      <template #cell:expectedRevenue="{ item }">
        <span class="font-weight-bold text-caption text-success">
          {{ formatIdr(item.expectedRevenue) }}
        </span>
      </template>

      <!-- Priority Cell -->
      <template #cell:priority="{ item }">
        <v-chip
          size="x-small"
          :color="
            item.priority === 'URGENT'
              ? 'error'
              : item.priority === 'HIGH'
              ? 'warning'
              : item.priority === 'MEDIUM'
              ? 'info'
              : 'secondary'
          "
          variant="flat"
          class="font-weight-bold"
        >
          {{ item.priority }}
        </v-chip>
      </template>

      <!-- Created Date Cell -->
      <template #cell:createdAt="{ item }">
        <span class="text-caption text-medium-emphasis">
          {{ new Date(item.createdAt).toLocaleDateString('id-ID') }}
        </span>
      </template>

      <!-- Actions Column -->
      <template #actions="{ item }">
        <div class="d-flex ga-1 justify-end" @click.stop>
          <v-tooltip text="Konversi ke Peluang (Opportunity)" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-if="canUpdate && item.status !== 'ARCHIVED'"
                v-bind="tipProps"
                icon="mdi-transit-connection-variant"
                size="x-small"
                variant="text"
                color="success"
                @click="openConvertModal(item)"
              />
            </template>
          </v-tooltip>

          <v-tooltip text="Edit Prospek" location="top">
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

          <v-tooltip text="Arsipkan Prospek" location="top">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-if="canArchive && item.status !== 'ARCHIVED'"
                v-bind="tipProps"
                icon="mdi-archive-outline"
                size="x-small"
                variant="text"
                color="secondary"
                @click="openArchiveModal(item)"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
    </DataTable>

    <!-- Modals -->
    <LeadFormModal
      v-model="isFormModalOpen"
      :lead="selectedLeadForEdit"
      @saved="loadData"
    />

    <ConvertLeadModal
      v-model="isConvertModalOpen"
      :lead="selectedLeadForConvert"
      @converted="loadData"
    />

    <ConfirmDialog
      v-model="isArchiveModalOpen"
      title="Konfirmasi Arsipkan Prospek"
      :message="`Apakah Anda yakin ingin mengarsipkan prospek '${leadToArchive?.title}'? Data prospek akan disembunyikan dari daftar aktif.`"
      confirm-text="Ya, Arsipkan"
      confirm-color="secondary"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.cursor-pointer {
  cursor: pointer;
}
</style>
