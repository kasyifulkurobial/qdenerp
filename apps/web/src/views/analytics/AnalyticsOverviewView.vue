<script setup lang="ts">
import { computed, onMounted } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { analyticsApi, formatMonth } from '@/features/analytics/analytics.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const overview = useRequest(() => analyticsApi.getOverview());
onMounted(() => overview.run());
const o = computed(() => overview.data.value);
const change = computed(() => {
  const pct = o.value?.lastMonthChangePct;
  if (pct === null || pct === undefined) return 'Belum ada pembanding';
  return `${pct > 0 ? '+' : ''}${pct.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Dasbor Eksekutif" subtitle="Pesanan penjualan terkonfirmasi perusahaan aktif, enam bulan terakhir termasuk bulan berjalan (WIB)." />
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>
    <v-skeleton-loader v-if="overview.loading.value && !o" type="article" />

    <template v-if="o">
      <section class="wp-card mb-4" aria-label="Ringkasan">
        <dl class="wp-facts">
          <div><dt>Pendapatan 6 bulan</dt><dd class="wp-strong">{{ formatIdr(o.totalRevenue) }}</dd></div>
          <div><dt>Pesanan terkonfirmasi</dt><dd>{{ o.totalOrders }}</dd></div>
          <div><dt>Rata-rata nilai pesanan</dt><dd>{{ formatIdr(o.averageOrderValue) }}</dd></div>
          <div><dt>Bulan lalu dibanding sebelumnya</dt><dd>{{ change }}</dd></div>
        </dl>
      </section>

      <div class="analytics-grid">
        <section class="wp-card" aria-labelledby="monthly-title">
          <h2 id="monthly-title" class="wp-section-title">Pendapatan per bulan</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Bulan</th><th class="wp-num">Pesanan</th><th class="wp-num">Pendapatan</th></tr>
              </thead>
              <tbody>
                <tr v-for="m in o.months" :key="m.month">
                  <td>{{ formatMonth(m.month) }}</td>
                  <td class="wp-num">{{ m.orders }}</td>
                  <td class="wp-num">{{ formatIdr(m.revenue) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="wp-card" aria-labelledby="customers-title">
          <h2 id="customers-title" class="wp-section-title">Pelanggan utama</h2>
          <p v-if="!o.topCustomers.length" class="wp-hint">Belum ada pesanan terkonfirmasi dalam enam bulan terakhir.</p>
          <div v-else class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Pelanggan</th><th class="wp-num">Pesanan</th><th class="wp-num">Pendapatan</th></tr>
              </thead>
              <tbody>
                <tr v-for="c in o.topCustomers" :key="c.name">
                  <td class="wp-strong">{{ c.name }}</td>
                  <td class="wp-num">{{ c.orders }}</td>
                  <td class="wp-num">{{ formatIdr(c.revenue) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.analytics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: 16px;
}

.analytics-grid .wp-table {
  min-width: 360px;
}
</style>
