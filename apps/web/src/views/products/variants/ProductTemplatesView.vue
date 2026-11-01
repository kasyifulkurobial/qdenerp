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
  { key: 'skuPrefix', label: 'SKU prefix', width: '140px' },
  { key: 'attributeNames', label: 'Attributes', width: '220px' },
  { key: 'salePrice', label: 'Base price', width: '150px' },
  { key: 'variantCount', label: 'Variants', width: '100px' },
];
const openTemplate = (t: ProductTemplateListItemDto) => open(`/products/templates/${t.id}`, t.name, 'mdi-shape-plus-outline', 'template', t.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Product Variants" subtitle="Templates with attributes (size, colour). Each variant is an ordinary product, so stock, sales, purchasing and POS apply directly.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('products.create')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open('/products/templates/new', 'New Template', 'mdi-plus-box-outline', 'template-new')">New template</v-btn>
      </template>
    </PageHeader>
    <div class="wp-toolbar mb-4"><SearchField v-model="search" placeholder="Search name or SKU prefix…" /></div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value ?? []"
      :loading="list.loading.value"
      hide-pagination
      empty-icon="mdi-shape-plus-outline"
      empty-title="No templates yet"
      empty-description="Create attributes (e.g. Size, Colour), then a template, then select the variant combinations you actually sell."
      @row-click="openTemplate"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span><span v-if="!item.isActive" class="wp-muted">, archived</span></template>
      <template #cell:skuPrefix="{ item }"><span class="wp-code">{{ item.skuPrefix }}</span></template>
      <template #cell:attributeNames="{ item }"><span class="wp-muted">{{ item.attributeNames.join(' × ') }}</span></template>
      <template #cell:salePrice="{ item }"><span class="wp-num">{{ formatIdr(item.salePrice) }}</span></template>
      <template #cell:variantCount="{ item }"><span class="wp-num">{{ item.variantCount }}</span></template>
    </DataTable>
  </div>
</template>
