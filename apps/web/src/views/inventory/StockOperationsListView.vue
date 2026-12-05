<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { OperationScheduleBucket, StockOperationListItemDto, StockOperationStatus, StockOperationType } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import OperationStatusChip from '@/features/inventory/components/OperationStatusChip.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { MANUAL_OPERATION_TYPES, OPERATION_TYPES, OPERATION_TYPE_META, STATUS_META, formatDate } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInventoryNavigation();
const { openContact } = useMasterDataNavigation();

/** Fixed by the route for Receipts / Deliveries / Transfers / Adjustments; free on the Operations page. */
const routeType = computed(() => route.meta.operationType as StockOperationType | undefined);
const typeFilter = ref<StockOperationType | ''>('');
const effectiveType = computed(() => routeType.value ?? (typeFilter.value || undefined));

const viewMode = ref<ViewMode>('list');
const initialStatus = route.query.status as StockOperationStatus | undefined;
const status = ref<'all' | StockOperationStatus>(initialStatus && initialStatus in STATUS_META ? initialStatus : 'all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const BUCKET_LABELS: Record<OperationScheduleBucket, string> = {
  before: 'before yesterday',
  yesterday: 'yesterday',
  today: 'today',
  day_1: 'tomorrow',
  day_2: 'in 2 days',
  after: 'after 2 days',
};

// Links from Smart Buttons and Overview Kanban Cards
const linkFilter = computed(() => ({
  salesOrderId: (route.query.salesOrderId as string) || undefined,
  purchaseOrderId: (route.query.purchaseOrderId as string) || undefined,
  returnOfId: (route.query.returnOfId as string) || undefined,
  productId: (route.query.productId as string) || undefined,
  warehouseId: (route.query.warehouseId as string) || undefined,
  late: route.query.late === 'true' ? true : undefined,
  backorders: route.query.backorders === 'true' ? true : undefined,
  scheduleBucket: (route.query.scheduleBucket as OperationScheduleBucket) || undefined,
}));
const hasLinkFilter = computed(() => Object.values(linkFilter.value).some(Boolean));
const isDocumentLink = computed(() => Boolean(linkFilter.value.salesOrderId || linkFilter.value.purchaseOrderId || linkFilter.value.returnOfId || linkFilter.value.productId));
const linkFilterLabel = computed(() => {
  if (isDocumentLink.value) return 'Showing the operations linked to the selected document';
  const parts: string[] = [];
  if (linkFilter.value.late) parts.push('late');
  if (linkFilter.value.backorders) parts.push('back order');
  const bucket = linkFilter.value.scheduleBucket ? ` scheduled ${BUCKET_LABELS[linkFilter.value.scheduleBucket] ?? ''}` : '';
  const scope = linkFilter.value.warehouseId ? ' for the selected warehouse' : '';
  return `Showing ${parts.length ? parts.join(' & ') + ' ' : ''}operations${bucket}${scope}`;
});

const list = useRequest(() =>
  inventoryApi.getOperations({
    type: effectiveType.value,
    status: status.value === 'all' ? undefined : status.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: viewMode.value === 'kanban' ? 100 : limit.value,
    ...linkFilter.value,
  }),
);

watch([effectiveType, status, search, linkFilter], () => (page.value = 1));
watch([effectiveType, status, search, page, limit, viewMode, linkFilter], () => list.run(), { immediate: true });

const statusOptions = computed<FilterOption[]>(() => [
  { id: 'all', label: 'All' },
  ...(['DRAFT', 'READY', 'DONE', 'CANCELLED'] as StockOperationStatus[]).map((s) => ({ id: s, label: STATUS_META[s].label })),
]);

const typeOptions = OPERATION_TYPES.map((t) => ({ value: t, title: OPERATION_TYPE_META[t].title }));

