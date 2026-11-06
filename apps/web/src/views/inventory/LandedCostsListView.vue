<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { LandedCostListItemDto, LandedCostStatus } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { landedCostsApi } from '@/features/inventory/api/landed-costs.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useAuthStore } from '@/stores/auth';

const nav = useInventoryNavigation();
const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('inventory.landed-costs.manage'));

type Filter = 'all' | LandedCostStatus;
const filter = ref<Filter>('all');
const filters: FilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'POSTED', label: 'Posted' },
  { id: 'CANCELLED', label: 'Cancelled' },
];
const search = ref('');
const page = ref(1);
const limit = ref(20);
const rows = ref<LandedCostListItemDto[]>([]);
const total = ref(0);
const loading = ref(true);
const error = ref<string | null>(null);

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number' },
  { key: 'date', label: 'Date', width: '130px' },
  { key: 'description', label: 'Description' },
  { key: 'vendorBillNumber', label: 'Vendor bill', width: '170px' },
  { key: 'operationCount', label: 'Transfers', width: '110px' },
  { key: 'amountTotal', label: 'Total', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
];

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const res = await landedCostsApi.list({ status: filter.value === 'all' ? undefined : filter.value, search: search.value.trim() || undefined, page: page.value, limit: limit.value });
    rows.value = res.items;
    total.value = res.total;
  } catch (e: any) {
    error.value = e?.message || 'The landed costs could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch([filter, limit], () => {
  page.value = 1;
  load();
});

const fmt = (v: string | number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 2 }).format(Number(v));
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
const hasFilter = computed(() => filter.value !== 'all' || Boolean(search.value.trim()));

function open(row: LandedCostListItemDto) {
  nav.open(`/inventory/landed-costs/${row.id}`, row.documentNumber, 'mdi-truck-cargo-container', 'landed-cost', row.id);
}

function create() {
  nav.open('/inventory/landed-costs/new', 'New landed cost', 'mdi-plus-box-outline', 'landed-cost-new');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Landed costs" subtitle="Freight, insurance and customs duty added to the value of received goods.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="create">New landed cost</v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search number, description or transfer…" @search="() => { page = 1; load(); }" />
      </template>
    </FilterToolbar>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <DataTable
      :rows="rows"
      :columns="columns"
      :loading="loading"
      :total="total"
      :page="page"
      :limit="limit"
      empty-icon="mdi-truck-cargo-container"
      :empty-title="hasFilter ? 'No matching landed costs' : 'No landed costs yet'"
      :empty-description="hasFilter ? 'Change the filter or the search term.' : 'Create one to spread freight, insurance or duty over received goods.'"
      :empty-action-label="canManage && !hasFilter ? 'New landed cost' : undefined"
      @empty-action="create"
      @update:page="(p: number) => { page = p; load(); }"
      @update:limit="(l: number) => (limit = l)"
      @row-click="open"
    >
      <template #cell:documentNumber="{ item }"><span class="wp-code">{{ item.documentNumber }}</span></template>
      <template #cell:date="{ item }">{{ fmtDate(item.date) }}</template>
      <template #cell:description="{ item }">{{ item.description || '—' }}</template>
      <template #cell:vendorBillNumber="{ item }">{{ item.vendorBillNumber || '—' }}</template>
      <template #cell:amountTotal="{ item }"><span class="wp-num wp-strong">{{ fmt(item.amountTotal) }}</span></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.status" /></template>
    </DataTable>
  </div>
</template>
