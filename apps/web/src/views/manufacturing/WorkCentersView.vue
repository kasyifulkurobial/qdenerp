<script setup lang="ts">
import { onMounted } from 'vue';
import type { MrpWorkCenterDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useAuthStore } from '@/stores/auth';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const open = useTabNavigation('manufacturing');
const centers = useRequest(() => manufacturingApi.getWorkCenters());
onMounted(centers.run);

const ON = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const OFF = { label: 'Inactive', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
const columns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '160px' },
  { key: 'name', label: 'Work center' },
  { key: 'costPerHour', label: 'Cost per hour', width: '180px' },
  { key: 'isActive', label: 'Status', width: '120px' },
];
const canManage = () => auth.hasPermission('manufacturing.config.manage');
const openCenter = (w?: MrpWorkCenterDto) => (w ? open(`/manufacturing/work-centers/${w.id}`, w.name, 'mdi-account-hard-hat-outline', 'work-center', w.id) : open('/manufacturing/work-centers/new', 'New work center', 'mdi-plus-box-outline', 'work-center-new'));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Work Centers" subtitle="Where operations are done (an oven, a sewing line, a packing table). The hourly cost turns the minutes of a work order into production cost.">
      <template #actions><v-btn v-if="canManage()" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openCenter()">New work center</v-btn></template>
    </PageHeader>
    <v-alert v-if="centers.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ centers.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="centers.data.value ?? []" :loading="centers.loading.value" hide-pagination :clickable-rows="canManage()" empty-icon="mdi-account-hard-hat-outline" empty-title="No work centers yet" empty-description="Add one to give operations a cost." @row-click="openCenter">
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:costPerHour="{ item }"><span class="wp-num">{{ formatIdr(item.costPerHour) }}</span></template>
      <template #cell:isActive="{ item }"><ToneChip :tone="item.isActive ? ON : OFF" /></template>
    </DataTable>
  </div>
</template>
