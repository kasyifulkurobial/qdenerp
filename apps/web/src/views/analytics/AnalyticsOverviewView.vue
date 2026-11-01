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
  if (pct === null || pct === undefined) return 'No comparison yet';
  return `${pct > 0 ? '+' : ''}${pct.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Executive Dashboard" subtitle="Confirmed sales orders of the active company over the last six months, including the current month (WIB)." />
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>
    <v-skeleton-loader v-if="overview.loading.value && !o" type="article" />

    <template v-if="o">
      <section class="wp-card mb-4" aria-label="Overview">
        <dl class="wp-facts">
          <div><dt>Revenue, 6 months</dt><dd class="wp-strong">{{ formatIdr(o.totalRevenue) }}</dd></div>
          <div><dt>Confirmed orders</dt><dd>{{ o.totalOrders }}</dd></div>
          <div><dt>Average order value</dt><dd>{{ formatIdr(o.averageOrderValue) }}</dd></div>
          <div><dt>Last month vs the month before</dt><dd>{{ change }}</dd></div>
        </dl>
      </section>

      <div class="analytics-grid">
        <section class="wp-card" aria-labelledby="monthly-title">
          <h2 id="monthly-title" class="wp-section-title">Revenue per month</h2>
          <div class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Month</th><th class="wp-num">Orders</th><th class="wp-num">Revenue</th></tr>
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
          <h2 id="customers-title" class="wp-section-title">Top customers</h2>
          <p v-if="!o.topCustomers.length" class="wp-hint">No confirmed orders in the last six months.</p>
          <div v-else class="wp-table-scroll">
            <table class="wp-table">
              <thead>
                <tr><th>Customer</th><th class="wp-num">Orders</th><th class="wp-num">Revenue</th></tr>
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
