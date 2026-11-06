<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AnalyticAccountDto, AnalyticPlanDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import { analyticApiService } from '@/features/accounting/api/analytic.service';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';

const auth = useAuthStore();
const open = useTabNavigation('accounting');
const canManage = computed(() => auth.hasPermission('accounting.analytic.manage'));

const plans = ref<AnalyticPlanDto[]>([]);
const accounts = ref<AnalyticAccountDto[]>([]);
const planFilter = ref('all');
const search = ref('');
const showArchived = ref(false);
const loading = ref(true);
const error = ref<string | null>(null);
const newPlanName = ref('');
const planBusy = ref(false);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Analytic account' },
  { key: 'planName', label: 'Plan', width: '180px' },
  { key: 'code', label: 'Code', width: '120px' },
  { key: 'partnerName', label: 'Customer', width: '200px' },
  { key: 'balance', label: 'Balance', width: '160px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const filterOptions = computed<FilterOption[]>(() => [{ id: 'all', label: 'All plans' }, ...plans.value.filter((p) => p.isActive).map((p) => ({ id: p.id, label: p.name }))]);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const [p, a] = await Promise.all([
      analyticApiService.listPlans(true),
      analyticApiService.listAccounts({ planId: planFilter.value === 'all' ? undefined : planFilter.value, search: search.value.trim() || undefined, includeArchived: showArchived.value }),
    ]);
    plans.value = p;
    accounts.value = a;
  } catch (e: any) {
    error.value = e?.message || 'The analytic accounts could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);

async function addPlan() {
  const name = newPlanName.value.trim();
  if (!name) return;
  planBusy.value = true;
  error.value = null;
  try {
    await analyticApiService.createPlan({ name });
    newPlanName.value = '';
    await load();
  } catch (e: any) {
    error.value = e?.message || 'The plan could not be created.';
  } finally {
    planBusy.value = false;
  }
}

const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

function newAccount() {
  open('/accounting/analytic/new', 'New analytic account', 'mdi-plus-box-outline', 'analytic-new');
}

function editAccount(a: AnalyticAccountDto) {
  if (!canManage.value) return;
  open(`/accounting/analytic/${a.id}/edit`, `Edit ${a.name}`, 'mdi-pencil-outline', 'analytic-edit', a.id);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Analytic accounts" subtitle="Projects, departments or any other dimension to follow income and expense. Tag document lines with them; the Analytic Report shows the result.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="newAccount">New analytic account</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <FilterToolbar v-model="planFilter" :options="filterOptions" class="mb-4" @change="load">
      <template #append>
        <v-checkbox v-model="showArchived" label="Show archived" density="compact" hide-details color="primary" @update:model-value="load" />
        <SearchField v-model="search" placeholder="Search accounts…" @search="load" />
      </template>
    </FilterToolbar>

    <form v-if="canManage" class="plan-add mb-4" @submit.prevent="addPlan">
      <v-text-field v-model="newPlanName" label="New plan" placeholder="For example Project, Department" density="compact" variant="outlined" hide-details maxlength="100" />
      <v-btn type="submit" variant="tonal" class="text-none" :loading="planBusy" :disabled="!newPlanName.trim()">Add plan</v-btn>
    </form>

    <DataTable
      :rows="accounts"
      :columns="columns"
      :loading="loading"
      :total="accounts.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-chart-tree"
      empty-title="No analytic accounts"
      :empty-description="plans.length ? 'Create an analytic account in one of your plans.' : 'Add a plan first, then create analytic accounts in it.'"
      @row-click="editAccount"
    >
      <template #cell:name="{ item }">
        <span class="wp-strong">{{ item.name }}</span>
      </template>
      <template #cell:code="{ item }">{{ item.code || '—' }}</template>
      <template #cell:partnerName="{ item }">{{ item.partnerName || '—' }}</template>
      <template #cell:balance="{ item }">
        <span class="wp-num wp-strong">{{ fmt(item.balance) }}</span>
      </template>
      <template #cell:isActive="{ item }">
        <ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'ARCHIVED'" />
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.plan-add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 520px;
}

.plan-add .v-text-field {
  flex: 1 1 240px;
}
</style>
