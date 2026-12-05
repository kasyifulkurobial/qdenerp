<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ProductTemplateListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useProductsStore } from '@/stores/products';
import { variantsApi } from '@/features/products/variants.service';

const auth = useAuthStore();
const productsStore = useProductsStore();
const formatIdr = (v: string | number) => productsStore.formatIDR(v);
const open = useTabNavigation('products');
const search = ref('');
const currentViewMode = ref<ViewMode>('list');

const list = useRequest(() => variantsApi.getTemplates(search.value.trim() || undefined));
watch(search, () => list.run(), { immediate: true });

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Template' },
  { key: 'skuPrefix', label: 'SKU prefix', width: '140px' },
  { key: 'attributeNames', label: 'Attributes', width: '220px' },
  { key: 'salePrice', label: 'Base price', width: '150px' },
  { key: 'variantCount', label: 'Variants', width: '100px' },
];

const openTemplate = (t: ProductTemplateListItemDto) =>
  open(`/products/templates/${t.id}`, t.name, 'mdi-shape-plus-outline', 'template', t.id);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Product Variants"
      subtitle="Templates with attributes (size, colour). Each variant is an ordinary product, so stock, sales, purchasing and POS apply directly."
    >
      <template #actions>
        <v-btn
          v-if="auth.hasPermission('products.create')"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="open('/products/templates/new', 'New Template', 'mdi-plus-box-outline', 'template-new')"
        >
          New template
        </v-btn>
      </template>
    </PageHeader>

    <!-- Toolbar: Search on Left, View Switcher on Right -->
    <div class="d-flex align-center justify-space-between flex-wrap gap-3 mb-4">
      <div class="search-box">
        <SearchField v-model="search" placeholder="Search name or SKU prefix…" />
      </div>
      <div class="d-flex align-center">
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </div>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ list.error.value }}
    </v-alert>

    <!-- List View -->
    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="list.data.value ?? []"
      :loading="list.loading.value"
      hide-pagination
      empty-icon="mdi-shape-plus-outline"
      empty-title="No templates yet"
      empty-description="Create attributes (e.g. Size, Colour), then a template, then select the variant combinations you actually sell."
      @row-click="openTemplate"
    >
      <template #cell:name="{ item }">
        <span class="wp-strong font-weight-bold">{{ item.name }}</span>
        <span v-if="!item.isActive" class="wp-muted text-caption text-grey ml-1">(archived)</span>
      </template>
      <template #cell:skuPrefix="{ item }">
        <span class="wp-code">{{ item.skuPrefix }}</span>
      </template>
      <template #cell:attributeNames="{ item }">
        <span class="wp-muted">{{ item.attributeNames.join(' × ') }}</span>
      </template>
      <template #cell:salePrice="{ item }">
        <span class="wp-num font-weight-medium">{{ formatIdr(item.salePrice) }}</span>
      </template>
      <template #cell:variantCount="{ item }">
        <v-chip size="x-small" color="primary" variant="tonal">
          {{ item.variantCount }} variants
        </v-chip>
      </template>
    </DataTable>

    <!-- Kanban View -->
    <div v-else>
      <div v-if="list.loading.value" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" />
      </div>
      <div v-else-if="!(list.data.value?.length)" class="text-center py-12 border rounded-lg bg-surface">
        <v-icon icon="mdi-shape-plus-outline" size="48" color="grey" class="mb-2" />
        <div class="text-subtitle-1 font-weight-bold">No templates found</div>
        <div class="text-caption text-medium-emphasis">Try adjusting your search criteria.</div>
      </div>
      <v-row v-else dense>
        <v-col
          v-for="t in list.data.value"
          :key="t.id"
          cols="12"
          sm="6"
          md="4"
          lg="3"
        >
          <v-card
            hover
            class="pa-4 h-100 cursor-pointer border rounded-lg d-flex flex-column justify-space-between kanban-card"
            @click="openTemplate(t)"
          >
            <div>
              <div class="d-flex align-center justify-space-between mb-2">
                <v-chip size="x-small" color="primary" variant="tonal" class="font-mono">
                  {{ t.skuPrefix }}
                </v-chip>
                <v-chip v-if="!t.isActive" size="x-small" color="grey" variant="flat">
                  Archived
                </v-chip>
              </div>

              <div class="text-subtitle-1 font-weight-bold mb-1">
                {{ t.name }}
              </div>

              <div v-if="t.attributeNames?.length" class="d-flex flex-wrap gap-1 mb-3">
                <v-chip
                  v-for="attr in t.attributeNames"
                  :key="attr"
                  size="x-small"
                  variant="outlined"
                  color="secondary"
                >
                  {{ attr }}
                </v-chip>
              </div>
            </div>

            <div class="pt-3 border-t d-flex align-center justify-space-between mt-auto">
              <div>
                <div class="text-caption text-medium-emphasis">Base Price</div>
                <div class="font-weight-bold text-primary">{{ formatIdr(t.salePrice) }}</div>
              </div>
              <v-chip size="small" variant="flat" color="primary-lighten-4" class="text-primary font-weight-bold">
                {{ t.variantCount }} variants
              </v-chip>
            </div>
          </v-card>
        </v-col>
      </v-row>
    </div>
  </div>
</template>

<style scoped>
.search-box {
  min-width: 280px;
  max-width: 380px;
  flex: 1;
}
.gap-1 {
  gap: 4px;
}
.gap-3 {
  gap: 12px;
}
.font-mono {
  font-family: monospace;
}
.kanban-card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.kanban-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

@media (prefers-reduced-motion: reduce) {
  .kanban-card,
  .kanban-card:hover {
    transition: none;
    transform: none;
  }
}
</style>
