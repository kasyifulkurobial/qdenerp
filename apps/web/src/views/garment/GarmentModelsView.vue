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
  { key: 'code', label: 'Kode', width: '140px' },
  { key: 'name', label: 'Model' },
  { key: 'templateName', label: 'Template varian', width: '240px' },
  { key: 'axes', label: 'Matriks', width: '200px' },
  { key: 'variantCount', label: 'Varian', width: '100px' },
];
const openModel = (m: GarmentModelListItemDto) => open(`/garment/models/${m.id}`, m.name, 'mdi-tshirt-crew-outline', 'model', m.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Model Garmen" subtitle="Model menautkan template varian (ukuran × warna) ke matriks pesanan dan perintah produksi.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('garment.models.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/garment/models/new', 'Model Baru', 'mdi-plus-box-outline', 'model-new')">Model Baru</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination empty-icon="mdi-tshirt-crew-outline" empty-title="Belum ada model" empty-description="Buat template varian dengan atribut ukuran (dan warna) di Products → Varian Produk, lalu buat model di sini." @row-click="openModel">
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:axes="{ item }"><span class="wp-muted">{{ item.sizeAttributeName }}{{ item.colorAttributeName ? ` × ${item.colorAttributeName}` : '' }}</span></template>
      <template #cell:variantCount="{ item }"><span class="wp-num">{{ item.variantCount }}</span></template>
    </DataTable>
  </div>
</template>
