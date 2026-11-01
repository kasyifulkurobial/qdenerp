<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { salesApiService, type SalesQueryParams } from '@/features/sales/api/sales.service';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';

function formatCurrency(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

const router = useRouter();
const { openContact } = useMasterDataNavigation();

const loading = ref(false);
const orders = ref<SalesOrderListItemDto[]>([]);
const search = ref('');
const currentPage = ref(1);
const totalPages = ref(1);
const totalRecords = ref(0);
const pageSize = 20;

const columns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Order Number', sortable: true },
  { key: 'customerName', label: 'Customer', sortable: true },
  { key: 'quotationDate', label: 'Order Date', sortable: true },
  { key: 'salespersonName', label: 'Salesperson' },
  { key: 'totalAmount', label: 'Total Amount', align: 'right', sortable: true },
  { key: 'invoiceStatus', label: 'Invoice Status' },
  { key: 'actions', label: 'Actions', align: 'right' },
];

async function loadData() {
  loading.value = true;
  try {
    const params: SalesQueryParams = {
      page: currentPage.value,
      limit: pageSize,
      search: search.value || undefined,
    };
    const res = await salesApiService.getOrdersToInvoice(params);
    orders.value = res.data;
    totalRecords.value = res.meta.total;
    totalPages.value = res.meta.totalPages;
  } catch (err: any) {
    console.error('Failed to load orders to invoice:', err);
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

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader
      title="Orders to Invoice"
      subtitle="Confirmed sales orders that have delivered or ordered quantities ready for customer invoice generation"
    />

    <div class="wp-toolbar">
      <SearchField
        :model-value="search"
        placeholder="Search orders to invoice by order number, customer..."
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
      empty-icon="mdi-check-all"
      empty-title="All caught up!"
      empty-description="There are currently no confirmed sales orders waiting to be invoiced."
      row-clickable
      @update:page="handlePageChange"
      @row-click="(row) => viewDetail(row.id)"
    >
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
        <v-chip size="small" color="warning" variant="flat" prepend-icon="mdi-receipt-text-outline">
          To Invoice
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
          View & Invoice
        </v-btn>
      </template>
    </DataTable>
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
</style>