const title = computed(() => (routeType.value ? OPERATION_TYPE_META[routeType.value].title : 'Operations'));
const subtitle = computed(() => {
  switch (routeType.value) {
    case 'RECEIPT':
      return 'Goods coming in from vendors. Stock increases only once a receipt is validated.';
    case 'DELIVERY':
      return 'Goods going out to customers. Stock availability is checked on validation.';
    case 'INTERNAL_TRANSFER':
      return 'Stock moved between internal locations without changing the company total.';
    case 'ADJUSTMENT':
      return 'Stock corrections from physical counts. The difference is calculated when posted.';
    default:
      return 'Receipts, deliveries, transfers and adjustments in one list.';
  }
});

const creatableTypes = computed(() =>
  (routeType.value ? [routeType.value] : MANUAL_OPERATION_TYPES).filter((t) => auth.hasPermission(OPERATION_TYPE_META[t].createPermission)),
);

const columns = computed<DataTableColumn[]>(() => [
  { key: 'documentNumber', label: 'Document', width: '170px' },
  ...(routeType.value ? [] : [{ key: 'type', label: 'Type', width: '150px' }]),
  { key: 'route', label: 'Source → Destination' },
  { key: 'partnerName', label: 'Partner' },
  { key: 'originDocumentNumber', label: 'Source document', width: '160px' },
  { key: 'scheduledDate', label: 'Scheduled', width: '130px' },
  { key: 'status', label: 'Status', width: '110px' },
]);

const kanbanColumns = computed(() =>
  (['DRAFT', 'READY', 'DONE', 'CANCELLED'] as StockOperationStatus[]).map((s) => ({
    status: s,
    label: STATUS_META[s].label,
    items: (list.data.value?.items ?? []).filter((o) => o.status === s),
  })),
);

function clearLinkFilter() {
  router.replace({ path: route.path });
}

