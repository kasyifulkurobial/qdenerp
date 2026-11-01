<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { salesApiService } from '@/features/sales/api/sales.service';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import { useWorkspaceStore } from '@/stores/workspace';

interface SalesCustomerItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  type: string;
  quotationsCount: number;
  ordersCount: number;
  totalSales: number;
  lastOrderDate: string | null;
  isActive: boolean;
}

const router = useRouter();
const workspaceStore = useWorkspaceStore();

const loading = ref(false);
const customers = ref<SalesCustomerItem[]>([]);
const search = ref('');
const activeFilter = ref<'with_orders' | 'all'>('with_orders');
const currentPage = ref(1);
const totalPages = ref(1);
const totalRecords = ref(0);
const pageSize = 20;

const filterOptions: FilterOption[] = [
  { id: 'with_orders', label: 'With Orders / Quotations' },
  { id: 'all', label: 'All Customers' },
];

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Customer Name', sortable: true },
  { key: 'contact', label: 'Contact Info' },
  { key: 'quotationsCount', label: 'Quotations', align: 'center', width: '130px' },
  { key: 'ordersCount', label: 'Confirmed Orders', align: 'center', width: '150px' },
  { key: 'totalSales', label: 'Total Sales (IDR)', align: 'right', width: '180px' },
  { key: 'lastOrderDate', label: 'Last Order', width: '140px' },
  { key: 'actions', label: 'Actions', align: 'right', width: '220px' },
];

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount);
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
}

async function loadData() {
  loading.value = true;
  try {
    const res = await salesApiService.getSalesCustomers({
      page: currentPage.value,
      limit: pageSize,
      search: search.value.trim() || undefined,
      hasOrdersOnly: activeFilter.value === 'with_orders',
    });
    customers.value = res.data;
    totalRecords.value = res.meta.total;
    totalPages.value = res.meta.totalPages;
  } catch (err) {
    console.error('Failed to load sales customers:', err);
  } finally {
    loading.value = false;
  }
}

function handleSearch(val: string) {
  search.value = val;
  currentPage.value = 1;
  loadData();
}

function handleFilterChange(val: string) {
  activeFilter.value = val as 'with_orders' | 'all';
  currentPage.value = 1;
  loadData();
}

function handlePageChange(page: number) {
  currentPage.value = page;
  loadData();
}

function createQuotation(customer: SalesCustomerItem) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotation-new',
    title: 'New Quotation',
    icon: 'mdi-plus-box-outline',
    path: `/sales/quotations/new?customerId=${customer.id}`,
    closable: true,
  });
  router.push(`/sales/quotations/new?customerId=${customer.id}`);
}

function viewCustomerOrders(customer: SalesCustomerItem) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'orders',
    title: `Orders - ${customer.name}`,
    icon: 'mdi-clipboard-list-outline',
    path: `/sales/orders?customerId=${customer.id}`,
    closable: true,
  });
  router.push(`/sales/orders?customerId=${customer.id}`);
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <div class="d-flex align-center justify-between mb-4">
      <PageHeader
        title="Customers"
        subtitle="Manage customers with existing quotations and sales order history within the Sales module"
      />
    </div>

    <div class="d-flex flex-wrap align-center justify-space-between gap-3 mb-4">
      <div class="d-flex align-center gap-3">
        <FilterToolbar
          :options="filterOptions"
          :model-value="activeFilter"
          @update:model-value="handleFilterChange"
        />
        <SearchField
          :model-value="search"
          placeholder="Search customer by name, email, phone..."
          @update:model-value="handleSearch"
        />
      </div>
    </div>

    <DataTable
      :columns="columns"
      :rows="customers"
      :loading="loading"
      :total="totalRecords"
      :page="currentPage"
      :limit="pageSize"
      empty-icon="mdi-account-search-outline"
      empty-title="No Customers Found"
      empty-description="No customers found matching the selected filter criteria."
      @update:page="handlePageChange"
    >
      <template #cell:name="{ item }">
        <div class="d-flex align-center gap-2">
          <v-avatar size="32" color="primary" variant="tonal">
            <v-icon :icon="item.type === 'COMPANY' ? 'mdi-domain' : 'mdi-account'" size="18" />
          </v-avatar>
          <div>
            <div class="font-weight-bold">{{ item.name }}</div>
            <div class="text-caption text-muted">{{ item.type === 'COMPANY' ? 'Company' : 'Individual' }}</div>
          </div>
        </div>
      </template>

      <template #cell:contact="{ item }">
        <div class="text-caption">
          <div v-if="item.email" class="d-flex align-center gap-1">
            <v-icon icon="mdi-email-outline" size="14" color="grey" />
            <span>{{ item.email }}</span>
          </div>
          <div v-if="item.phone" class="d-flex align-center gap-1">
            <v-icon icon="mdi-phone-outline" size="14" color="grey" />
            <span>{{ item.phone }}</span>
          </div>
          <span v-if="!item.email && !item.phone" class="text-muted">—</span>
        </div>
      </template>

      <template #cell:quotationsCount="{ item }">
        <v-chip
          v-if="item.quotationsCount > 0"
          size="small"
          color="info"
          variant="tonal"
          prepend-icon="mdi-file-document-outline"
        >
          {{ item.quotationsCount }} draft
        </v-chip>
        <span v-else class="text-muted">0</span>
      </template>

      <template #cell:ordersCount="{ item }">
        <v-chip
          v-if="item.ordersCount > 0"
          size="small"
          color="success"
          variant="tonal"
          prepend-icon="mdi-check-circle-outline"
        >
          {{ item.ordersCount }} confirmed
        </v-chip>
        <span v-else class="text-muted">0</span>
      </template>

      <template #cell:totalSales="{ item }">
        <span class="font-weight-bold text-success">{{ formatCurrency(item.totalSales) }}</span>
      </template>

      <template #cell:lastOrderDate="{ item }">
        <span class="text-caption">{{ formatDate(item.lastOrderDate) }}</span>
      </template>

      <template #cell:actions="{ item }">
        <div class="d-flex align-center justify-end gap-2">
          <v-btn
            size="small"
            variant="text"
            color="primary"
            prepend-icon="mdi-file-plus-outline"
            @click.stop="createQuotation(item)"
          >
            Quotation
          </v-btn>
          <v-btn
            size="small"
            variant="tonal"
            color="secondary"
            prepend-icon="mdi-clipboard-list-outline"
            @click.stop="viewCustomerOrders(item)"
          >
            Orders
          </v-btn>
        </div>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
  width: 100%;
}
.gap-2 {
  gap: 8px;
}
.gap-3 {
  gap: 12px;
}
.gap-1 {
  gap: 4px;
}
.text-muted {
  color: #64748b;
}
</style>

