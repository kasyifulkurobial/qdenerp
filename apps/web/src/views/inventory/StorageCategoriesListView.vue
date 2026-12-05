<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { StorageCategoryDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const auth = useAuthStore();
const nav = useInventoryNavigation();
const scope = ref<'active' | 'all'>('active');
const list = useRequest(() => inventoryApi.getStorageCategories(scope.value === 'all'));
watch(scope, () => list.run(), { immediate: true });

const scopeOptions: FilterOption[] = [
  { id: 'active', label: 'Active categories' },
  { id: 'all', label: 'All, including archived' },
];
const columns: DataTableColumn[] = [
  { key: 'name', label: 'Storage category' },
  { key: 'allowNewProduct', label: 'Allow new product', width: '200px' },
  { key: 'capacities', label: 'Capacities', width: '140px' },
  { key: 'locationCount', label: 'Locations', width: '110px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];
const ALLOW_LABELS: Record<StorageCategoryDto['allowNewProduct'], string> = {
  EMPTY: 'Only if the location is empty',
  SAME: 'Only if it holds the same product',
  MIXED: 'Always (mixed products)',
};
const rows = computed(() => list.data.value ?? []);
const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));
const openNew = () => nav.open('/inventory/storage-categories/new', 'New Storage Category', 'mdi-plus-box-outline', 'storage-category-new');
function openRow(row: StorageCategoryDto) {
  if (canManage.value) nav.open(`/inventory/storage-categories/${row.id}/edit`, row.name, 'mdi-archive-outline', 'storage-category-edit', row.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Storage Categories" subtitle="How much of each product a location can hold, and whether products may be mixed there. Putaway rules skip a location that cannot take the goods.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openNew">New storage category</v-btn>
      </template>
    </PageHeader>
    <FilterToolbar v-model="scope" :options="scopeOptions" class="mb-4" />
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="rows" :loading="list.loading.value" :total="rows.length" hide-pagination empty-icon="mdi-archive-outline" empty-title="No storage categories" empty-description="Create one and give it to the locations it describes." @row-click="openRow">
      <template #cell:name="{ item }"><span class="font-weight-medium">{{ item.name }}</span></template>
      <template #cell:allowNewProduct="{ item }">{{ ALLOW_LABELS[item.allowNewProduct as StorageCategoryDto['allowNewProduct']] }}</template>
      <template #cell:capacities="{ item }">{{ item.capacities.length }} product(s)</template>
      <template #cell:isActive="{ item }"><v-chip size="x-small" :color="item.isActive ? 'success' : 'default'" variant="tonal">{{ item.isActive ? 'Active' : 'Archived' }}</v-chip></template>
    </DataTable>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}
</style>
