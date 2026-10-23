<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContactListItemDto } from '@nusa-erp/core-manifest';
import { useContactsStore, type ContactsQueryParams } from '@/stores/contacts';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

const route = useRoute();
const contactsStore = useContactsStore();
const authStore = useAuthStore();
const openTab = useTabNavigation('contacts');

type FilterPreset = 'all' | 'customer' | 'vendor' | 'person' | 'company' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'customer', label: 'Pelanggan' },
  { id: 'vendor', label: 'Vendor' },
  { id: 'company', label: 'Perusahaan' },
  { id: 'person', label: 'Individu' },
  { id: 'archived', label: 'Arsip' },
];

const searchQuery = ref('');
const sortBy = ref<'name' | 'createdAt' | 'type'>('name');
const sortOrder = ref<'asc' | 'desc'>('asc');
const currentPage = ref(1);
const pageSize = ref(20);

const isArchiveModalOpen = ref(false);
const contactToArchiveOrRestore = ref<ContactListItemDto | null>(null);
const archiveActionType = ref<'archive' | 'restore'>('archive');

const canCreate = computed(() => authStore.hasPermission('contacts.create'));
const canUpdate = computed(() => authStore.hasPermission('contacts.update'));
const canArchive = computed(() => authStore.hasPermission('contacts.archive'));

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Nama', sortable: true },
  { key: 'type', label: 'Jenis', width: '120px', sortable: true },
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Telepon', width: '160px' },
  { key: 'primaryCity', label: 'Kota', width: '160px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const isFiltered = computed(() => Boolean(searchQuery.value.trim()) || activePreset.value !== 'all');

function buildQueryParams(): ContactsQueryParams {
  const params: ContactsQueryParams = {
    search: searchQuery.value.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
    page: currentPage.value,
    limit: pageSize.value,
  };

  switch (activePreset.value) {
    case 'customer':
      params.isCustomer = true;
      params.isActive = true;
      break;
    case 'vendor':
      params.isVendor = true;
      params.isActive = true;
      break;
    case 'person':
      params.type = 'PERSON';
      params.isActive = true;
      break;
    case 'company':
      params.type = 'COMPANY';
      params.isActive = true;
      break;
    case 'archived':
      params.isActive = false;
      break;
    case 'all':
    default:
      params.isActive = true;
      break;
  }

  return params;
}

async function loadData() {
  await contactsStore.fetchContacts(buildQueryParams());
}

// Route query presets, e.g. /contacts?filter=customer
watch(
  () => route.query.filter,
  (filter) => {
    activePreset.value = filter === 'customer' || filter === 'vendor' ? filter : 'all';
    currentPage.value = 1;
    loadData();
  },
  { immediate: true },
);

function onFilterChange(val: string) {
  activePreset.value = val as FilterPreset;
  currentPage.value = 1;
  loadData();
}

function onSearch(query: string) {
  searchQuery.value = query;
  currentPage.value = 1;
  loadData();
}

function onSort(columnKey: string) {
  if (sortBy.value === columnKey) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortBy.value = columnKey as 'name' | 'createdAt' | 'type';
    sortOrder.value = 'asc';
  }
  loadData();
}

function onPage(page: number) {
  currentPage.value = page;
  loadData();
}

function onLimit(limit: number) {
  pageSize.value = limit;
  currentPage.value = 1;
  loadData();
}

