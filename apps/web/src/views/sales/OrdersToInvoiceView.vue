<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { salesApiService, type SalesQueryParams } from '@/features/sales/api/sales.service';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { newKey } from '@/features/invoicing/invoicing.meta';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useWorkspaceStore } from '@/stores/workspace';

function formatCurrency(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

const router = useRouter();
const route = useRoute();
const workspaceStore = useWorkspaceStore();
const { openContact } = useMasterDataNavigation();

const isUpsellMode = computed(() => route.path.includes('upsell'));

const pageTitle = computed(() => (isUpsellMode.value ? 'Orders to Upsell' : 'Orders to Invoice'));
const pageSubtitle = computed(() =>
  isUpsellMode.value
    ? 'Sales orders where delivered or service quantities exceed the originally ordered amount, requiring customer approval or an invoice update'
    : 'Confirmed sales orders that have delivered or ordered quantities ready for customer invoice generation',
);

const loading = ref(false);
const orders = ref<SalesOrderListItemDto[]>([]);
const search = ref('');
const currentPage = ref(1);
const totalPages = ref(1);
const totalRecords = ref(0);
const pageSize = 20;

// Multi-selection state
const selectedIds = ref<string[]>([]);
const batchInvoiceDialogOpen = ref(false);
const batchCreating = ref(false);
const batchError = ref<string | null>(null);
const batchSuccessMessage = ref<string | null>(null);
const batchBasis = ref<'ORDERED' | 'DELIVERED'>('ORDERED');

const isAllSelected = computed(
  () => orders.value.length > 0 && orders.value.every((o) => selectedIds.value.includes(o.id)),
);
const isSomeSelected = computed(
  () => selectedIds.value.length > 0 && !isAllSelected.value,
);

const selectedOrders = computed(() =>
  orders.value.filter((o) => selectedIds.value.includes(o.id)),
);

const selectedTotalAmount = computed(() =>
  selectedOrders.value.reduce((sum, o) => sum + parseFloat(o.totalAmount || '0'), 0),
);

function toggleSelectAll() {
  if (isAllSelected.value) {
    selectedIds.value = [];
  } else {
    selectedIds.value = orders.value.map((o) => o.id);
  }
}

function toggleSelect(id: string) {
  const idx = selectedIds.value.indexOf(id);
  if (idx === -1) {
    selectedIds.value.push(id);
  } else {
    selectedIds.value.splice(idx, 1);
  }
}

const columns: DataTableColumn[] = [
  { key: 'select', label: '', width: '48px' },
  { key: 'documentNumber', label: 'Order Number', sortable: true },
  { key: 'customerName', label: 'Customer', sortable: true },
  { key: 'quotationDate', label: 'Order Date', sortable: true },
  { key: 'salespersonName', label: 'Salesperson' },
  { key: 'totalAmount', label: 'Total Amount', sortable: true },
  { key: 'invoiceStatus', label: 'Invoice Status' },
  { key: 'actions', label: 'Actions' },
];

async function loadData() {
  loading.value = true;
  try {
    const params: SalesQueryParams = {
      page: currentPage.value,
      limit: pageSize,
      search: search.value || undefined,
    };
    const res = isUpsellMode.value
      ? await salesApiService.getOrdersToUpsell(params)
      : await salesApiService.getOrdersToInvoice(params);

    orders.value = res.data;
    totalRecords.value = res.meta.total;
    totalPages.value = res.meta.totalPages;
    // Remove IDs from selected that are no longer in orders
    selectedIds.value = selectedIds.value.filter((id) => orders.value.some((o) => o.id === id));
  } catch (err: any) {
    console.error('Failed to load orders:', err);
  } finally {
    loading.value = false;
  }
}

function handleSearch(val: string) {
  search.value = val;
  currentPage.value = 1;
  loadData();
}

function handlePageChange(page: number) {
  currentPage.value = page;
  loadData();
}

function viewDetail(id: string) {
  router.push(`/sales/orders/${id}`);
}

async function executeBatchInvoice() {
  if (selectedIds.value.length === 0) return;
  batchCreating.value = true;
  batchError.value = null;

  let successCount = 0;
  const errors: string[] = [];

  for (const orderId of selectedIds.value) {
    try {
      await invoicingApi.invoiceSalesOrder(orderId, {
        kind: 'REGULAR',
        basis: batchBasis.value,
        requestKey: newKey(),
      });
      successCount++;
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(msg);
    }
  }

  batchCreating.value = false;

  if (errors.length > 0 && successCount === 0) {
    batchError.value = `Failed to create invoices: ${errors[0]}`;
  } else {
    batchInvoiceDialogOpen.value = false;
    batchSuccessMessage.value = `Successfully created ${successCount} customer invoice(s)${errors.length ? ` (${errors.length} skipped)` : ''}.`;
    selectedIds.value = [];
    await loadData();
    setTimeout(() => {
      batchSuccessMessage.value = null;
    }, 5000);
  }
}

function navigateToCustomerInvoices() {
  workspaceStore.openTab({
    moduleId: 'invoicing',
    viewId: 'customer-invoices',
    title: 'Customer Invoices',
    icon: 'mdi-receipt-text-outline',
    path: '/invoicing/customer-invoices',
    closable: true,
  });
  router.push('/invoicing/customer-invoices');
}

watch(() => route.path, () => {
  currentPage.value = 1;
  selectedIds.value = [];
  loadData();
});

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader
      :title="pageTitle"
      :subtitle="pageSubtitle"
    />

    <v-alert
      v-if="batchSuccessMessage"
      type="success"
      variant="tonal"
      density="compact"
      closable
      class="mb-3"
      @click:close="batchSuccessMessage = null"
    >
      <div class="d-flex align-center justify-space-between flex-wrap gap-2">
        <span>{{ batchSuccessMessage }}</span>
        <v-btn size="x-small" variant="text" color="success" prepend-icon="mdi-arrow-right" @click="navigateToCustomerInvoices">
          View Invoices
        </v-btn>
      </div>
    </v-alert>

    <!-- Batch Selection Bar -->
    <v-card
      v-if="selectedIds.length > 0"
      variant="flat"
      color="primary-lighten-5"
      class="mb-3 pa-3 d-flex align-center justify-space-between flex-wrap gap-2 border border-primary rounded-lg"
    >
      <div class="d-flex align-center gap-3">
        <v-chip color="primary" variant="flat" size="small" class="font-weight-bold">
          {{ selectedIds.length }} orders selected
        </v-chip>
        <span class="text-caption text-primary font-weight-medium">
          Total: {{ formatCurrency(selectedTotalAmount) }}
        </span>
      </div>
      <div class="d-flex align-center gap-2">
        <v-btn
          color="primary"
          variant="flat"
          size="small"
          prepend-icon="mdi-receipt-text-plus-outline"
          :loading="batchCreating"
          @click="batchInvoiceDialogOpen = true"
        >
          Create Invoices ({{ selectedIds.length }})
        </v-btn>
        <v-btn variant="text" size="small" color="secondary" @click="selectedIds = []">
          Deselect All
        </v-btn>
      </div>
    </v-card>

    <div class="wp-toolbar">
      <SearchField
        :model-value="search"
        placeholder="Search number or customer…"
        @update:model-value="handleSearch"
      />
    </div>

    <DataTable
      :columns="columns"
      :rows="orders"
      :loading="loading"
      :total="totalRecords"
      :page="currentPage"
      :limit="pageSize"
      :empty-icon="isUpsellMode ? 'mdi-trending-up' : 'mdi-check-all'"
      :empty-title="isUpsellMode ? 'No Upsell Orders' : 'All caught up!'"
      :empty-description="isUpsellMode ? 'There are currently no orders with upselling quantities.' : 'There are currently no confirmed sales orders waiting to be invoiced.'"
      row-clickable
      @update:page="handlePageChange"
      @row-click="(row) => viewDetail(row.id)"
    >
      <template #header:select>
        <v-checkbox-btn
          :model-value="isAllSelected"
          :indeterminate="isSomeSelected"
          density="compact"
          hide-details
          @click.stop="toggleSelectAll"
        />
      </template>

      <template #cell:select="{ item }">
        <v-checkbox-btn
          :model-value="selectedIds.includes(item.id)"
          density="compact"
          hide-details
          @click.stop="toggleSelect(item.id)"
        />
      </template>

      <template #cell:documentNumber="{ item }">
        <div class="d-flex align-center gap-2">
          <span class="font-weight-bold text-primary">{{ item.documentNumber }}</span>
          <v-icon v-if="item.isLocked" icon="mdi-lock" size="14" color="grey" title="Locked order" />
        </div>
      </template>

      <template #cell:customerName="{ item }">
        <div>
          <button
            v-if="item.customerId"
            type="button"
            class="link-btn font-weight-medium"
            @click.stop="openContact(item.customerId, item.customerName)"
          >
            {{ item.customerName }}
          </button>
          <div v-else class="font-weight-medium">{{ item.customerName }}</div>
        </div>
        <div v-if="item.customerReference" class="text-caption text-muted">
          Ref: {{ item.customerReference }}
        </div>
      </template>

      <template #cell:quotationDate="{ item }">
        {{ formatDate(item.quotationDate) }}
      </template>

      <template #cell:salespersonName="{ item }">
        <span>{{ item.salespersonName || '—' }}</span>
      </template>

      <template #cell:totalAmount="{ item }">
        <span class="font-weight-bold">{{ formatCurrency(item.totalAmount) }}</span>
      </template>

      <template #cell:invoiceStatus="{ item }">
        <v-chip
          size="small"
          :color="isUpsellMode ? 'info' : 'warning'"
          variant="flat"
          :prepend-icon="isUpsellMode ? 'mdi-trending-up' : 'mdi-receipt-text-outline'"
        >
          {{ isUpsellMode ? 'Upselling' : 'To Invoice' }}
        </v-chip>
      </template>

      <template #cell:actions="{ item }">
        <v-btn
          color="primary"
          variant="flat"
          size="small"
          prepend-icon="mdi-arrow-right"
          @click.stop="viewDetail(item.id)"
        >
          {{ isUpsellMode ? 'Review Upsell' : 'View & Invoice' }}
        </v-btn>
      </template>
    </DataTable>

    <!-- Batch Invoice Confirmation Dialog -->
    <v-dialog v-model="batchInvoiceDialogOpen" max-width="520" persistent>
      <v-card rounded="lg" class="pa-4">
        <v-card-title class="pa-0 mb-2 font-weight-bold d-flex align-center gap-2">
          <v-icon icon="mdi-receipt-text-plus-outline" color="primary" />
          Create Invoices ({{ selectedIds.length }} Orders)
        </v-card-title>
        <v-divider class="mb-3" />
        <v-card-text class="pa-0 py-2">
          <v-alert v-if="batchError" type="error" variant="tonal" density="compact" class="mb-3">
            {{ batchError }}
          </v-alert>

          <p class="text-body-2 mb-3 text-medium-emphasis">
            This will create draft customer invoices for each of the selected sales orders without having to open them individually.
          </p>

          <div class="bg-grey-lighten-4 pa-3 rounded-lg mb-3">
            <div class="d-flex justify-space-between mb-1">
              <span class="text-caption font-weight-medium">Selected Orders:</span>
              <span class="text-caption font-weight-bold">{{ selectedIds.length }} orders</span>
            </div>
            <div class="d-flex justify-space-between">
              <span class="text-caption font-weight-medium">Total Amount:</span>
              <span class="text-caption font-weight-bold text-success">{{ formatCurrency(selectedTotalAmount) }}</span>
            </div>
          </div>

          <v-radio-group v-model="batchBasis" density="compact" label="Invoicing Basis" hide-details class="mb-2">
            <v-radio value="ORDERED" label="Ordered quantities (standard for all ordered lines)" />
            <v-radio value="DELIVERED" label="Delivered quantities (only lines delivered via warehouse)" />
          </v-radio-group>
        </v-card-text>
        <v-divider class="my-3" />
        <v-card-actions class="pa-0 justify-end gap-2">
          <v-btn variant="text" :disabled="batchCreating" @click="batchInvoiceDialogOpen = false">
            Cancel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="batchCreating"
            prepend-icon="mdi-check"
            @click="executeBatchInvoice"
          >
            Generate Invoices
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
  width: 100%;
}
.wp-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
.gap-2 {
  gap: 8px;
}
.gap-3 {
  gap: 12px;
}
.wp-page :deep(button:focus-visible),
.wp-page :deep(a:focus-visible) {
  outline: 2px solid var(--erp-focus-ring, #5E7F6D);
  outline-offset: 2px;
}
</style>
