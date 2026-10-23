<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ProductTemplateListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { variantsApi } from '@/features/products/variants.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const open = useTabNavigation('products');
const search = ref('');
const list = useRequest(() => variantsApi.getTemplates(search.value.trim() || undefined));
watch(search, () => list.run(), { immediate: true });

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Template' },
  { key: 'skuPrefix', label: 'Prefiks SKU', width: '140px' },
  { key: 'attributeNames', label: 'Atribut', width: '220px' },
  { key: 'salePrice', label: 'Harga dasar', width: '150px' },
  { key: 'variantCount', label: 'Varian', width: '100px' },
];
const openTemplate = (t: ProductTemplateListItemDto) => open(`/products/templates/${t.id}`, t.name, 'mdi-shape-plus-outline', 'template', t.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Varian Produk" subtitle="Template dengan atribut (ukuran, warna). Setiap varian adalah produk biasa sehingga stok, penjualan, pembelian, dan POS langsung berlaku.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('products.create')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/products/templates/new', 'Template Baru', 'mdi-plus-box-outline', 'template-new')">Template Baru</v-btn>
      </template>
    </PageHeader>
    <div class="wp-toolbar mb-4"><SearchField v-model="search" placeholder="Cari nama atau prefiks SKU…" /></div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value ?? []"
      :loading="list.loading.value"
      hide-pagination
      empty-icon="mdi-shape-plus-outline"
      empty-title="Belum ada template"
      empty-description="Buat atribut (mis. Ukuran, Warna), lalu template, kemudian pilih kombinasi varian yang benar-benar dijual."
      @row-click="openTemplate"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span><span v-if="!item.isActive" class="wp-muted">, nonaktif</span></template>
      <template #cell:skuPrefix="{ item }"><span class="wp-code">{{ item.skuPrefix }}</span></template>
      <template #cell:attributeNames="{ item }"><span class="wp-muted">{{ item.attributeNames.join(' × ') }}</span></template>
      <template #cell:salePrice="{ item }"><span class="wp-num">{{ formatIdr(item.salePrice) }}</span></template>
      <template #cell:variantCount="{ item }"><span class="wp-num">{{ item.variantCount }}</span></template>
    </DataTable>
  </div>
</template>