const openCreate = () => openTab('/contacts/new', 'Kontak Baru', 'mdi-account-plus-outline', 'contact-new');
const openEdit = (c: ContactListItemDto) => openTab(`/contacts/${c.id}/edit`, `Ubah ${c.name}`, 'mdi-account-edit-outline', 'contact-edit', c.id);
const openContactDetail = (c: ContactListItemDto) =>
  openTab(`/contacts/${c.id}`, c.name, c.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain', 'contact-detail', c.id);

function openArchiveModal(contact: ContactListItemDto, action: 'archive' | 'restore') {
  contactToArchiveOrRestore.value = contact;
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

async function handleConfirmArchive() {
  if (!contactToArchiveOrRestore.value) return;
  const id = contactToArchiveOrRestore.value.id;

  if (archiveActionType.value === 'archive') {
    await contactsStore.archiveContact(id);
  } else {
    await contactsStore.restoreContact(id);
  }

  isArchiveModalOpen.value = false;
  contactToArchiveOrRestore.value = null;
  loadData();
}

onMounted(() => {
  contactsStore.fetchCompanyOptions();
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Kontak" subtitle="Pelanggan, vendor, dan narahubung yang dipakai di penjualan, pembelian, dan penagihan.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openCreate">Kontak Baru</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="onFilterChange">
      <template #append>
        <SearchField v-model="searchQuery" placeholder="Cari nama, e-mail, atau telepon…" :loading="contactsStore.isLoading" @search="onSearch" />
      </template>
    </FilterToolbar>

    <v-alert v-if="contactsStore.error" type="error" variant="tonal" density="compact" class="mb-4">
      <div class="alert-row">
        <span>{{ contactsStore.error }}</span>
        <v-btn variant="text" size="small" class="text-none" @click="loadData">Coba lagi</v-btn>
      </div>
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="contactsStore.contacts"
      :loading="contactsStore.isLoading"
      :total="contactsStore.total"
      :page="contactsStore.page"
      :limit="contactsStore.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-card-account-phone-outline"
      :empty-title="isFiltered ? 'Tidak ada kontak yang cocok' : 'Belum ada kontak'"
      :empty-description="isFiltered ? 'Ubah kata kunci atau filter.' : 'Tambahkan pelanggan atau vendor pertama.'"
      :empty-action-label="canCreate && !isFiltered ? 'Kontak Baru' : undefined"
      @sort="onSort"
      @update:page="onPage"
      @update:limit="onLimit"
      @row-click="openContactDetail"
      @empty-action="openCreate"
    >
      <template #cell:name="{ item }">
        <div class="wp-strong">{{ item.name }}</div>
        <div v-if="item.parentContactName" class="wp-muted">{{ item.parentContactName }}</div>
      </template>
      <template #cell:type="{ item }">{{ item.type === 'PERSON' ? 'Individu' : 'Perusahaan' }}</template>
      <template #cell:email="{ item }">
        <span v-if="item.email" class="ellipsis" :title="item.email">{{ item.email }}</span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:phone="{ item }">
        <span v-if="item.mobile || item.phone" class="wp-num">{{ item.mobile || item.phone }}</span>
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:isActive="{ item }">
        <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
      </template>

      <template v-if="canUpdate || canArchive" #actions="{ item }">
        <div class="row-actions">
          <v-tooltip v-if="canUpdate" text="Ubah" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" :aria-label="`Ubah ${item.name}`" @click.stop="openEdit(item)" />
            </template>
          </v-tooltip>
          <v-tooltip v-if="canArchive" :text="item.isActive ? 'Arsipkan' : 'Pulihkan'" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
                size="small"
                variant="text"
                :aria-label="`${item.isActive ? 'Arsipkan' : 'Pulihkan'} ${item.name}`"
                @click.stop="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Arsipkan kontak?' : 'Pulihkan kontak?'"
      :message="
        archiveActionType === 'archive'
          ? `Kontak ${contactToArchiveOrRestore?.name} tidak lagi muncul di daftar aktif. Transaksi dan riwayatnya tetap tersimpan, dan kontak dapat dipulihkan kapan saja.`
          : `Kontak ${contactToArchiveOrRestore?.name} kembali aktif dan dapat dipakai di semua modul.`
      "
      :confirm-text="archiveActionType === 'archive' ? 'Arsipkan' : 'Pulihkan'"
      :color="archiveActionType === 'archive' ? 'error' : 'primary'"
      :icon="archiveActionType === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
      :loading="contactsStore.isSaving"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.alert-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}

.ellipsis {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
</style>
