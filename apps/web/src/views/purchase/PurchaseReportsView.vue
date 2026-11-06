<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PurchaseAnalysisDto, PurchaseAnalysisGroupBy } from '@nusa-erp/core-manifest';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';

type Tab = 'purchase' | 'vendors' | 'products' | 'buyers';
const TAB_GROUP: Record<Tab, PurchaseAnalysisGroupBy> = { purchase: 'purchase', vendors: 'vendor', products: 'product', buyers: 'buyer' };
const TAB_LABEL: Record<Tab, string> = { purchase: 'Purchase analysis', vendors: 'Vendors', products: 'Products', buyers: 'Buyers' };

// Sage & Charcoal chart palette (docs/ui-overhaul-design-system.md)
const PALETTE = ['#567564', '#3A6E8C', '#8A6420', '#2F7050', '#7A5C80', '#5E7F6D', '#676D6B', '#8FAF9D'];

const route = useRoute();
const router = useRouter();

const tabFromRoute = (): Tab => {
  const last = route.path.split('/').pop() as Tab;
  return last in TAB_GROUP ? last : 'purchase';
};
const activeTab = ref<Tab>(tabFromRoute());
const chartType = ref<ViewMode>('bar');
const startDate = ref('');
const endDate = ref('');
const loading = ref(false);
const error = ref<string | null>(null);
const data = ref<PurchaseAnalysisDto | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await purchaseApiService.getAnalysis({
      groupBy: TAB_GROUP[activeTab.value],
      startDate: startDate.value || undefined,
      endDate: endDate.value || undefined,
    });
  } catch (e: any) {
    error.value = e?.message || 'The report could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(
  () => route.path,
  () => {
    if (!route.path.startsWith('/purchase/reports')) return;
    const next = tabFromRoute();
    if (next !== activeTab.value) {
      activeTab.value = next;
      load();
    }
  },
);

function changeTab(tab: Tab) {
  router.push(`/purchase/reports/${tab}`);
}

const rows = computed(() => data.value?.rows ?? []);
const isProducts = computed(() => activeTab.value === 'products');
const maxValue = computed(() => Math.max(1, ...rows.value.map((r) => r.untaxedTotal)));

const columns = computed<DataTableColumn[]>(() => [
  { key: 'name', label: activeTab.value === 'purchase' ? 'Month' : TAB_LABEL[activeTab.value].replace(/s$/, '') },
  { key: 'orderCount', label: 'Orders', width: '100px' },
  ...(isProducts.value ? [{ key: 'quantity', label: 'Quantity', width: '120px' }] : []),
  { key: 'untaxedTotal', label: 'Untaxed total', width: '170px' },
  { key: 'total', label: 'Total', width: '170px' },
  { key: 'avgOrderValue', label: 'Average order', width: '170px' },
]);

const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);
const fmtNum = (n: number) => new Intl.NumberFormat('id-ID').format(n);

// Donut: the top 7 rows plus "Others"
const donutSlices = computed(() => {
  const sorted = [...rows.value].sort((a, b) => b.untaxedTotal - a.untaxedTotal);
  const top = sorted.slice(0, 7).map((r, i) => ({ label: r.name, value: r.untaxedTotal, color: PALETTE[i] }));
  const rest = sorted.slice(7).reduce((s, r) => s + r.untaxedTotal, 0);
  if (rest > 0) top.push({ label: 'Others', value: rest, color: PALETTE[7] });
  return top;
});
const donutTotal = computed(() => donutSlices.value.reduce((s, x) => s + x.value, 0) || 1);
const donutBackground = computed(() => {
  let acc = 0;
  const stops = donutSlices.value.map((s) => {
    const from = (acc / donutTotal.value) * 100;
    acc += s.value;
    return `${s.color} ${from}% ${(acc / donutTotal.value) * 100}%`;
  });
  return stops.length ? `conic-gradient(${stops.join(', ')})` : 'var(--erp-border)';
});

