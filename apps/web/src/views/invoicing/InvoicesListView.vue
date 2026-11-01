<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { InvoiceListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import KanbanBoard from '@/components/common/KanbanBoard.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import PaginationControl from '@/components/fragments/PaginationControl.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import InvoiceStateChips from '@/features/invoicing/components/InvoiceStateChips.vue';
import { invoicingApi, type DocumentGroup, type InvoiceQuery } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { DOCUMENT_META, formatDate, formatIdr, isOverdue } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const nav = useInvoicingNavigation();
const { openContact } = useMasterDataNavigation();

const currentViewMode = ref<ViewMode>('list');

const kanbanColumns = [
  { key: 'DRAFT', label: 'Draft', tone: 'var(--erp-text-secondary)' },
  { key: 'NOT_PAID', label: 'Not paid', tone: 'var(--erp-status-warning)' },
  { key: 'PARTIAL', label: 'Partially paid', tone: 'var(--erp-status-info)' },
  { key: 'PAID', label: 'Paid', tone: 'var(--erp-status-success)' },
  { key: 'CANCELLED', label: 'Cancelled', tone: 'var(--erp-status-error)' },
];
const columnOf = (inv: InvoiceListItemDto) => (inv.status === 'CANCELLED' ? 'CANCELLED' : inv.status === 'DRAFT' ? 'DRAFT' : inv.paymentState);

const group = computed(() => (route.meta.documentGroup as DocumentGroup) ?? 'customer');
type Filter = 'all' | 'DRAFT' | 'NOT_PAID' | 'PARTIAL' | 'PAID' | 'CANCELLED' | 'DP';
const filter = ref<Filter>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);

const link = computed(() => ({
  partnerId: (route.query.partnerId as string) || undefined,
  salesOrderId: (route.query.salesOrderId as string) || undefined,
  purchaseOrderId: (route.query.purchaseOrderId as string) || undefined,
  originInvoiceId: (route.query.originInvoiceId as string) || undefined,
  downPayment: route.query.downPayment === 'true' ? true : undefined,
}));
const hasLink = computed(() => Object.values(link.value).some((v) => v !== undefined));

const query = computed<InvoiceQuery>(() => {
  const f = filter.value;
  return {
    group: group.value,
    ...(f === 'DRAFT' || f === 'CANCELLED' ? { status: f } : {}),
    ...(f === 'NOT_PAID' || f === 'PARTIAL' || f === 'PAID' ? { paymentState: f } : {}),
    ...(f === 'DP' ? { downPayment: true } : {}),
    ...link.value,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  };
});
const list = useRequest(() => invoicingApi.getInvoices(query.value));
watch([filter, search, link], () => (page.value = 1));
watch(query, () => list.run(), { immediate: true, deep: true });

const filters = computed<FilterOption[]>(() => [
  { id: 'all', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'NOT_PAID', label: 'Not paid' },
  { id: 'PARTIAL', label: 'Partially paid' },
  { id: 'PAID', label: 'Paid' },
  ...(group.value === 'customer' ? [{ id: 'DP', label: 'Down payment' }] : []),
  { id: 'CANCELLED', label: 'Cancelled' },
]);

const titles: Record<DocumentGroup, { title: string; subtitle: string }> = {
  customer: { title: 'Customer Invoices', subtitle: 'Sales invoices and down payments. Drafts have no journal impact until they are posted.' },
  vendor: { title: 'Vendor Bills', subtitle: 'Purchase bills from vendors, numbered separately from the vendor reference.' },
  credit: { title: 'Credit Notes', subtitle: 'Corrections of posted invoices and bills, created from the origin document.' },
};

const canCreate = computed(() => auth.hasPermission('invoicing.create') && group.value !== 'credit');
const columns = computed<DataTableColumn[]>(() => [
  { key: 'documentNumber', label: 'Number', width: '170px' },
  { key: 'partnerName', label: group.value === 'vendor' ? 'Vendor' : 'Partner' },
  ...(group.value === 'vendor' ? [{ key: 'vendorReference', label: 'Vendor reference', width: '150px' }] : []),
  { key: 'invoiceDate', label: 'Date', width: '120px' },
  { key: 'dueDate', label: 'Due date', width: '120px' },
  { key: 'originDocumentNumber', label: 'Source', width: '150px' },
  { key: 'totalAmount', label: 'Total', width: '150px' },
  { key: 'amountDue', label: 'Amount due', width: '150px' },
  { key: 'status', label: 'Status', width: '150px' },
]);

