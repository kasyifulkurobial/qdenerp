<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { PosRegisterDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { formatDateTime, formatIdr, formatQty, localDayIso } from '@/features/pos/pos.meta';

const nav = usePosNavigation();
const openSessionRow = (x: { sessionId: string; sessionNumber: string }) => nav.openSession({ id: x.sessionId, sessionNumber: x.sessionNumber });
const today = localDayIso();
const dateFrom = ref(`${today.slice(0, 8)}01`);
const dateTo = ref(today);
const registerId = ref<string | null>(null);
const registers = ref<PosRegisterDto[]>([]);
onMounted(async () => {
  try {
    registers.value = await posApi.getRegisters();
  } catch {
    registers.value = [];
  }
});

const report = useRequest(() => posApi.getReport({ dateFrom: dateFrom.value || undefined, dateTo: dateTo.value || undefined, registerId: registerId.value ?? undefined }));
watch([dateFrom, dateTo, registerId], () => report.run(), { immediate: true });

const r = computed(() => report.data.value);
const tiles = computed(() =>
  r.value
    ? [
        { label: 'Gross sales', value: formatIdr(r.value.totals.grossSales), hint: 'Before discounts' },
        { label: 'Discounts', value: formatIdr(r.value.totals.discounts), hint: 'Line discounts' },
        { label: 'Net sales', value: formatIdr(r.value.totals.netSales), hint: `${r.value.totals.orderCount} completed orders, excluding PPN` },
        ...(Number(r.value.totals.taxes) ? [{ label: 'Output VAT (PPN)', value: formatIdr(r.value.totals.taxes), hint: 'Collected, net of refunds' }] : []),
        { label: 'Refunds', value: formatIdr(r.value.totals.refunds), hint: 'Refunded in the period, excluding PPN' },
        { label: 'Net after refunds', value: formatIdr(r.value.totals.netAfterRefunds), hint: 'Net sales − refunds' },
      ]
    : [],
);

const dayCols: DataTableColumn[] = [
  { key: 'day', label: 'Date (WIB)' },
  { key: 'orderCount', label: 'Orders', width: '120px' },
  { key: 'netSales', label: 'Net sales', width: '180px' },
  { key: 'refunds', label: 'Refunds', width: '160px' },
];
const groupCols = (label: string): DataTableColumn[] => [
  { key: 'name', label },
  { key: 'orderCount', label: 'Orders', width: '120px' },
  { key: 'netSales', label: 'Net sales', width: '180px' },
];
const productCols: DataTableColumn[] = [
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Sold', width: '120px' },
  { key: 'refundedQuantity', label: 'Refunded', width: '120px' },
  { key: 'netSales', label: 'Net sales', width: '180px' },
];
const methodCols: DataTableColumn[] = [
  { key: 'methodName', label: 'Method' },
  { key: 'amount', label: 'Received (confirmed)', width: '200px' },
];
const sessionCols: DataTableColumn[] = [
  { key: 'sessionNumber', label: 'Session', width: '190px' },
  { key: 'registerName', label: 'Register' },
  { key: 'closedAt', label: 'Closed', width: '170px' },
  { key: 'expectedCash', label: 'Expected', width: '150px' },
  { key: 'countedCash', label: 'Counted', width: '150px' },
  { key: 'cashDifference', label: 'Difference', width: '140px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Reporting" subtitle="From completed orders, grouped by WIB day. Sales figures are not cash deposits or money that has settled in the bank." />

    <section class="wp-card mb-4" aria-label="Report filters">
      <div class="wp-toolbar">
        <v-text-field v-model="dateFrom" type="date" label="From" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateTo" type="date" label="To" density="compact" variant="outlined" hide-details />
        <v-select v-model="registerId" :items="registers.map((x) => ({ value: x.id, title: x.name }))" label="Register" clearable density="compact" variant="outlined" hide-details />
      </div>
    </section>
    <v-alert v-if="report.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ report.error.value }}</v-alert>

    <div class="wp-stat-strip summary mb-6" :aria-busy="report.loading.value">
      <div v-for="t in tiles" :key="t.label" class="wp-stat">
        <span class="wp-stat-value">{{ t.value }}</span>
        <span class="wp-stat-label">{{ t.label }}</span>
        <span class="wp-stat-hint">{{ t.hint }}</span>
      </div>
    </div>

    <template v-if="r">
      <div class="report-grid">
        <section>
          <h2 class="wp-section-title">By day</h2>
          <DataTable :columns="dayCols" :rows="r.byDay" hide-pagination :clickable-rows="false" empty-title="No sales" empty-description="No completed orders in this range.">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
            <template #cell:refunds="{ item }"><span class="wp-num">{{ Number(item.refunds) ? formatIdr(item.refunds) : '—' }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">By payment method</h2>
          <DataTable :columns="methodCols" :rows="r.byPaymentMethod" hide-pagination :clickable-rows="false" empty-title="No payments" empty-description="Only confirmed payments are counted.">
            <template #cell:amount="{ item }"><span class="wp-num">{{ formatIdr(item.amount) }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">By register</h2>
          <DataTable :columns="groupCols('Register')" :rows="r.byRegister.map((x) => ({ ...x, id: x.registerId, name: x.registerName }))" hide-pagination :clickable-rows="false" empty-title="—" empty-description="">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">By cashier</h2>
          <DataTable :columns="groupCols('Cashier')" :rows="r.byCashier.map((x) => ({ ...x, id: x.userId ?? 'none', name: x.cashierName }))" hide-pagination :clickable-rows="false" empty-title="—" empty-description="">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
          </DataTable>
        </section>
      </div>

      <h2 class="wp-section-title mt-6">By product (top 50)</h2>
      <DataTable :columns="productCols" :rows="r.byProduct.map((x) => ({ ...x, id: x.productId }))" hide-pagination :clickable-rows="false" empty-title="No products sold" empty-description="" class="mb-6">
        <template #cell:quantity="{ item }"><span class="wp-num">{{ formatQty(item.quantity) }}</span></template>
        <template #cell:refundedQuantity="{ item }"><span class="wp-num">{{ Number(item.refundedQuantity) ? formatQty(item.refundedQuantity) : '—' }}</span></template>
        <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
      </DataTable>

      <h2 class="wp-section-title">Cash differences of closed sessions</h2>
      <DataTable
        :columns="sessionCols"
        :rows="r.sessions.map((x) => ({ ...x, id: x.sessionId }))"
        hide-pagination
        empty-title="No closed sessions"
        empty-description="Sessions appear once they are closed within this date range."
        @row-click="openSessionRow"
      >
        <template #cell:sessionNumber="{ item }"><span class="wp-code">{{ item.sessionNumber }}</span></template>
        <template #cell:closedAt="{ item }">{{ formatDateTime(item.closedAt) }}</template>
        <template #cell:expectedCash="{ item }"><span class="wp-num">{{ formatIdr(item.expectedCash) }}</span></template>
        <template #cell:countedCash="{ item }"><span class="wp-num">{{ formatIdr(item.countedCash) }}</span></template>
        <template #cell:cashDifference="{ item }"><span class="wp-num" :class="{ 'wp-negative': Number(item.cashDifference) !== 0 }">{{ formatIdr(item.cashDifference) }}</span></template>
      </DataTable>
    </template>
  </div>
</template>

<style scoped>
.summary .wp-stat {
  cursor: default;
}

.summary .wp-stat:hover {
  background: none;
}

.report-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 20px;
}

@media (max-width: 480px) {
  .report-grid {
    grid-template-columns: 1fr;
  }
}
</style>