function open(item: StockOperationListItemDto) {
  nav.openOperation(item);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader :title="title" :subtitle="subtitle">
      <template #actions>
        <ViewSwitcher v-model="viewMode" :available-views="['list', 'kanban']" />
        <template v-if="creatableTypes.length === 1">
          <v-btn color="primary" prepend-icon="mdi-plus" class="text-none" elevation="0" @click="nav.newOperation(creatableTypes[0]!)">
            New {{ OPERATION_TYPE_META[creatableTypes[0]!].singular.toLowerCase() }}
          </v-btn>
        </template>
        <v-menu v-else-if="creatableTypes.length > 1">
          <template #activator="{ props }">
            <v-btn v-bind="props" color="primary" prepend-icon="mdi-plus" append-icon="mdi-chevron-down" class="text-none" elevation="0">
              New operation
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item
              v-for="t in creatableTypes"
              :key="t"
              :prepend-icon="OPERATION_TYPE_META[t].icon"
              :title="OPERATION_TYPE_META[t].title"
              @click="nav.newOperation(t)"
            />
          </v-list>
        </v-menu>
      </template>
    </PageHeader>

    <div class="inv-toolbar mb-4">
      <FilterToolbar v-model="status" :options="statusOptions">
        <template #append>
          <v-select
            v-if="!routeType"
            v-model="typeFilter"
            :items="[{ value: '', title: 'All types' }, ...typeOptions]"
            density="compact"
            variant="outlined"
            hide-details
            class="type-select"
            aria-label="Filter by operation type"
          />
          <SearchField v-model="search" placeholder="Search document number, partner or SO/PO…" />
        </template>
      </FilterToolbar>
      <div v-if="hasLinkFilter" class="link-filter mt-2">
        <v-icon :icon="isDocumentLink ? 'mdi-link-variant' : 'mdi-filter-variant'" size="16" />
        <span>{{ linkFilterLabel }}</span>
        <button type="button" class="link-clear" @click="clearLinkFilter">Clear filter</button>
      </div>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ list.error.value }}
    </v-alert>

    <DataTable
      v-if="viewMode === 'list'"
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :empty-icon="routeType ? OPERATION_TYPE_META[routeType].icon : 'mdi-swap-horizontal'"
      empty-title="No stock operations yet"
      :empty-description="isDocumentLink ? 'This document has no linked stock operations yet.' : hasLinkFilter ? 'No operations match this filter.' : 'Operations created manually or from confirmed orders appear here.'"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="open"
    >
      <template #cell:documentNumber="{ item }">
        <span class="doc-number">{{ item.documentNumber }}</span>
      </template>
      <template #cell:type="{ item }">
        <span class="type-cell">
          <v-icon :icon="OPERATION_TYPE_META[item.type as StockOperationType].icon" size="16" />
          {{ OPERATION_TYPE_META[item.type as StockOperationType].singular }}
        </span>
      </template>
      <template #cell:route="{ item }">
        <span class="route-cell">{{ item.sourceLocationCode }} <span class="route-arrow">→</span> {{ item.destinationLocationCode }}</span>
      </template>
      <template #cell:partnerName="{ item }">
        <div v-if="item.partnerId && item.partnerName" class="d-flex align-center gap-1">
          <button
            type="button"
            class="link-btn"
            @click.stop="openContact(item.partnerId, item.partnerName)"
          >
            {{ item.partnerName }}
          </button>
          <v-tooltip text="Open master contact" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                icon="mdi-arrow-top-right"
                variant="text"
                size="x-small"
                color="primary"
                class="product-link-btn"
                aria-label="Open master contact"
                @click.stop="openContact(item.partnerId, item.partnerName)"
              />
            </template>
          </v-tooltip>
        </div>
        <span v-else>{{ item.partnerName || '—' }}</span>
      </template>
      <template #cell:originDocumentNumber="{ item }">{{ item.originDocumentNumber || '—' }}</template>
      <template #cell:scheduledDate="{ item }">{{ formatDate(item.scheduledDate) }}</template>
      <template #cell:status="{ item }"><OperationStatusChip :status="item.status" :waiting="item.isWaiting" /></template>
    </DataTable>

    <div v-else class="kanban-board">
      <section v-for="col in kanbanColumns" :key="col.status" class="kanban-column" :aria-label="col.label">
        <header class="kanban-header">
          <OperationStatusChip :status="col.status" />
          <span class="kanban-count">{{ col.items.length }}</span>
        </header>
        <v-progress-linear v-if="list.loading.value" indeterminate color="primary" height="2" />
        <button v-for="item in col.items" :key="item.id" type="button" class="kanban-card" @click="open(item)">
          <span class="doc-number">{{ item.documentNumber }}</span>
          <span class="kanban-partner">{{ item.partnerName || OPERATION_TYPE_META[item.type].singular }}</span>
          <span class="kanban-meta">
            <span>{{ item.sourceLocationCode }} → {{ item.destinationLocationCode }}</span>
            <span>{{ formatDate(item.scheduledDate) }}</span>
          </span>
        </button>
        <p v-if="!list.loading.value && col.items.length === 0" class="kanban-empty">No documents</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.type-select {
  width: 190px;
  flex: none;
}

.link-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.link-clear {
  background: none;
  border: none;
  padding: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-primary-hover);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.doc-number {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.type-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--erp-text-secondary);
}

.route-cell {
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.route-arrow {
  color: var(--erp-text-muted);
}

.kanban-board {
  display: grid;
  grid-template-columns: repeat(4, minmax(240px, 1fr));
  gap: 12px;
  overflow-x: auto;
}

.kanban-column {
  background-color: var(--erp-hover);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 10px;
  min-height: 320px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kanban-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 6px;
}

.kanban-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.kanban-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.kanban-card:focus-visible,
.link-clear:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.kanban-card:hover {
  border-color: var(--erp-primary);
}

.kanban-partner {
  font-size: 13px;
  color: var(--erp-text-primary);
}

.kanban-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--erp-text-secondary);
}

.kanban-empty {
  font-size: 12px;
  color: var(--erp-text-muted);
  text-align: center;
  margin: 24px 0;
}
</style>
