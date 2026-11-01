<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AccountDto, FinancialAccountType } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ACCOUNT_TYPE_LABELS, GROUP_LABELS, ROLE_LABELS, formatIdr } from '@/features/accounting/accounting.meta';

const auth = useAuthStore();
const nav = useAccountingNavigation();
const canManage = computed(() => auth.hasPermission('accounting.accounts.manage'));

type Filter = 'all' | FinancialAccountType | 'ARCHIVED';
const filter = ref<Filter>('all');
const search = ref('');
const page = ref(1);
const limit = ref(50);

const list = useRequest(() =>
  accountingApi.getAccounts({
    type: filter.value !== 'all' && filter.value !== 'ARCHIVED' ? filter.value : undefined,
    includeArchived: filter.value === 'ARCHIVED' || undefined,
    search: search.value.trim() || undefined,
  }),
);
watch([filter, search], () => {
  page.value = 1;
  list.run();
}, { immediate: true });

// The chart is small (tens of accounts), so it is fetched whole and paged client-side
const rows = computed(() => {
  const all = list.data.value ?? [];
  return filter.value === 'ARCHIVED' ? all.filter((a) => !a.isActive) : all;
});
const pageRows = computed(() => rows.value.slice((page.value - 1) * limit.value, page.value * limit.value));

const filters: FilterOption[] = [
  { id: 'all', label: 'All' },
  ...(Object.keys(ACCOUNT_TYPE_LABELS) as FinancialAccountType[]).map((t) => ({ id: t, label: ACCOUNT_TYPE_LABELS[t] })),
  { id: 'ARCHIVED', label: 'Archived' },
];

const columns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '110px' },
  { key: 'name', label: 'Account name' },
  { key: 'type', label: 'Type', width: '110px' },
  { key: 'reportGroup', label: 'Report group', width: '200px' },
  { key: 'flags', label: 'Notes', width: '220px' },
  { key: 'balance', label: 'Balance (D − C)', width: '170px' },
];

const installing = ref(false);
const notice = ref<string | null>(null);
const actionError = ref<string | null>(null);
async function installStarter() {
  installing.value = true;
  notice.value = actionError.value = null;
  try {
    const res = await accountingApi.installStarterChart();
    notice.value = res.created.length
      ? `${res.created.length} accounts added (${res.created.join(', ')}). ${res.skipped.length} codes already existed and were not changed.`
      : 'All starter chart accounts already exist. Nothing was changed.';
    await list.run();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The starter chart of accounts could not be added';
  } finally {
    installing.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Chart of Accounts" subtitle="General Ledger accounts of the active company. Balances come from posted journal entries; code and type are locked once an account is used.">
      <template #actions>
        <v-btn v-if="canManage" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-playlist-plus" :loading="installing" @click="installStarter">Add starter chart</v-btn>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="nav.newAccount()">New account</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search code or account name…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <v-alert v-if="actionError || list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ actionError || list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="list.loading.value"
      :total="rows.length"
      :page="page"
      :limit="limit"
      empty-icon="mdi-file-tree-outline"
      empty-title="No accounts"
      empty-description="Operational accounts are created automatically when Invoicing is active. Add the starter chart or new accounts as the business needs."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: AccountDto) => nav.openAccount(row)"
    >
      <template #cell:code="{ item }">
        <span class="wp-code" :class="{ child: item.parentId }">{{ item.code }}</span>
      </template>
      <template #cell:name="{ item }">
        <span :class="{ archived: !item.isActive }">{{ item.name }}</span>
        <span v-if="item.parentCode" class="wp-muted">, parent {{ item.parentCode }}</span>
      </template>
      <template #cell:type="{ item }">{{ ACCOUNT_TYPE_LABELS[item.type as FinancialAccountType] }}</template>
      <template #cell:reportGroup="{ item }"><span class="wp-muted">{{ item.reportGroup ? GROUP_LABELS[item.reportGroup as keyof typeof GROUP_LABELS] : '—' }}</span></template>
      <template #cell:flags="{ item }">
        <span class="wp-muted">
          {{ [item.role ? `System: ${ROLE_LABELS[item.role] ?? item.role}` : null, item.isControlAccount ? 'control account' : null, item.reconcilable ? 'reconcilable' : null, !item.isActive ? 'archived' : null].filter(Boolean).join(', ') || '—' }}
        </span>
      </template>
      <template #cell:balance="{ item }"><span class="wp-num">{{ formatIdr(item.balance) }}</span></template>
    </DataTable>
  </div>
</template>

<style scoped>
.child {
  padding-left: 12px;
}

.archived {
  color: var(--erp-text-muted);
  text-decoration: line-through;
}
</style>
