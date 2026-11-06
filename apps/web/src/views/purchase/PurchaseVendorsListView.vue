<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useContactsStore } from '@/stores/contacts';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';

const contactsStore = useContactsStore();
const { openContact } = useMasterDataNavigation();

const search = ref('');
const page = ref(1);
const limit = ref(20);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Vendor' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
];

async function load() {
  await contactsStore.fetchContacts({ isVendor: true, isActive: true, search: search.value.trim() || undefined, page: page.value, limit: limit.value });
}

onMounted(load);

const rows = computed(() => contactsStore.contacts);

function onSearch() {
  page.value = 1;
  load();
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Vendors" subtitle="Contacts you buy from." />
    <div class="mb-4">
      <SearchField v-model="search" placeholder="Search vendors…" @search="onSearch" />
    </div>
    <DataTable
      :rows="rows"
      :columns="columns"
      :loading="contactsStore.isLoading"
      :total="contactsStore.total"
      :page="page"
      :limit="limit"
      empty-icon="mdi-domain"
      empty-title="No vendors"
      empty-description="Mark a contact as a vendor to see it here."
      @update:page="(p: number) => { page = p; load(); }"
      @update:limit="(l: number) => { limit = l; page = 1; load(); }"
      @row-click="(c: any) => openContact(c.id, c.name)"
    />
  </div>
</template>
