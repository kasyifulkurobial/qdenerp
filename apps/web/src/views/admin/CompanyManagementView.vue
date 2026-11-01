<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { companiesApi, type CompanyListRow } from '@/features/companies/companies.service';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';

const authStore = useAuthStore();
const openTab = useTabNavigation('workspace');

const list = useRequest(() => companiesApi.list());
const search = ref('');
const page = ref(1);
const limit = ref(20);
/** Set by the company form after a successful save (router history state). */
const notice = ref<string | null>(typeof window.history.state?.notice === 'string' ? window.history.state.notice : null);

onMounted(() => {
  if (notice.value) window.history.replaceState({ ...window.history.state, notice: undefined }, '');
  list.run();
});
watch(search, () => (page.value = 1));

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  const rows = list.data.value ?? [];
  return term ? rows.filter((c) => c.code.toLowerCase().includes(term) || c.name.toLowerCase().includes(term)) : rows;
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * limit.value, page.value * limit.value));

const columns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '110px' },
  { key: 'name', label: 'Company name' },
  { key: 'currency', label: 'Currency', width: '110px' },
  { key: 'country', label: 'Country', width: '90px' },
  { key: 'isDefault', label: 'Type', width: '140px' },
  { key: 'members', label: 'Members', width: '100px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const canManage = computed(() => authStore.hasPermission('companies.manage'));
const openNew = () => openTab('/admin/companies/new', 'New company', 'mdi-domain-plus', 'company-new');
const openProfile = (c: CompanyListRow) => openTab(`/admin/companies/${c.id}/edit`, `Edit ${c.code}`, 'mdi-pencil-outline', 'company-edit', c.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Companies" subtitle="Head office and branches of one tenant, each with its own accounting currency.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" :loading="list.loading.value" @click="list.run()">Refresh</v-btn>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openNew">New company</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <div class="toolbar mb-4">
      <SearchField v-model="search" placeholder="Search code or company name…" />
    </div>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="list.loading.value"
      :total="filtered.length"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      empty-icon="mdi-domain"
      :empty-title="search ? 'No matching companies' : 'No companies yet'"
      :empty-description="search ? 'Change the search term.' : 'Add the first head office or branch.'"
      :empty-action-label="canManage && !search ? 'New company' : undefined"
      @empty-action="openNew"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openProfile"
    >
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:isDefault="{ item }">{{ item.isDefault ? 'Head office' : 'Branch' }}</template>
      <template #cell:members="{ item }">
        <span class="wp-num">{{ item._count?.memberships ?? '—' }}</span>
      </template>
      <template #cell:isActive="{ item }">
        <ErpStatusChip :status="item.isActive ? 'active' : 'inactive'" />
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px 12px;
}
</style>
