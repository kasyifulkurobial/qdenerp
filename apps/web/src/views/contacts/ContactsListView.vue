<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useViewModeSwitch } from '@/composables/useViewModeSwitch';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import type { ContactListItemDto, TagDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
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
  { id: 'all', label: 'All' },
  { id: 'customer', label: 'Customers' },
  { id: 'vendor', label: 'Vendors' },
  { id: 'company', label: 'Companies' },
  { id: 'person', label: 'Individuals' },
  { id: 'archived', label: 'Archived' },
];

const searchQuery = ref('');
const tagFilter = ref<string | null>(null);
const availableTags = ref<TagDto[]>([]);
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
  { key: 'name', label: 'Name', sortable: true },
  { key: 'type', label: 'Type', width: '120px', sortable: true },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone', width: '160px' },
  { key: 'primaryCity', label: 'City', width: '160px' },
  { key: 'tags', label: 'Tags', width: '200px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const isFiltered = computed(() => Boolean(searchQuery.value.trim()) || activePreset.value !== 'all' || Boolean(tagFilter.value));

function buildQueryParams(): ContactsQueryParams {
  const params: ContactsQueryParams = {
    search: searchQuery.value.trim() || undefined,
    tagId: tagFilter.value || undefined,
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

function onTagFilter() {
  currentPage.value = 1;
  void loadData();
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

// View mode lives in the query (?view=grid) and switches inside the active tab.
const switchMode = useViewModeSwitch();
const viewMode = computed<ViewMode>(() => (route.query.view === 'grid' ? 'grid' : 'list'));
function onViewChange(mode: ViewMode) {
  const query = { ...route.query } as Record<string, string>;
  if (mode === 'grid') query.view = 'grid';
  else delete query.view;
  const qs = new URLSearchParams(query).toString();
  switchMode(qs ? `${route.path}?${qs}` : route.path);
}
const sortOptions = [
  { title: 'Name', value: 'name' },
  { title: 'Type', value: 'type' },
  { title: 'Newest', value: 'createdAt' },
];
function onSortSelect(key: 'name' | 'createdAt' | 'type') {
  sortBy.value = key;
  sortOrder.value = key === 'createdAt' ? 'desc' : 'asc';
  currentPage.value = 1;
  void loadData();
}

const openCreate = () => openTab('/contacts/new', 'New Contact', 'mdi-account-plus-outline', 'contact-new');
const openEdit = (c: ContactListItemDto) => openTab(`/contacts/${c.id}/edit`, `Edit ${c.name}`, 'mdi-account-edit-outline', 'contact-edit', c.id);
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
  commercialApi.listTags().then((tags) => (availableTags.value = tags)).catch(() => undefined);
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Contacts" subtitle="Customers, vendors and contact persons used in sales, purchasing and invoicing.">
      <template #actions>
        <v-btn v-if="canCreate" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openCreate">New contact</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="activePreset" :options="filterOptions" class="mb-4" @change="onFilterChange">
      <template #append>
        <v-select
          v-if="viewMode === 'grid'"
          :model-value="sortBy"
          :items="sortOptions"
          aria-label="Sort by"
          hide-details
          variant="outlined"
          density="compact"
          class="sort-select"
          @update:model-value="onSortSelect"
        />
        <v-select
          v-model="tagFilter"
          :items="availableTags"
          item-value="id"
          item-title="name"
          placeholder="All tags"
          aria-label="Filter by tag"
          clearable
          hide-details
          variant="outlined"
          density="compact"
          class="tag-filter"
          @update:model-value="onTagFilter"
        />
        <SearchField v-model="searchQuery" placeholder="Search name, email or phone…" :loading="contactsStore.isLoading" @search="onSearch" />
        <ViewSwitcher :model-value="viewMode" :available-views="['list', 'grid']" @update:model-value="onViewChange" />
      </template>
    </FilterToolbar>

    <v-alert v-if="contactsStore.error" type="error" variant="tonal" density="compact" class="mb-4">
      <div class="alert-row">
        <span>{{ contactsStore.error }}</span>
        <v-btn variant="text" size="small" class="text-none" @click="loadData">Try again</v-btn>
      </div>
    </v-alert>

    <template v-if="viewMode === 'grid'">
      <div v-if="contactsStore.isLoading && contactsStore.contacts.length === 0" class="contact-grid" aria-busy="true">
        <v-skeleton-loader v-for="n in 8" :key="n" type="article" class="contact-skeleton" />
      </div>
      <div v-else-if="contactsStore.contacts.length === 0" class="wp-empty contact-empty">
        <v-icon icon="mdi-card-account-phone-outline" size="40" />
        <div class="wp-strong">{{ isFiltered ? 'No matching contacts' : 'No contacts yet' }}</div>
        <div class="wp-muted">{{ isFiltered ? 'Change the search or filter.' : 'Add your first customer or vendor.' }}</div>
        <v-btn v-if="canCreate && !isFiltered" color="primary" elevation="0" class="text-none mt-2" @click="openCreate">New contact</v-btn>
      </div>
      <div v-else class="contact-grid" :class="{ 'is-loading': contactsStore.isLoading }">
        <article
          v-for="item in contactsStore.contacts"
          :key="item.id"
          class="contact-card"
          :class="{ 'is-archived': !item.isActive }"
          tabindex="0"
          :aria-label="`Open ${item.name}`"
          @click="openContactDetail(item)"
          @keydown.enter.self="openContactDetail(item)"
        >
          <div class="contact-card-head">
            <span class="contact-avatar" aria-hidden="true">
              <v-icon :icon="item.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain'" size="22" />
            </span>
            <div class="contact-heading">
              <div class="contact-name wp-strong" :title="item.name">{{ item.name }}</div>
              <div class="contact-sub wp-muted" :title="item.parentContactName || undefined">
                {{ item.type === 'PERSON' ? 'Individual' : 'Company' }}<template v-if="item.parentContactName"> · {{ item.parentContactName }}</template>
              </div>
            </div>
            <div v-if="canUpdate || canArchive" class="row-actions">
              <v-btn v-if="canUpdate" icon="mdi-pencil-outline" size="small" variant="text" title="Edit" :aria-label="`Edit ${item.name}`" @click.stop="openEdit(item)" />
              <v-btn
                v-if="canArchive"
                :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
                size="small"
                variant="text"
                :title="item.isActive ? 'Archive' : 'Restore'"
                :aria-label="`${item.isActive ? 'Archive' : 'Restore'} ${item.name}`"
                @click.stop="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
              />
            </div>
          </div>
          <div class="contact-details">
            <div class="contact-line" :title="item.email || undefined">
              <v-icon icon="mdi-email-outline" size="16" aria-label="Email" />
              <span class="ellipsis">{{ item.email || '—' }}</span>
            </div>
            <div class="contact-line">
              <v-icon icon="mdi-phone-outline" size="16" aria-label="Phone" />
              <span class="ellipsis wp-num">{{ item.mobile || item.phone || '—' }}</span>
            </div>
            <div class="contact-line" :title="item.primaryCity || undefined">
              <v-icon icon="mdi-map-marker-outline" size="16" aria-label="City" />
              <span class="ellipsis">{{ item.primaryCity || '—' }}</span>
            </div>
          </div>
          <div class="contact-foot">
            <div class="contact-tags">
              <v-chip v-for="t in item.tags?.slice(0, 3)" :key="t.id" size="x-small" variant="tonal" :style="t.colorHex ? { color: t.colorHex } : undefined">{{ t.name }}</v-chip>
              <span v-if="(item.tags?.length ?? 0) > 3" class="wp-muted text-caption" :title="item.tags?.slice(3).map((t) => t.name).join(', ')">+{{ (item.tags?.length ?? 0) - 3 }}</span>
            </div>
            <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
          </div>
        </article>
      </div>
      <PaginationControl
        v-if="contactsStore.total > 0"
        class="mt-4"
        :total="contactsStore.total"
        :page="contactsStore.page"
        :limit="contactsStore.limit"
        :disabled="contactsStore.isLoading"
        @update:page="onPage"
        @update:limit="onLimit"
      />
    </template>

    <DataTable
      v-else
      :columns="columns"
      :rows="contactsStore.contacts"
      :loading="contactsStore.isLoading"
      :total="contactsStore.total"
      :page="contactsStore.page"
      :limit="contactsStore.limit"
      :sort-by="sortBy"
      :sort-order="sortOrder"
      empty-icon="mdi-card-account-phone-outline"
      :empty-title="isFiltered ? 'No matching contacts' : 'No contacts yet'"
      :empty-description="isFiltered ? 'Change the search or filter.' : 'Add your first customer or vendor.'"
      :empty-action-label="canCreate && !isFiltered ? 'New contact' : undefined"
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
      <template #cell:type="{ item }">{{ item.type === 'PERSON' ? 'Individual' : 'Company' }}</template>
      <template #cell:tags="{ item }">
        <span v-if="!item.tags?.length" class="wp-muted">—</span>
        <v-chip v-for="t in item.tags" :key="t.id" size="x-small" variant="tonal" class="mr-1" :style="t.colorHex ? { color: t.colorHex } : undefined">{{ t.name }}</v-chip>
      </template>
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
          <v-tooltip v-if="canUpdate" text="Edit" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" :aria-label="`Edit ${item.name}`" @click.stop="openEdit(item)" />
            </template>
          </v-tooltip>
          <v-tooltip v-if="canArchive" :text="item.isActive ? 'Archive' : 'Restore'" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                :icon="item.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
                size="small"
                variant="text"
                :aria-label="`${item.isActive ? 'Archive' : 'Restore'} ${item.name}`"
                @click.stop="openArchiveModal(item, item.isActive ? 'archive' : 'restore')"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isArchiveModalOpen"
      :title="archiveActionType === 'archive' ? 'Archive contact?' : 'Restore contact?'"
      :message="
        archiveActionType === 'archive'
          ? `${contactToArchiveOrRestore?.name} no longer appears in active lists. Its transactions and history are kept, and the contact can be restored at any time.`
          : `${contactToArchiveOrRestore?.name} becomes active again and can be used in all modules.`
      "
      :confirm-text="archiveActionType === 'archive' ? 'Archive' : 'Restore'"
      :color="archiveActionType === 'archive' ? 'error' : 'primary'"
      :icon="archiveActionType === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'"
      :loading="contactsStore.isSaving"
      @confirm="handleConfirmArchive"
    />
  </div>
</template>

<style scoped>
.tag-filter {
  min-width: 180px;
  max-width: 220px;
}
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

.sort-select {
  min-width: 130px;
  max-width: 160px;
}

.contact-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 14px;
}
.contact-grid.is-loading {
  opacity: 0.6;
}

.contact-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 14px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.contact-card:hover {
  border-color: var(--erp-action);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
}
.contact-card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
.contact-card.is-archived .contact-heading {
  opacity: 0.7;
}

.contact-card-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.contact-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}
.contact-heading {
  flex: 1 1 auto;
  min-width: 0;
}
.contact-name,
.contact-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.contact-sub {
  font-size: 12px;
}

.contact-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--erp-text-primary);
}
.contact-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.contact-line .v-icon {
  flex: 0 0 auto;
  color: var(--erp-text-secondary);
}

.contact-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
}
.contact-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.contact-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 48px 16px;
  text-align: center;
  color: var(--erp-text-secondary);
}

@media (prefers-reduced-motion: reduce) {
  .contact-card {
    transition: none;
  }
}
</style>