// Line: one point per row (months in order)
const linePoints = computed(() => {
  const n = rows.value.length;
  return rows.value.map((r, i) => ({
    x: n === 1 ? 500 : 40 + (i / (n - 1)) * 920,
    y: 380 - (r.untaxedTotal / maxValue.value) * 340,
    label: r.name,
    value: r.untaxedTotal,
  }));
});
const linePath = computed(() => linePoints.value.map((p) => `${p.x},${p.y}`).join(' '));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Purchase analysis" subtitle="Confirmed purchase orders. Totals exclude PPN." />

    <v-tabs :model-value="activeTab" density="compact" class="mb-4" @update:model-value="changeTab($event as Tab)">
      <v-tab v-for="(label, key) in TAB_LABEL" :key="key" :value="key" class="text-none">{{ label }}</v-tab>
    </v-tabs>

    <div class="filters mb-4">
      <v-text-field v-model="startDate" type="date" label="From" variant="outlined" density="compact" hide-details @update:model-value="load" />
      <v-text-field v-model="endDate" type="date" label="To" variant="outlined" density="compact" hide-details @update:model-value="load" />
      <ViewSwitcher v-model="chartType" :available-views="['bar', 'line', 'pie']" />
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <LoadingState v-if="loading && !data" :rows="4" :columns="4" />

    <template v-else-if="data">
      <div class="kpis mb-4">
        <div class="kpi"><span class="kpi-label">Confirmed orders</span><span class="kpi-value">{{ fmtNum(data.totals.orderCount) }}</span></div>
        <div class="kpi"><span class="kpi-label">Untaxed total</span><span class="kpi-value">{{ fmt(data.totals.untaxedTotal) }}</span></div>
        <div class="kpi"><span class="kpi-label">Total incl. tax</span><span class="kpi-value">{{ fmt(data.totals.total) }}</span></div>
        <div class="kpi"><span class="kpi-label">Average order</span><span class="kpi-value">{{ fmt(data.totals.avgOrderValue) }}</span></div>
      </div>

      <section v-if="rows.length" class="chart-card mb-4" :aria-label="`${TAB_LABEL[activeTab]} chart`">
        <div v-if="chartType === 'bar'" class="bars">
          <div v-for="(r, i) in rows.slice(0, 15)" :key="r.id" class="bar-row">
            <span class="bar-label" :title="r.name">{{ r.name }}</span>
            <span class="bar-track"><span class="bar-fill" :style="{ width: `${(r.untaxedTotal / maxValue) * 100}%`, background: PALETTE[i % PALETTE.length] }" /></span>
            <span class="bar-value">{{ fmt(r.untaxedTotal) }}</span>
          </div>
        </div>

        <svg v-else-if="chartType === 'line'" viewBox="0 0 1000 420" class="line-svg" role="img" :aria-label="`${TAB_LABEL[activeTab]} trend`">
          <line x1="40" y1="380" x2="960" y2="380" stroke="var(--erp-border)" />
          <polyline :points="linePath" fill="none" stroke="#567564" stroke-width="3" stroke-linejoin="round" />
          <g v-for="p in linePoints" :key="p.label">
            <circle :cx="p.x" :cy="p.y" r="5" fill="#567564"><title>{{ p.label }}: {{ fmt(p.value) }}</title></circle>
            <text :x="p.x" y="406" text-anchor="middle" font-size="16" fill="var(--erp-text-secondary)">{{ p.label.length > 10 ? p.label.slice(0, 9) + '…' : p.label }}</text>
          </g>
        </svg>

        <div v-else class="donut-wrap">
          <div class="donut" :style="{ background: donutBackground }" role="img" aria-label="Share of untaxed total"><span class="donut-hole" /></div>
          <ul class="legend">
            <li v-for="s in donutSlices" :key="s.label">
              <span class="swatch" :style="{ background: s.color }" />
              <span class="legend-name" :title="s.label">{{ s.label }}</span>
              <span class="legend-pct">{{ ((s.value / donutTotal) * 100).toFixed(1) }}%</span>
            </li>
          </ul>
        </div>
      </section>

      <DataTable
        :rows="rows"
        :columns="columns"
        :loading="loading"
        :total="rows.length"
        hide-pagination
        :clickable-rows="false"
        empty-icon="mdi-chart-box-outline"
        empty-title="No confirmed purchases"
        empty-description="Confirm purchase orders to see the analysis."
      >
        <template #cell:name="{ item }">
          <span class="wp-strong">{{ item.name }}</span>
          <span v-if="item.subtitle && item.subtitle !== '-'" class="wp-muted sub">{{ item.subtitle }}</span>
        </template>
        <template #cell:quantity="{ item }"><span class="wp-num">{{ fmtNum(item.quantity) }}</span></template>
        <template #cell:untaxedTotal="{ item }"><span class="wp-num wp-strong">{{ fmt(item.untaxedTotal) }}</span></template>
        <template #cell:total="{ item }"><span class="wp-num">{{ fmt(item.total) }}</span></template>
        <template #cell:avgOrderValue="{ item }"><span class="wp-num">{{ fmt(item.avgOrderValue) }}</span></template>
      </DataTable>
    </template>
  </div>
</template>

<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.filters .v-text-field {
  max-width: 180px;
}

.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 12px;
}

.kpi,
.chart-card {
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 16px;
}

.kpi-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.kpi-value {
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.chart-card {
  padding: 16px;
}

.bar-row {
  display: grid;
  grid-template-columns: minmax(90px, 220px) 1fr minmax(110px, 160px);
  align-items: center;
  gap: 12px;
  padding: 4px 0;
}

.bar-label,
.legend-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.bar-track {
  height: 14px;
  background: var(--erp-border);
  border-radius: 7px;
  overflow: hidden;
}

.bar-fill {
  display: block;
  height: 100%;
  border-radius: 7px;
}

.bar-value {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.line-svg {
  width: 100%;
  height: auto;
  max-height: 320px;
}

.donut-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 24px;
}

.donut {
  position: relative;
  width: 200px;
  height: 200px;
  border-radius: 50%;
}

.donut-hole {
  position: absolute;
  inset: 40px;
  border-radius: 50%;
  background: var(--erp-surface);
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 220px;
}

.legend li {
  display: grid;
  grid-template-columns: 12px 1fr auto;
  align-items: center;
  gap: 8px;
}

.swatch {
  width: 12px;
  height: 12px;
  border-radius: 3px;
}

.legend-pct {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.sub {
  display: block;
  font-size: 12px;
}
</style>
