<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { RestaurantTableDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { restaurantApi } from '@/features/restaurant/restaurant.service';

const auth = useAuthStore();
const open = useTabNavigation('restaurant');
const canManage = computed(() => auth.hasPermission('restaurant.config.manage'));
const areas = useRequest(() => restaurantApi.getAreas());
const tables = useRequest(() => restaurantApi.getTables());
onMounted(() => Promise.all([areas.run(), tables.run()]));

const areaName = ref('');
const error = ref<string | null>(null);
async function addArea() {
  if (areaName.value.trim().length < 2) return;
  error.value = null;
  try {
    areas.data.value = await restaurantApi.createArea(areaName.value.trim());
    areaName.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The area could not be added';
  }
}

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Table', width: '160px' },
  { key: 'areaName', label: 'Area' },
  { key: 'capacity', label: 'Seats', width: '100px' },
  { key: 'activeOrder', label: 'Occupied by', width: '200px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];
const openTable = (t?: RestaurantTableDto) =>
  t ? open(`/restaurant/tables/${t.id}`, `Table ${t.name}`, 'mdi-table-furniture', 'table', t.id) : open('/restaurant/tables/new', 'New table', 'mdi-plus-box-outline', 'table-new');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Configuration" subtitle="Dining areas and tables. Menu items are ordinary products: services for cooked food, goods when their stock is counted (reduced by Point of Sale when paid).">
      <template #actions><v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :disabled="!areas.data.value?.length" @click="openTable()">New table</v-btn></template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <section class="wp-card mb-4" aria-label="Area">
      <h2 class="wp-section-title">Area</h2>
      <div class="chips">
        <span v-for="a in areas.data.value ?? []" :key="a.id" class="chip">{{ a.name }}</span>
        <span v-if="!areas.data.value?.length" class="wp-muted">No areas yet.</span>
      </div>
      <div v-if="canManage" class="wp-toolbar mt-3">
        <v-text-field v-model="areaName" label="New area" placeholder="Indoor, Terrace, 2nd floor" density="compact" variant="outlined" hide-details maxlength="60" @keydown.enter="addArea" />
        <v-btn variant="outlined" color="primary" class="text-none" @click="addArea">Add area</v-btn>
      </div>
    </section>
    <DataTable :columns="columns" :rows="tables.data.value ?? []" :loading="tables.loading.value" hide-pagination :clickable-rows="canManage" empty-icon="mdi-table-furniture" empty-title="No tables yet" empty-description="Add an area, then tables." @row-click="openTable">
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:capacity="{ item }"><span class="wp-num">{{ item.capacity }}</span></template>
      <template #cell:activeOrder="{ item }"><span class="wp-muted">{{ item.activeOrder?.orderNumber ?? '—' }}</span></template>
      <template #cell:isActive="{ item }"><span :class="item.isActive ? 'wp-ok' : 'wp-muted'">{{ item.isActive ? 'Active' : 'Inactive' }}</span></template>
    </DataTable>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip {
  padding: 4px 10px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font-size: 13px;
}
</style>
