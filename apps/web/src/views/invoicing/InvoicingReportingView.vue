<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PartnerBalanceRowDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const nav = useInvoicingNavigation();
const side = ref<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
const report = useRequest(() => invoicingApi.getPartnerBalances(side.value));
watch(side, () => report.run(), { immediate: true });

const options: FilterOption[] = [
  { id: 'CUSTOMER', label: 'Piutang pelanggan', icon: 'mdi-account-cash-outline' },
  { id: 'VENDOR', label: 'Utang vendor', icon: 'mdi-truck-outline' },
];
const totals = computed(() => {
  const rows = report.data.value ?? [];
  return {
    due: rows.reduce((a, r) => a + Number(r.amountDue), 0),
    overdue: rows.reduce((a, r) => a + Number(r.overdueAmount), 0),
  };
});
const columns: DataTableColumn[] = [
  { key: 'partnerName', label: 'Mitra' },
  { key: 'documentCount', label: 'Dokumen terbuka', width: '150px' },
  { key: 'overdueAmount', label: 'Jatuh tempo', width: '180px' },
  { key: 'amountDue', label: 'Saldo', width: '180px' },
];

function openPartner(row: PartnerBalanceRowDto) {
  const path = row.side === 'CUSTOMER' ? '/invoicing/customer-invoices' : '/invoicing/vendor-bills';
  nav.open(`${path}?partnerId=${row.partnerId}`, row.partnerName, 'mdi-account-outline', row.side === 'CUSTOMER' ? 'customer-invoices' : 'vendor-bills', `partnerId=${row.partnerId}`);
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader title="Saldo Piutang & Utang" subtitle="Saldo per mitra dari dokumen diposting yang belum lunas; nota kredit mengurangi saldo." />
    <FilterToolbar v-model="side" :options="options" class="mb-4" />
    <v-alert v-if="report.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ report.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="report.data.value ?? []"
      :loading="report.loading.value"
      hide-pagination
      empty-icon="mdi-check-circle-outline"
      :empty-title="side === 'CUSTOMER' ? 'Tidak ada piutang terbuka' : 'Tidak ada utang terbuka'"
      empty-description="Semua dokumen yang diposting sudah lunas."
      @row-click="openPartner"
    >
      <template #cell:partnerName="{ item }"><span class="strong">{{ item.partnerName }}</span></template>
      <template #cell:overdueAmount="{ item }"><span class="num" :class="{ alert: Number(item.overdueAmount) > 0 }">{{ formatIdr(item.overdueAmount) }}</span></template>
      <template #cell:amountDue="{ item }"><span class="num strong">{{ formatIdr(item.amountDue) }}</span></template>
    </DataTable>
    <dl v-if="(report.data.value ?? []).length" class="totals">
      <div><dt>Total jatuh tempo</dt><dd class="alert">{{ formatIdr(totals.overdue) }}</dd></div>
      <div><dt>Total saldo</dt><dd>{{ formatIdr(totals.due) }}</dd></div>
    </dl>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.alert {
  color: var(--erp-status-error);
}

.totals {
  display: flex;
  justify-content: flex-end;
  gap: 32px;
  margin: 12px 0 0;
  font-size: 13px;
}

.totals dt {
  color: var(--erp-text-secondary);
}

.totals dd {
  margin: 2px 0 0;
  font-weight: 700;
  font-size: 15px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
