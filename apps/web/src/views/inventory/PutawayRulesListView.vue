<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PutawayRuleDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const auth = useAuthStore();
const nav = useInventoryNavigation();

const scope = ref<'active' | 'all'>('active');
const search = ref('');
const page = ref(1);
const limit = ref(50);

const list = useRequest(() =>
  inventoryApi.getPutawayRules({ search: search.value.trim() || undefined, includeInactive: scope.value === 'all', page: page.value, limit: limit.value }),
);
watch([scope, search], () => (page.value = 1));
watch([scope, search, page, limit], () => list.run(), { immediate: true });

const scopeOptions: FilterOption[] = [
  { id: 'active', label: 'Active rules' },
  { id: 'all', label: 'All, including archived' },
];

const columns: DataTableColumn[] = [
  { key: 'locationInCode', label: 'When arriving at' },
  { key: 'applyTo', label: 'Product / category' },
  { key: 'locationOutCode', label: 'Store at' },
  { key: 'sequence', label: 'Sequence', width: '110px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];

const rows = computed(() => list.data.value?.items ?? []);
const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));

function openNew() {
  nav.open('/inventory/putaway-rules/new', 'New Putaway Rule', 'mdi-plus-box-outline', 'putaway-rule-new');
}
function openRow(rule: PutawayRuleDto) {
  if (!canManage.value) return;
  nav.open(`/inventory/putaway-rules/${rule.id}/edit`, 'Putaway Rule', 'mdi-arrow-down-box', 'putaway-rule-edit', rule.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Putaway Rules"
      subtitle="Goods that arrive at a location are stored where the most specific rule says: a product, then its category, then any product."
    >
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openNew">
          New putaway rule
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="scope" :options="scopeOptions" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search product, category or location…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-arrow-down-box"
      empty-title="No putaway rules"
      empty-description="Without a rule, goods stay at the location the receipt sends them to."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openRow"
    >
      <template #cell:locationInCode="{ item }">
        <span class="font-weight-medium">{{ item.locationInCode }}</span>
      </template>
      <template #cell:applyTo="{ item }">
        <span v-if="item.productName">{{ item.productSku ? `[${item.productSku}] ` : '' }}{{ item.productName }}</span>
        <span v-else-if="item.categoryName">Category: {{ item.categoryName }}</span>
        <span v-else class="text-medium-emphasis">Any product</span>
      </template>
      <template #cell:locationOutCode="{ item }">
        <span class="font-weight-medium">{{ item.locationOutCode }}</span>
      </template>
      <template #cell:isActive="{ item }">
        <v-chip size="x-small" :color="item.isActive ? 'success' : 'default'" variant="tonal">{{ item.isActive ? 'Active' : 'Archived' }}</v-chip>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}
</style>
