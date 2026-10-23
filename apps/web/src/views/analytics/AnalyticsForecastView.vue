<script setup lang="ts">
import { computed, onMounted } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { analyticsApi, formatMonth } from '@/features/analytics/analytics.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const forecast = useRequest(() => analyticsApi.getForecast());
onMounted(() => forecast.run());
const f = computed(() => forecast.data.value);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Proyeksi Pendapatan"
      subtitle="Proyeksi tren linear (kuadrat terkecil) dari pendapatan terkonfirmasi enam bulan terakhir. Ini perpanjangan tren, bukan jaminan hasil."
    />
    <v-alert v-if="forecast.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ forecast.error.value }}</v-alert>
    <v-skeleton-loader v-if="forecast.loading.value && !f" type="table" />

    <section v-if="f" class="wp-card" aria-labelledby="forecast-title">
      <h2 id="forecast-title" class="wp-section-title">Dasar dan proyeksi</h2>
      <v-alert v-if="f.insufficientData" type="info" variant="tonal" density="compact" class="mb-3">
        Proyeksi memerlukan pesanan terkonfirmasi pada sedikitnya tiga dari enam bulan terakhir.
      </v-alert>
      <div class="wp-table-scroll">
        <table class="wp-table">
          <thead>
            <tr><th>Bulan</th><th>Jenis</th><th class="wp-num">Pesanan</th><th class="wp-num">Pendapatan</th></tr>
          </thead>
          <tbody>
            <tr v-for="m in f.basis" :key="m.month">
              <td>{{ formatMonth(m.month) }}</td>
              <td class="wp-muted">Aktual</td>
              <td class="wp-num">{{ m.orders }}</td>
              <td class="wp-num">{{ formatIdr(m.revenue) }}</td>
            </tr>
            <tr v-for="p in f.projection" :key="p.month" class="wp-selected">
              <td>{{ formatMonth(p.month) }}</td>
              <td class="wp-strong">Proyeksi</td>
              <td class="wp-num">—</td>
              <td class="wp-num wp-strong">{{ formatIdr(p.revenue) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
