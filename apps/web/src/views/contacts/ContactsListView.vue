<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContactListItemDto } from '@nusa-erp/core-manifest';
import { useContactsStore, type ContactsQueryParams } from '@/stores/contacts';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ContactFormModal from './ContactFormModal.vue';

const route = useRoute();
const router = useRouter();
const contactsStore = useContactsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

// Filter options
type FilterPreset = 'all' | 'customer' | 'vendor' | 'person' | 'company' | 'archived';
const activePreset = ref<FilterPreset>('all');
const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua', icon: 'mdi-view-list' },
  { id: 'customer', label: 'Pelanggan', icon: 'mdi-account-cash-outline' },
  { id: 'vendor', label: 'Vendor', icon: 'mdi-truck-outline' },
  { id: 'company', label: 'Perusahaan', icon: 'mdi-domain' },
  { id: 'person', label: 'Individu', icon: 'mdi-account-outline' },
  { id: 'archived', label: 'Arsip', icon: 'mdi-archive-outline' },
];

const searchQuery = ref('');
const sortBy = ref<'name' | 'createdAt' | 'type'>('name');
const sortOrder = ref<'asc' | 'desc'>('asc');
const currentPage = ref(1);
const pageSize = ref(20);

// Modals
const isFormModalOpen = ref(false);
const selectedContactForEdit = ref<any | null>(null);

const isArchiveModalOpen = ref(false);
const contactToArchiveOrRestore = ref<ContactListItemDto | null>(null);
const archiveActionType = ref<'archive' | 'restore'>('archive');

// Permission checks
const canCreate = computed(() => authStore.hasPermission('contacts.create'));
const canUpdate = computed(() => authStore.hasPermission('contacts.update'));
const canArchive = computed(() => authStore.hasPermission('contacts.archive'));

// Table columns
const columns: DataTableColumn[] = [
  { key: 'name', label: 'Nama Kontak', sortable: true },
  { key: 'type', label: 'Tipe', width: '120px', sortable: true },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Telepon / HP' },
  { key: 'primaryCity', label: 'Kota / Lokasi' },
  { key: 'isActive', label: 'Status', width: '110px', align: 'center' },
];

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

// Watch route query e.g. /contacts?filter=customer
watch(
  () => route.query.filter,
  (filter) => {
    if (filter === 'customer' || filter === 'vendor') {
      activePreset.value = filter;
    } else {
      activePreset.value = 'all';
    }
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

function openCreateModal() {
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-new',
    title: 'Kontak Baru',
    icon: 'mdi-account-plus-outline',
    path: '/contacts/new',
    closable: true,
  });
  router.push('/contacts/new');
}

function openEditModal(contact: ContactListItemDto) {
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-edit',
    recordId: contact.id,
    title: `Edit: ${contact.name}`,
    icon: 'mdi-account-edit-outline',
    path: `/contacts/${contact.id}/edit`,
    closable: true,
  });
  router.push(`/contacts/${contact.id}/edit`);
}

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

function openContactDetail(contact: ContactListItemDto) {
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-detail',
    recordId: contact.id,
    title: contact.name,
    icon: contact.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain',
    path: `/contacts/${contact.id}`,
    closable: true,
  });

  router.push(`/contacts/${contact.id}`);
}

onMounted(() => {
  contactsStore.fetchCompanyOptions();
});
</script>

