<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ManualEntryListItemDto, ManualEntryStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ENTRY_STATUS_META, formatDate, formatIdr } from '@/features/accounting/accounting.meta';

const route = useRoute();
const auth = useAuthStore();
const nav = useAccountingNavigation();

const initial = route.query.status as ManualEntryStatus | undefined;
const filter = ref<'all' | ManualEntryStatus>(initial && initial in ENTRY_STATUS_META ? initial : 'all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const list = useRequest(() =>
  accountingApi.getEntries({
    status: filter.value === 'all' ? undefined : filter.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  }),
);
watch([filter, search], () => (page.value = 1));
watch([filter, search, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'All' },
  ...(Object.keys(ENTRY_STATUS_META) as ManualEntryStatus[]).map((s) => ({ id: s, label: ENTRY_STATUS_META[s].label })),
];

const columns: DataTableColumn[] = [
  { key: 'entryNumber', label: 'Number', width: '170px' },
  { key: 'date', label: 'Date', width: '120px' },
  { key: 'journalCode', label: 'Journal', width: '100px' },
  { key: 'reference', label: 'Reference' },
  { key: 'totalDebit', label: 'Total', width: '170px' },
  { key: 'status', label: 'Status', width: '130px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Journal Entries" subtitle="Adjustments, opening balances and corrections. Invoices, bills and payments post automatically and do not appear here.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('accounting.entries.create')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="nav.newEntry()">New journal entry</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search number or reference…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-notebook-edit-outline"
      empty-title="No journal entries yet"
      empty-description="Create a journal entry for opening balances or adjustments. Drafts do not affect the General Ledger."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: ManualEntryListItemDto) => nav.openEntry(row)"
    >
      <template #cell:entryNumber="{ item }"><span class="wp-code">{{ item.entryNumber ?? 'Draft' }}</span></template>
      <template #cell:date="{ item }">{{ formatDate(item.date) }}</template>
      <template #cell:reference="{ item }">{{ item.reference }}</template>
      <template #cell:totalDebit="{ item }"><span class="wp-num">{{ formatIdr(item.totalDebit) }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="ENTRY_STATUS_META[item.status as ManualEntryStatus]" /></template>
    </DataTable>
  </div>
</template>
