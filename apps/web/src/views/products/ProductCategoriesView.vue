<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { ProductCategoryDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('products');

const canManage = computed(() => authStore.hasPermission('products.categories.manage'));

const loading = ref(false);
const search = ref('');
const page = ref(1);
const limit = ref(20);
const actionError = ref<string | null>(null);

const isDeleteOpen = ref(false);
const categoryToDelete = ref<ProductCategoryDto | null>(null);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Category name' },
  { key: 'code', label: 'Code', width: '140px' },
  { key: 'parentName', label: 'Parent category' },
  { key: 'costingMethod', label: 'Costing method', width: '160px' },
  { key: 'valuationMode', label: 'Inventory valuation', width: '160px' },
  { key: 'productCount', label: 'Products', width: '100px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  const rows = productsStore.categories;
  if (!term) return rows;
  return rows.filter(
    (c) => c.name.toLowerCase().includes(term) || (c.code ?? '').toLowerCase().includes(term) || (c.parentName ?? '').toLowerCase().includes(term),
  );
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * limit.value, page.value * limit.value));
watch(search, () => (page.value = 1));

function openNew() {
  open('/products/categories/new', 'New Category', 'mdi-shape-plus-outline', 'category-new');
}

function openEdit(cat: ProductCategoryDto) {
  open(`/products/categories/${cat.id}/edit`, `Edit ${cat.name}`, 'mdi-pencil-outline', 'category-edit', cat.id);
}

function askDelete(cat: ProductCategoryDto) {
  actionError.value = null;
  categoryToDelete.value = cat;
  isDeleteOpen.value = true;
}

const deleteMessage = computed(() => {
  const cat = categoryToDelete.value;
  if (!cat) return '';
  const base = `The category "${cat.name}" will be deleted. This cannot be undone.`;
  return cat.productCount
    ? `${base} It still has ${cat.productCount} products; deletion is refused until they are moved to another category.`
    : base;
});

async function confirmDelete() {
  if (!categoryToDelete.value) return;
  const ok = await productsStore.deleteCategory(categoryToDelete.value.id);
  isDeleteOpen.value = false;
  if (!ok) actionError.value = productsStore.error || 'Could not delete the category';
  categoryToDelete.value = null;
}

onMounted(async () => {
  loading.value = true;
  await productsStore.fetchCategories();
  loading.value = false;
});
</script>

<template>
  <div class="wp-page categories-page">
    <PageHeader title="Product Categories" subtitle="Nested product groups for search and reporting.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" class="text-none" prepend-icon="mdi-plus" @click="openNew">New category</v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-4">
      <SearchField v-model="search" placeholder="Search name, code or parent…" />
    </div>

    <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ actionError }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="loading"
      :total="filtered.length"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      empty-icon="mdi-shape-outline"
      :empty-title="search ? 'No matching categories' : 'No product categories yet'"
      :empty-description="search ? 'Change the search.' : 'Create categories to group products, for example Furniture or Services.'"
      :empty-action-label="canManage && !search ? 'New category' : undefined"
      @empty-action="openNew"
      @update:page="page = $event"
      @update:limit="limit = $event; page = 1"
      @row-click="openEdit"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.completeName || item.name }}</span></template>
      <template #cell:code="{ item }"><span :class="item.code ? 'wp-code' : 'wp-muted'">{{ item.code || '—' }}</span></template>
      <template #cell:parentName="{ item }">
        <span v-if="item.parentName">{{ item.parentName }}</span>
        <span v-else class="wp-muted">Top level</span>
      </template>
      <template #cell:costingMethod="{ item }">
        <v-chip size="x-small" variant="tonal" color="primary" class="font-weight-medium">
          {{ item.costingMethod === 'FIFO' ? 'FIFO' : item.costingMethod === 'STANDARD' ? 'Standard Price' : 'Average Cost (AVCO)' }}
        </v-chip>
      </template>
      <template #cell:valuationMode="{ item }">
        <v-chip size="x-small" variant="tonal" :color="(item.valuationMode || 'AUTOMATED') === 'AUTOMATED' ? 'success' : 'secondary'">
          {{ (item.valuationMode || 'AUTOMATED') === 'AUTOMATED' ? 'Automated (Perpetual)' : 'Manual (Periodic)' }}
        </v-chip>
      </template>
      <template #cell:productCount="{ item }"><span class="wp-num">{{ item.productCount || 0 }}</span></template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'inactive'" /></template>

      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Edit category" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit category" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip :text="item.productCount ? 'Delete category (it still has products)' : 'Delete category'" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-trash-can-outline" size="small" variant="text" color="error" aria-label="Delete category" @click="askDelete(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Delete product category?"
      :message="deleteMessage"
      confirm-text="Delete category"
      color="error"
      icon="mdi-trash-can-outline"
      :loading="productsStore.isSaving"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.categories-page {
  padding: 20px var(--erp-page-pad);
}
</style>