function clearLink() {
  router.replace({ path: route.path });
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader :title="titles[group].title" :subtitle="titles[group].subtitle">
      <template #actions>
        <v-btn
          v-if="canCreate"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="nav.newInvoice(group === 'vendor' ? 'VENDOR_BILL' : 'CUSTOMER_INVOICE')"
        >
          {{ group === 'vendor' ? 'New vendor bill' : 'New invoice' }}
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search number, partner, reference or SO/PO…" />
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </template>
    </FilterToolbar>
    <div v-if="hasLink" class="link-filter mb-3">
      <v-icon icon="mdi-link-variant" size="16" />
      <span>Showing documents linked to the selected record</span>
      <button type="button" class="link-clear" @click="clearLink">Clear filter</button>
    </div>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :empty-icon="group === 'vendor' ? DOCUMENT_META.VENDOR_BILL.icon : DOCUMENT_META.CUSTOMER_INVOICE.icon"
      empty-title="No documents yet"
      :empty-description="group === 'credit' ? 'Credit notes are created from a posted invoice or bill.' : 'Create a document manually or invoice a confirmed order directly.'"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: InvoiceListItemDto) => nav.openInvoice(row)"
    >
      <template #cell:documentNumber="{ item }">
        <span class="doc">{{ item.documentNumber ?? 'Draft' }}</span>
        <span v-if="item.isDownPayment" class="tag">Down payment</span>
      </template>
      <template #cell:partnerName="{ item }">
        <button
          v-if="item.partnerId"
          type="button"
          class="link-btn"
          @click.stop="openContact(item.partnerId, item.partnerName)"
        >
          {{ item.partnerName }}
        </button>
        <span v-else>{{ item.partnerName }}</span>
      </template>
      <template #cell:vendorReference="{ item }"><span class="muted">{{ item.vendorReference || '—' }}</span></template>
      <template #cell:invoiceDate="{ item }">{{ formatDate(item.invoiceDate) }}</template>
      <template #cell:dueDate="{ item }">
        <span :class="{ overdue: isOverdue(item.dueDate, item.amountDue) }">{{ formatDate(item.dueDate) }}</span>
      </template>
      <template #cell:originDocumentNumber="{ item }"><span class="muted">{{ item.originDocumentNumber || '—' }}</span></template>
      <template #cell:totalAmount="{ item }"><span class="num">{{ formatIdr(item.totalAmount) }}</span></template>
      <template #cell:amountDue="{ item }"><span class="num strong">{{ item.status === 'POSTED' ? formatIdr(item.amountDue) : '—' }}</span></template>
      <template #cell:status="{ item }">
        <InvoiceStateChips :status="item.status" :payment-state="item.paymentState" :overdue="isOverdue(item.dueDate, item.amountDue)" />
      </template>
    </DataTable>

    <template v-else>
      <KanbanBoard :columns="kanbanColumns" :items="list.data.value?.items ?? []" :column-of="columnOf" disabled @open="(row: InvoiceListItemDto) => nav.openInvoice(row)">
        <template #card="{ item }">
          <div class="kcard" @click="nav.openInvoice(item)">
            <div class="kcard-row">
              <div class="d-flex align-center gap-1">
                <span class="doc">{{ item.documentNumber ?? 'Draft' }}</span>
                <span v-if="item.isDownPayment" class="tag">DP</span>
              </div>
              <span class="muted">{{ formatDate(item.invoiceDate) }}</span>
            </div>
            <div class="kcard-partner">
              <button
                v-if="item.partnerId"
                type="button"
                class="link-btn"
                @click.stop="openContact(item.partnerId, item.partnerName)"
              >
                {{ item.partnerName }}
              </button>
              <template v-else>{{ item.partnerName }}</template>
            </div>
            <div v-if="item.originDocumentNumber" class="kcard-sub">
              <span>Source: {{ item.originDocumentNumber }}</span>
            </div>
            <div class="kcard-row mt-1">
              <span class="muted text-caption" :class="{ overdue: isOverdue(item.dueDate, item.amountDue) }">
                Due: {{ formatDate(item.dueDate) }}
              </span>
              <span class="num strong">{{ formatIdr(item.totalAmount) }}</span>
            </div>
            <div v-if="item.status === 'POSTED' && Number(item.amountDue) > 0 && Number(item.amountDue) !== Number(item.totalAmount)" class="kcard-row text-caption">
              <span class="text-caption text-muted">Due:</span>
              <span class="num wp-negative">{{ formatIdr(item.amountDue) }}</span>
            </div>
          </div>
        </template>
      </KanbanBoard>
      <PaginationControl
        v-if="(list.data.value?.total ?? 0) > 0"
        class="mt-2"
        :total="list.data.value?.total ?? 0"
        :page="page"
        :limit="limit"
        :disabled="list.loading.value"
        @update:page="page = $event"
        @update:limit="limit = $event"
      />
    </template>
  </div>
</template>

<style scoped>
.kcard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
}

.kcard-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 4px 8px;
}

.kcard-partner {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kcard-sub {
  font-size: 11px;
  color: var(--erp-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.doc {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tag {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-primary-active);
  background-color: var(--erp-primary-soft);
  padding: 2px 6px;
  border-radius: var(--erp-radius-sm);
}

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.num {
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.overdue {
  color: var(--erp-status-error);
  font-weight: 600;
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

.link-clear:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