<template>
  <div class="contacts-list-container">
    <!-- Header Section -->
    <header class="contacts-header">
      <div class="header-main-row">
        <div>
          <h1 class="page-title">Direktori Kontak & Mitra Bisnis</h1>
          <p class="page-subtitle">
            Pusat master data pelanggan, vendor, rekanan, dan personil perusahaan.
          </p>
        </div>

        <div class="header-actions">
          <v-btn
            v-if="canCreate"
            color="#79A88B"
            theme="dark"
            rounded="lg"
            elevation="0"
            prepend-icon="mdi-plus"
            class="text-none font-weight-medium"
            @click="openCreateModal"
          >
            Tambah Kontak
          </v-btn>
        </div>
      </div>

      <!-- Toolbar Row: Filter Chips & Search Bar -->
      <div class="toolbar-row">
        <FilterToolbar
          v-model="activePreset"
          :options="filterOptions"
          @change="onFilterChange"
        />

        <SearchField
          v-model="searchQuery"
          placeholder="Cari nama, email, atau telepon..."
          :loading="contactsStore.isLoading"
          @search="onSearch"
        />
      </div>
    </header>

    <!-- Error Banner -->
    <div v-if="contactsStore.error" class="alert-banner">
      <v-icon icon="mdi-alert-circle-outline" size="18" color="#C65E5E" class="mr-2" />
      <span>{{ contactsStore.error }}</span>
      <v-btn
        variant="text"
        size="small"
        color="#79A88B"
        class="text-none ml-auto"
        @click="loadData"
      >
        Coba Lagi
      </v-btn>
    </div>

    <!-- Reusable Data Table -->
    <main class="table-content-area">
      <DataTable
        :columns="columns"
        :rows="contactsStore.contacts"
        :loading="contactsStore.isLoading"
        :total="contactsStore.total"
        :page="contactsStore.page"
        :limit="contactsStore.limit"
        :sort-by="sortBy"
        :sort-order="sortOrder"
        empty-title="Belum Ada Kontak Ditemukan"
        empty-description="Tidak ditemukan kontak yang sesuai dengan filter atau kata kunci pencarian Anda."
        :empty-action-label="canCreate ? 'Tambah Kontak Baru' : undefined"
        @sort="onSort"
        @update:page="currentPage = $event; loadData()"
        @update:limit="pageSize = $event; currentPage = 1; loadData()"
        @row-click="openContactDetail"
        @empty-action="openCreateModal"
      >
        <!-- Custom Cell: Name -->
        <template #cell:name="{ item }">
          <div class="contact-name-cell">
            <div class="contact-avatar" :class="item.type === 'PERSON' ? 'avatar-person' : 'avatar-company'">
              <v-icon
                :icon="item.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain'"
                size="16"
              />
            </div>
            <div>
              <div class="contact-title">{{ item.name }}</div>
              <div v-if="item.parentContactName" class="contact-subtitle">
                <v-icon icon="mdi-office-building-marker-outline" size="12" class="mr-1" />
                {{ item.parentContactName }}
              </div>
            </div>
          </div>
        </template>

        <!-- Custom Cell: Type -->
        <template #cell:type="{ item }">
          <span class="type-pill" :class="item.type === 'PERSON' ? 'type-person' : 'type-company'">
            {{ item.type === 'PERSON' ? 'Individu' : 'Perusahaan' }}
          </span>
        </template>

        <!-- Custom Cell: Phone -->
        <template #cell:phone="{ item }">
          <span v-if="item.mobile || item.phone" class="phone-text">
            {{ item.mobile || item.phone }}
          </span>
          <span v-else class="text-muted">-</span>
        </template>

        <!-- Custom Cell: Status -->
        <template #cell:isActive="{ item }">
          <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
        </template>

        <!-- Actions Slot -->
        <template #actions="{ item }">
          <div class="actions-group">
            <v-btn
              v-if="canUpdate"
              icon="mdi-pencil-outline"
              size="x-small"
              variant="text"
              color="#63776B"
              title="Ubah Kontak"
              @click.stop="openEditModal(item)"
            />
            <v-btn
              v-if="canArchive"
              :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
              size="x-small"
              variant="text"
              :color="item.isActive ? '#819187' : '#438A65'"
              :title="item.isActive ? 'Arsipkan Kontak' : 'Aktifkan Kembali'"
              @click.stop="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
            />
          </div>
        </template>
      </DataTable>
    </main>

    <!-- Create / Edit Modal -->
    <ContactFormModal
      v-model="isFormModalOpen"
      :contact="selectedContactForEdit"
      @saved="loadData"
    />

    <!-- Archive / Restore Confirmation Dialog -->
    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Konfirmasi Arsip Kontak' : 'Pulihkan Kontak'"
      :message="archiveActionType === 'archive'
        ? `Apakah Anda yakin ingin mengarsipkan kontak '${contactToArchiveOrRestore?.name}'? Kontak tidak akan dihapus permanen dan dapat dipulihkan sewaktu-waktu.`
        : `Apakah Anda yakin ingin mengaktifkan kembali kontak '${contactToArchiveOrRestore?.name}' ke status aktif?`"
      :confirm-text="archiveActionType === 'archive' ? 'Ya, Arsipkan' : 'Ya, Pulihkan'"
      :color="archiveActionType === 'archive' ? '#C65E5E' : '#79A88B'"
      :icon="archiveActionType === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
      :loading="contactsStore.isSaving"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.contacts-list-container {
  min-height: 100%;
  background-color: var(--erp-background, #FAFAF6);
}

.contacts-header {
  padding: 20px 24px 16px;
  background-color: var(--erp-surface, #FFFFFF);
  border-bottom: 1px solid var(--erp-border, #E4EAE3);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.header-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.page-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary, #344C40);
  margin: 0;
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary, #63776B);
  margin: 4px 0 0 0;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.table-content-area {
  padding: 20px 24px;
}

.alert-banner {
  margin: 16px 24px 0;
  display: flex;
  align-items: center;
  padding: 10px 16px;
  background-color: var(--erp-status-error-bg, #FAEEEE);
  border: 1px solid rgba(198, 94, 94, 0.2);
  border-radius: var(--erp-radius-md, 8px);
  color: #C65E5E;
  font-size: 13px;
}

.contact-name-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.contact-avatar {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.avatar-person {
  background-color: var(--erp-primary-soft, #EAF3EB);
  color: var(--erp-primary, #79A88B);
}

.avatar-company {
  background-color: #ECF4F8;
  color: #4E88A8;
}

.contact-title {
  font-weight: 600;
  color: var(--erp-text-primary, #344C40);
}

.contact-subtitle {
  font-size: 11px;
  color: var(--erp-text-muted, #819187);
  display: flex;
  align-items: center;
}

.type-pill {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 12px;
}

.type-person {
  background-color: var(--erp-primary-soft, #EAF3EB);
  color: var(--erp-text-primary, #344C40);
}

.type-company {
  background-color: #ECF4F8;
  color: #2F6482;
}

.phone-text {
  font-family: inherit;
  font-size: 13px;
}

.text-muted {
  color: var(--erp-text-muted, #819187);
}

.actions-group {
  display: flex;
  align-items: center;
  gap: 4px;
  justify-content: flex-end;
}
</style>
