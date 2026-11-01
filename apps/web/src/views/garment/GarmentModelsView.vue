<script setup lang="ts">
import { onMounted } from 'vue';
import type { GarmentModelListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { garmentApi } from '@/features/garment/garment.service';

const auth = useAuthStore();
const open = useTabNavigation('garment');
const list = useRequest(() => garmentApi.getModels());
onMounted(() => list.run());
const columns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '140px' },
  { key: 'name', label: 'Model' },
  { key: 'templateName', label: 'Variant template', width: '240px' },
  { key: 'axes', label: 'Matrix', width: '200px' },
  { key: 'variantCount', label: 'Variants', width: '100px' },
];
const openModel = (m: GarmentModelListItemDto) => open(`/garment/models/${m.id}`, m.name, 'mdi-tshirt-crew-outline', 'model', m.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Garment Models" subtitle="A model links a variant template (size × colour) to the order matrix and to work orders.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('garment.models.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/garment/models/new', 'New Model', 'mdi-plus-box-outline', 'model-new')">New model</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination empty-icon="mdi-tshirt-crew-outline" empty-title="No models yet" empty-description="Create a variant template with a size (and colour) attribute in Products → Product Variants, then create a model here." @row-click="openModel">
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:axes="{ item }"><span class="wp-muted">{{ item.sizeAttributeName }}{{ item.colorAttributeName ? ` × ${item.colorAttributeName}` : '' }}</span></template>
      <template #cell:variantCount="{ item }"><span class="wp-num">{{ item.variantCount }}</span></template>
    </DataTable>
  </div>
</template>
