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
        { label: 'Penjualan kotor', value: formatIdr(r.value.totals.grossSales), hint: 'Sebelum diskon' },
        { label: 'Diskon', value: formatIdr(r.value.totals.discounts), hint: 'Diskon baris' },
        { label: 'Penjualan bersih', value: formatIdr(r.value.totals.netSales), hint: `${r.value.totals.orderCount} transaksi selesai` },
        { label: 'Retur', value: formatIdr(r.value.totals.refunds), hint: 'Dana dikembalikan pada periode' },
        { label: 'Bersih setelah retur', value: formatIdr(r.value.totals.netAfterRefunds), hint: 'Penjualan bersih − retur' },
      ]
    : [],
);

const dayCols: DataTableColumn[] = [
  { key: 'day', label: 'Tanggal (WIB)' },
  { key: 'orderCount', label: 'Transaksi', width: '120px' },
  { key: 'netSales', label: 'Penjualan bersih', width: '180px' },
  { key: 'refunds', label: 'Retur', width: '160px' },
];
const groupCols = (label: string): DataTableColumn[] => [
  { key: 'name', label },
  { key: 'orderCount', label: 'Transaksi', width: '120px' },
  { key: 'netSales', label: 'Penjualan bersih', width: '180px' },
];
const productCols: DataTableColumn[] = [
  { key: 'productName', label: 'Produk' },
  { key: 'quantity', label: 'Terjual', width: '120px' },
  { key: 'refundedQuantity', label: 'Diretur', width: '120px' },
  { key: 'netSales', label: 'Penjualan bersih', width: '180px' },
];
const methodCols: DataTableColumn[] = [
  { key: 'methodName', label: 'Metode' },
  { key: 'amount', label: 'Diterima (terkonfirmasi)', width: '200px' },
];
const sessionCols: DataTableColumn[] = [
  { key: 'sessionNumber', label: 'Sesi', width: '190px' },
  { key: 'registerName', label: 'Kasir' },
  { key: 'closedAt', label: 'Ditutup', width: '170px' },
  { key: 'expectedCash', label: 'Seharusnya', width: '150px' },
  { key: 'countedCash', label: 'Dihitung', width: '150px' },
  { key: 'cashDifference', label: 'Selisih', width: '140px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Laporan POS" subtitle="Dari transaksi yang selesai, dikelompokkan per hari WIB. Angka penjualan bukan setoran kas atau dana yang sudah mengendap di bank." />

    <section class="wp-card mb-4" aria-label="Filter laporan">
      <div class="wp-toolbar">
        <v-text-field v-model="dateFrom" type="date" label="Dari" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateTo" type="date" label="Sampai" density="compact" variant="outlined" hide-details />
        <v-select v-model="registerId" :items="registers.map((x) => ({ value: x.id, title: x.name }))" label="Kasir" clearable density="compact" variant="outlined" hide-details />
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
          <h2 class="wp-section-title">Per hari</h2>
          <DataTable :columns="dayCols" :rows="r.byDay" hide-pagination :clickable-rows="false" empty-title="Tidak ada penjualan" empty-description="Tidak ada transaksi selesai pada rentang ini.">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
            <template #cell:refunds="{ item }"><span class="wp-num">{{ Number(item.refunds) ? formatIdr(item.refunds) : '—' }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">Per metode pembayaran</h2>
          <DataTable :columns="methodCols" :rows="r.byPaymentMethod" hide-pagination :clickable-rows="false" empty-title="Tidak ada pembayaran" empty-description="Hanya pembayaran yang sudah dikonfirmasi.">
            <template #cell:amount="{ item }"><span class="wp-num">{{ formatIdr(item.amount) }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">Per kasir</h2>
          <DataTable :columns="groupCols('Kasir')" :rows="r.byRegister.map((x) => ({ ...x, id: x.registerId, name: x.registerName }))" hide-pagination :clickable-rows="false" empty-title="—" empty-description="">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
          </DataTable>
        </section>
        <section>
          <h2 class="wp-section-title">Per petugas</h2>
          <DataTable :columns="groupCols('Petugas')" :rows="r.byCashier.map((x) => ({ ...x, id: x.userId ?? 'none', name: x.cashierName }))" hide-pagination :clickable-rows="false" empty-title="—" empty-description="">
            <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
          </DataTable>
        </section>
      </div>

      <h2 class="wp-section-title mt-6">Per produk (50 teratas)</h2>
      <DataTable :columns="productCols" :rows="r.byProduct.map((x) => ({ ...x, id: x.productId }))" hide-pagination :clickable-rows="false" empty-title="Tidak ada produk terjual" empty-description="" class="mb-6">
        <template #cell:quantity="{ item }"><span class="wp-num">{{ formatQty(item.quantity) }}</span></template>
        <template #cell:refundedQuantity="{ item }"><span class="wp-num">{{ Number(item.refundedQuantity) ? formatQty(item.refundedQuantity) : '—' }}</span></template>
        <template #cell:netSales="{ item }"><span class="wp-num">{{ formatIdr(item.netSales) }}</span></template>
      </DataTable>

      <h2 class="wp-section-title">Selisih kas sesi yang ditutup</h2>
      <DataTable
        :columns="sessionCols"
        :rows="r.sessions.map((x) => ({ ...x, id: x.sessionId }))"
        hide-pagination
        empty-title="Tidak ada sesi ditutup"
        empty-description="Sesi muncul setelah ditutup pada rentang tanggal ini."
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
