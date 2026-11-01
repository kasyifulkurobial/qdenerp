<script setup lang="ts">
import { computed, onMounted } from 'vue';
import type { PaymentListItemDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const nav = useInvoicingNavigation();
const overview = useRequest(() => invoicingApi.getOverview());
onMounted(() => overview.run());

const tiles = computed(() => {
  const d = overview.data.value;
  if (!d) return [];
  return [
    { label: 'Receivables not paid', value: formatIdr(d.receivableDue), hint: `${d.unpaidCustomerInvoices} invoices`, path: '/invoicing/customer-invoices', viewId: 'customer-invoices', title: 'Customer Invoices' },
    { label: 'Receivables overdue', value: formatIdr(d.receivableOverdue), hint: 'Past the due date', path: '/invoicing/reporting', viewId: 'reporting', title: 'Reporting', alert: Number(d.receivableOverdue) > 0 },
    { label: 'Payables not paid', value: formatIdr(d.payableDue), hint: `${d.unpaidVendorBills} bills`, path: '/invoicing/vendor-bills', viewId: 'vendor-bills', title: 'Vendor Bills' },
    { label: 'Payables overdue', value: formatIdr(d.payableOverdue), hint: 'Past the due date', path: '/invoicing/reporting', viewId: 'reporting', title: 'Reporting', alert: Number(d.payableOverdue) > 0 },
    { label: 'Draft invoices', value: String(d.draftCustomerInvoices), hint: 'Not posted yet', path: '/invoicing/customer-invoices', viewId: 'customer-invoices', title: 'Customer Invoices' },
    { label: 'Draft bills', value: String(d.draftVendorBills), hint: 'Not posted yet', path: '/invoicing/vendor-bills', viewId: 'vendor-bills', title: 'Vendor Bills' },
  ];
});

const columns: DataTableColumn[] = [
  { key: 'paymentNumber', label: 'Number', width: '170px' },
  { key: 'paymentDate', label: 'Date', width: '120px' },
  { key: 'partnerName', label: 'Partner' },
  { key: 'amount', label: 'Amount', width: '170px' },
];
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader title="Overview" subtitle="Calculated from posted documents and active payment allocations. Not a full financial report." />
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>

    <div class="stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 6" :key="n" class="stat" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="stat" @click="nav.open(tile.path, tile.title, 'mdi-receipt-text-outline', tile.viewId)">
        <span class="stat-value" :class="{ alert: tile.alert }">{{ tile.value }}</span>
        <span class="stat-label">{{ tile.label }}</span>
        <span class="stat-hint">{{ tile.hint }}</span>
      </button>
    </div>

    <h2 class="section-title">Recent payments</h2>
    <DataTable
      :columns="columns"
      :rows="overview.data.value?.recentPayments ?? []"
      :loading="overview.loading.value"
      hide-pagination
      empty-icon="mdi-cash-multiple"
      empty-title="No payments yet"
      empty-description="Payments appear once they are registered on a posted invoice or bill."
      @row-click="(p: PaymentListItemDto) => nav.openPayment(p)"
    >
      <template #cell:paymentNumber="{ item }"><span class="strong">{{ item.paymentNumber }}</span></template>
      <template #cell:paymentDate="{ item }">{{ formatDate(item.paymentDate) }}</template>
      <template #cell:amount="{ item }">
        <span class="num">{{ item.direction === 'INBOUND' ? '+' : '−' }} {{ formatIdr(item.amount) }}</span>
        <span v-if="item.status === 'CANCELLED'" class="muted"> (cancelled)</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.stat-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 84px;
  padding: 16px 20px;
  text-align: left;
  background: none;
  border: none;
  border-right: 1px solid var(--erp-divider);
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.stat:hover {
  background-color: var(--erp-hover);
}

.stat:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.stat-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
  font-variant-numeric: tabular-nums;
}

.stat-value.alert {
  color: var(--erp-status-error);
}

.stat-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.stat-hint {
  font-size: 11px;
  color: var(--erp-text-muted);
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-muted);
}
</style>
