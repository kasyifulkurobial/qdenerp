<script setup lang="ts">
import { ref, watch } from 'vue';
import type { MrpBomListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import { useAuthStore } from '@/stores/auth';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { formatQty } from '@/features/pos/pos.meta';

const auth = useAuthStore();
const open = useTabNavigation('manufacturing');
const search = ref('');
const showArchived = ref(false);
const list = useRequest(() => manufacturingApi.getBoms({ search: search.value.trim() || undefined, includeArchived: showArchived.value }));
watch([search, showArchived], () => list.run(), { immediate: true });

const ON = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const OFF = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
const columns: DataTableColumn[] = [
  { key: 'code', label: 'Reference', width: '180px' },
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Makes', width: '140px' },
  { key: 'componentCount', label: 'Components', width: '120px' },
  { key: 'operationCount', label: 'Operations', width: '120px' },
  { key: 'unitCost', label: 'Cost per unit', width: '150px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];
const openBom = (b?: MrpBomListItemDto) => (b ? open(`/manufacturing/boms/${b.id}`, b.code, 'mdi-file-tree-outline', 'bom', b.id) : open('/manufacturing/boms/new', 'New bill of materials', 'mdi-plus-box-outline', 'bom-new'));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Bills of Materials" subtitle="The recipe of a product: the components it needs and the work-center operations it goes through. Costs use current average costs.">
      <template #actions><v-btn v-if="auth.hasPermission('manufacturing.boms.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openBom()">New bill of materials</v-btn></template>
    </PageHeader>
    <div class="wp-toolbar mb-4">
      <SearchField v-model="search" placeholder="Search reference or product…" />
      <v-switch v-model="showArchived" label="Show archived" color="primary" inset hide-details density="compact" />
    </div>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination clickable-rows empty-icon="mdi-file-tree-outline" empty-title="No bills of materials" empty-description="Add the components and operations of a product to start producing it." @row-click="openBom">
      <template #cell:code="{ item }">
        <span class="wp-code">{{ item.code }}</span>
        <span v-if="item.type === 'PHANTOM'" class="wp-muted"> · Kit</span>
        <span v-else-if="item.type === 'SUBCONTRACT'" class="wp-muted"> · Subcontracting</span>
        <span v-else-if="item.makeToOrder" class="wp-muted"> · Make to order</span>
      </template>
      <template #cell:productName="{ item }"><span class="wp-strong">{{ item.productName }}</span></template>
      <template #cell:quantity="{ item }">{{ formatQty(item.quantity) }} {{ item.uomSymbol }}</template>
      <template #cell:unitCost="{ item }"><span class="wp-num">{{ formatIdr(item.unitCost) }}</span></template>
      <template #cell:isActive="{ item }"><ToneChip :tone="item.isActive ? ON : OFF" /></template>
    </DataTable>
  </div>
</template>
