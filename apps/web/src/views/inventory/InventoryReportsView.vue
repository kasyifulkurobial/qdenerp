<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import type { StockMovesAnalysisDto } from '@nusa-erp/core-manifest';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';

type InventoryReportTab = 'moves' | 'categories' | 'warehouses' | 'products';

const router = useRouter();
const route = useRoute();

const activeTab = ref<InventoryReportTab>('moves');
const activeChartType = ref<ViewMode>('bar');
const loading = ref(false);
const error = ref<string | null>(null);
const reportData = ref<StockMovesAnalysisDto | null>(null);
const selectedCompareIds = ref<string[]>([]);

// Sage & Charcoal Business Desktop palette (Qdencraft)
const CHART_PALETTE = [
  '#567564', // Deep Sage (primary action tone)
  '#3A6E8C', // Steel / Muted Slate Blue
  '#8A6420', // Warm Ochre
  '#2F7050', // Forest Green
  '#7A5C80', // Muted Plum
  '#5E7F6D', // Sage-deep
  '#676D6B', // Charcoal Mute
  '#8FAF9D', // Brand Sage
];

function determineActiveTab(): InventoryReportTab {
  if (route.path.includes('categories')) return 'categories';
  if (route.path.includes('warehouses')) return 'warehouses';
  if (route.path.includes('products')) return 'products';
  return 'moves';
}

function handleTabChange(tab: InventoryReportTab) {
  activeTab.value = tab;
  selectedCompareIds.value = [];
  router.push(`/inventory/reports/${tab}`);
}

async function loadData() {
  activeTab.value = determineActiveTab();
  loading.value = true;
  error.value = null;
  try {
    const data = await inventoryApi.getMovesAnalysis();
    reportData.value = data;
  } catch (err: any) {
    console.error('Failed to load inventory moves analysis:', err);
    error.value = err?.message || 'Failed to load inventory analysis data';
  } finally {
    loading.value = false;
  }
}

const kpis = computed(() => reportData.value?.kpis ?? {
  totalMovements: 0,
  totalInQty: 0,
  totalOutQty: 0,
  netChangeQty: 0,
  turnoverRate: 0,
});

// Normalized raw list depending on current active tab
const currentTabRawList = computed(() => {
  if (!reportData.value) return [];
  switch (activeTab.value) {
    case 'moves':
      return reportData.value.monthlyTrajectory.map((t) => ({
        id: t.period,
        name: t.period,
        inQty: t.inQty,
        outQty: t.outQty,
        totalQty: t.inQty + t.outQty,
        netQty: t.netQty,
      }));
    case 'categories':
      return reportData.value.categoryBreakdown.map((c) => ({
        id: c.categoryId,
        name: c.categoryName,
        totalMovements: c.totalMovements,
        inQty: c.inQty,
        outQty: c.outQty,
        totalQty: c.totalQty,
        percentage: c.percentage,
      }));
    case 'warehouses':
      return reportData.value.warehouseBreakdown.map((w) => ({
        id: w.warehouseId,
        name: `${w.warehouseName} (${w.warehouseCode})`,
        totalMovements: w.totalMovements,
        inQty: w.inQty,
        outQty: w.outQty,
        totalQty: w.inQty + w.outQty,
      }));
    case 'products':
      return reportData.value.productBreakdown.map((p) => ({
        id: p.productId,
        name: p.sku ? `${p.sku} - ${p.productName}` : p.productName,
        inQty: p.inQty,
        outQty: p.outQty,
        totalQty: p.inQty + p.outQty,
        netQty: p.netQty,
      }));
  }
});

// Comparison options for dropdown
const comparisonOptions = computed(() => {
  return currentTabRawList.value.map((row) => ({
    id: row.id,
    name: row.name,
  }));
});

// Filtered data based on comparison selection
const filteredReportData = computed(() => {
  const list = currentTabRawList.value;
  if (!list.length) return [];
  if (!selectedCompareIds.value.length) return list;
  return list.filter((row) => selectedCompareIds.value.includes(row.id));
});

// Max value for scaling
const maxChartValue = computed(() => {
  const data = filteredReportData.value;
  if (!data.length) return 100;
  return Math.max(...data.map((d: any) => d.totalQty || (d.inQty + d.outQty) || 0), 10);
});

// Total aggregate throughput quantity
const totalAggregateQty = computed(() => {
  const data = filteredReportData.value;
  return data.reduce((sum: number, d: any) => sum + (d.totalQty || 0), 0);
});

// Bar chart geometry (1000 x 420 full space)
const barChartGeometry = computed(() => {
  const data = filteredReportData.value;
  if (!data.length) return { items: [], maxChartValue: 100 };

  const max = maxChartValue.value || 1;
  const total = totalAggregateQty.value || 1;
  const count = data.length;

  const padLeft = 100;
  const padRight = 40;
  const baselineY = 330;
  const maxBarH = 280;
  const availableW = 1000 - padLeft - padRight;
  const slotW = availableW / count;
  const barW = Math.min(76, Math.max(28, slotW * 0.58));

  const items = data.map((item: any, i: number) => {
    const val = item.totalQty || (item.inQty + item.outQty) || 0;
    const relativePct = Math.min(100, Math.max(6, Math.round((val / max) * 100)));
    const sharePct = Math.round((val / total) * 100);
    const center = padLeft + (i + 0.5) * slotW;
    const x = center - barW / 2;
    const barH = Math.max(8, (val / max) * maxBarH);
    const y = baselineY - barH;

    return {
      id: item.id || i,
      name: item.name,
      value: val,
      inQty: item.inQty,
      outQty: item.outQty,
      relativePct,
      sharePct,
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
      center,
      x,
      y,
      barW,
      barH,
    };
  });

  return { items, maxChartValue: max };
});

const barChartItems = computed(() => barChartGeometry.value.items);

// Donut slices computation (Circumference = 2 * PI * 115 = 722.566)
interface DonutSlice {
  id: string;
  name: string;
  value: number;
  percent: number;
  color: string;
  dashLength: number;
  dashOffset: number;
}

const CIRCUMFERENCE = 722.566;

const donutSlices = computed<DonutSlice[]>(() => {
  const data = filteredReportData.value;
  const total = totalAggregateQty.value;
  if (!data.length || total === 0) return [];

  let accumulatedFraction = 0;

  return data.map((item: any, i: number) => {
    const val = item.totalQty || (item.inQty + item.outQty) || 0;
    const fraction = total > 0 ? Math.max(0, val / total) : 0;
    const dashLength = fraction * CIRCUMFERENCE;
    const dashOffset = accumulatedFraction * CIRCUMFERENCE;
    accumulatedFraction += fraction;

    return {
      id: item.id || String(i),
      name: item.name,
      value: val,
      percent: Math.round(fraction * 100),
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
      dashLength,
      dashOffset,
    };
  });
});

// Line graph coordinates computation (1000 x 420 full space)
const lineChartData = computed(() => {
  const data = filteredReportData.value;
  if (!data.length) return { inLineD: '', inAreaD: '', outLineD: '', outAreaD: '', points: [], isSingle: false };

  const width = 1000;
  const height = 420;
  const padLeft = 100;
  const padRight = 40;
  const padTop = 50;
  const padBottom = 90;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom; // 280
  const max = maxChartValue.value || 1;
  const baseline = padTop + chartH; // 330

  if (data.length === 1 && data[0]) {
    const item = data[0];
    const val = item.totalQty || 0;
    const x = padLeft + chartW / 2;
    const y = baseline - (val / max) * chartH;
    return {
      inLineD: `M ${padLeft} ${y} L ${width - padRight} ${y}`,
      inAreaD: `M ${padLeft} ${y} L ${width - padRight} ${y} L ${width - padRight} ${baseline} L ${padLeft} ${baseline} Z`,
      outLineD: '',
      outAreaD: '',
      points: [{
        x,
        y,
        val,
        inQty: (item as any).inQty || 0,
        outQty: (item as any).outQty || 0,
        label: item.name,
        color: CHART_PALETTE[0] || '#567564',
      }],
      isSingle: true,
    };
  }

  const points = data.map((item: any, i: number) => {
    const val = item.totalQty || 0;
    const x = padLeft + (i / (data.length - 1)) * chartW;
    const y = baseline - (val / max) * chartH;
    return {
      x,
      y,
      val,
      inQty: item.inQty,
      outQty: item.outQty,
      label: item.name,
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
    };
  });

  const inLineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const lastPt = points[points.length - 1]!;
  const firstPt = points[0]!;
  const inAreaD = `${inLineD} L ${lastPt.x} ${baseline} L ${firstPt.x} ${baseline} Z`;

  return { inLineD, inAreaD, points, isSingle: false };
});

// Summary stats
const summaryStats = computed(() => {
  const items = barChartItems.value;
  if (!items.length) return null;
  const total = totalAggregateQty.value;
  const avg = total / items.length;
  const sorted = [...items].sort((a, b) => b.value - a.value);
  return {
    total,
    avg,
    peak: sorted[0],
    lowest: sorted[sorted.length - 1],
  };
});

// Table columns per tab
const movesColumns: DataTableColumn[] = [
  { key: 'period', label: 'Period / Month', sortable: true },
  { key: 'inQty', label: 'Inbound Qty', width: '160px', sortable: true },
  { key: 'outQty', label: 'Outbound Qty', width: '160px', sortable: true },
  { key: 'netQty', label: 'Net Change', width: '160px', sortable: true },
  { key: 'totalQty', label: 'Total Movement Qty', width: '180px', sortable: true },
];

const categoryColumns: DataTableColumn[] = [
  { key: 'name', label: 'Category Name', sortable: true },
  { key: 'totalMovements', label: 'Movement Count', width: '160px', sortable: true },
  { key: 'inQty', label: 'Inbound Qty', width: '150px', sortable: true },
  { key: 'outQty', label: 'Outbound Qty', width: '150px', sortable: true },
  { key: 'totalQty', label: 'Total Qty', width: '160px', sortable: true },
  { key: 'percentage', label: 'Volume Share', width: '140px', sortable: true },
];

const warehouseColumns: DataTableColumn[] = [
  { key: 'name', label: 'Warehouse Name', sortable: true },
  { key: 'totalMovements', label: 'Moves Count', width: '160px', sortable: true },
  { key: 'inQty', label: 'Inbound Qty', width: '160px', sortable: true },
  { key: 'outQty', label: 'Outbound Qty', width: '160px', sortable: true },
  { key: 'totalQty', label: 'Total Throughput', width: '180px', sortable: true },
];

const productColumns: DataTableColumn[] = [
  { key: 'name', label: 'Product & SKU', sortable: true },
  { key: 'inQty', label: 'Inbound Qty', width: '160px', sortable: true },
  { key: 'outQty', label: 'Outbound Qty', width: '160px', sortable: true },
  { key: 'netQty', label: 'Net Stock Change', width: '160px', sortable: true },
  { key: 'totalQty', label: 'Total Qty Moved', width: '180px', sortable: true },
];

const activeTableColumns = computed(() => {
  switch (activeTab.value) {
    case 'moves': return movesColumns;
    case 'categories': return categoryColumns;
    case 'warehouses': return warehouseColumns;
    case 'products': return productColumns;
  }
});

function formatNumber(val: number | string | undefined | null): string {
  const num = Number(val || 0);
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(num);
}

watch(() => route.path, loadData);
onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader
      title="Stock moves analysis & reporting"
      subtitle="Multi-dimensional warehouse movement flows, category breakdowns and trajectory analytics"
    />

    <!-- Navigation Subtabs & Exact ViewSwitcher Component (Image 1 & 6 Style) -->
    <div class="d-flex align-center justify-space-between flex-wrap gap-3 mb-4 border-b pb-2">
      <v-tabs
        :model-value="activeTab"
        color="primary"
        density="compact"
        hide-slider
        class="custom-tabs"
        @update:model-value="(val) => handleTabChange(val as InventoryReportTab)"
      >
        <v-tab value="moves" prepend-icon="mdi-chart-timeline-variant">Moves analysis</v-tab>
        <v-tab value="categories" prepend-icon="mdi-shape-outline">By category</v-tab>
        <v-tab value="warehouses" prepend-icon="mdi-warehouse">By warehouse</v-tab>
        <v-tab value="products" prepend-icon="mdi-package-variant">By product</v-tab>
      </v-tabs>

      <!-- Reusable ViewSwitcher Component: 100% Identical to Image 1 & 6 -->
      <ViewSwitcher
        v-model="activeChartType"
        :available-views="['bar', 'line', 'pie', 'table']"
      />
    </div>

    <!-- Filter & Comparison Toolbar -->
    <div class="report-toolbar mb-4">
      <div class="d-flex align-center flex-wrap gap-2" style="flex: 1; max-width: 680px;">
        <span class="report-toolbar-label">
          <v-icon icon="mdi-scale-balance" size="14" /> Compare
        </span>
        <v-autocomplete
          v-model="selectedCompareIds"
          :items="comparisonOptions"
          item-title="name"
          item-value="id"
          multiple
          chips
          closable-chips
          density="compact"
          variant="outlined"
          bg-color="surface"
          hide-details
          placeholder="Compare all (default) or select specific entities…"
          class="flex-grow-1"
        >
          <template #chip="{ props, item }">
            <v-chip v-bind="props" size="x-small" color="primary">
              {{ item.title }}
            </v-chip>
          </template>
        </v-autocomplete>
      </div>

      <div class="d-flex align-center gap-2">
        <button
          v-if="selectedCompareIds.length"
          type="button"
          class="wp-btn-text"
          @click="selectedCompareIds = []"
        >
          Reset (show all)
        </button>
        <span class="wp-muted text-caption">
          {{ filteredReportData.length }} items plotted
        </span>
      </div>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
      {{ error }}
    </v-alert>

    <!-- Top KPI Cards (Stock Moves Throughput & Velocity) -->
    <section class="wp-card mb-4" aria-label="Inventory Throughput Overview">
      <dl class="wp-facts">
        <div>
          <dt>Total Stock Movements</dt>
          <dd class="wp-num wp-strong">{{ formatNumber(kpis.totalMovements) }}</dd>
          <dd class="wp-muted">Validated transfers & moves</dd>
        </div>
        <div>
          <dt>Inbound Quantity</dt>
          <dd class="wp-num">{{ formatNumber(kpis.totalInQty) }} units</dd>
          <dd class="wp-muted">Receipts & incoming stock</dd>
        </div>
        <div>
          <dt>Outbound Quantity</dt>
          <dd class="wp-num">{{ formatNumber(kpis.totalOutQty) }} units</dd>
          <dd class="wp-muted">Deliveries & customer dispatches</dd>
        </div>
        <div>
          <dt>Net Inventory Shift</dt>
          <dd class="wp-num" :class="kpis.netChangeQty >= 0 ? 'text-success' : 'text-error'">
            {{ kpis.netChangeQty >= 0 ? '+' : '' }}{{ formatNumber(kpis.netChangeQty) }} units
          </dd>
          <dd class="wp-muted">Net on-hand variation</dd>
        </div>
        <div>
          <dt>Turnover Ratio</dt>
          <dd class="wp-num">{{ kpis.turnoverRate }}%</dd>
          <dd class="wp-muted">Outbound velocity share</dd>
        </div>
      </dl>
    </section>

    <!-- Loading State -->
    <LoadingState v-if="loading" :rows="3" :columns="4" />

    <!-- Chart & Table Views -->
    <div v-else-if="filteredReportData.length > 0">

      <!-- ================= 1. BAR CHART ================= -->
      <section v-if="activeChartType === 'bar'" class="wp-card mb-4">
        <div class="chart-header">
          <h2 class="wp-section-title mb-0">Movement volume bar distribution</h2>
          <span class="wp-muted text-caption">
            Peak: <strong class="wp-num text-primary">{{ formatNumber(maxChartValue) }} units</strong>
          </span>
        </div>

        <!-- Full-Width Responsive SVG Bar Chart (420px height) -->
        <div class="chart-container py-2">
          <svg
            viewBox="0 0 1000 420"
            class="chart-svg"
          >
            <!-- Guide Lines (spanning 95 to 965 full width) -->
            <line x1="95" y1="45" x2="965" y2="45" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="49" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue) }}</text>

            <line x1="95" y1="116" x2="965" y2="116" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="120" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.75) }}</text>

            <line x1="95" y1="187" x2="965" y2="187" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="191" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.5) }}</text>

            <line x1="95" y1="258" x2="965" y2="258" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="262" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.25) }}</text>

            <line x1="95" y1="330" x2="965" y2="330" stroke="var(--erp-border)" stroke-width="1.5" />
            <text x="88" y="334" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">0</text>

            <!-- Bars -->
            <g
              v-for="(item, idx) in barChartGeometry.items"
              :key="item.id"
              class="chart-bar-group"
            >
              <!-- Bar Column with Subtle Corner Radius -->
              <rect
                :x="item.x"
                :y="item.y"
                :width="item.barW"
                :height="item.barH"
                :fill="item.color"
                rx="3"
                ry="3"
                class="chart-bar"
              >
                <title>{{ item.name }}: {{ formatNumber(item.value) }} units (In: {{ formatNumber(item.inQty) }}, Out: {{ formatNumber(item.outQty) }})</title>
              </rect>

              <!-- Value Above Bar -->
              <text
                :x="item.center"
                :y="item.y - 8"
                text-anchor="middle"
                font-size="11"
                font-weight="600"
                fill="var(--erp-text-main)"
                class="wp-num"
              >
                {{ formatNumber(item.value) }}
              </text>

              <!-- X-Axis Label -->
              <text
                :x="item.center"
                :y="352"
                text-anchor="middle"
                font-size="11"
                fill="var(--erp-text-main)"
                font-weight="500"
              >
                {{ item.name.length > 18 ? item.name.substring(0, 16) + '…' : item.name }}
              </text>

              <!-- Share % Below Label -->
              <text
                :x="item.center"
                :y="370"
                text-anchor="middle"
                font-size="10"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ item.sharePct }}%
              </text>
            </g>
          </svg>
        </div>

        <!-- Summary Fact Line Below Bar Chart -->
        <div v-if="summaryStats" class="d-flex align-center justify-space-between flex-wrap gap-4 pt-3 border-t mt-2">
          <div>
            <span class="text-caption wp-muted d-block">Total throughput plotted</span>
            <strong class="wp-num font-weight-medium">{{ formatNumber(summaryStats.total) }} units</strong>
          </div>
          <div>
            <span class="text-caption wp-muted d-block">Average per entity</span>
            <span class="wp-num">{{ formatNumber(summaryStats.avg) }} units</span>
          </div>
          <div v-if="summaryStats.peak">
            <span class="text-caption wp-muted d-block">Highest volume</span>
            <span class="font-weight-medium">{{ summaryStats.peak.name }}</span>
            <span class="wp-num text-caption wp-muted ml-2">({{ formatNumber(summaryStats.peak.value) }} units)</span>
          </div>
        </div>
      </section>

      <!-- ================= 2. LINE GRAPH ================= -->
      <section v-else-if="activeChartType === 'line'" class="wp-card mb-4">
        <div class="chart-header">
          <h2 class="wp-section-title mb-0">Movement volume trend & trajectory line graph</h2>
          <span class="wp-muted text-caption">
            {{ filteredReportData.length }} periods plotted
          </span>
        </div>

        <!-- Full-Width Responsive SVG Line Chart (420px height) -->
        <div class="chart-container py-2">
          <svg
            viewBox="0 0 1000 420"
            class="chart-svg"
          >
            <!-- Guide Lines -->
            <line x1="95" y1="45" x2="965" y2="45" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="49" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue) }}</text>

            <line x1="95" y1="116" x2="965" y2="116" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="120" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.75) }}</text>

            <line x1="95" y1="187" x2="965" y2="187" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="191" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.5) }}</text>

            <line x1="95" y1="258" x2="965" y2="258" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="88" y="262" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">{{ formatNumber(maxChartValue * 0.25) }}</text>

            <line x1="95" y1="330" x2="965" y2="330" stroke="var(--erp-border)" stroke-width="1.5" />
            <text x="88" y="334" text-anchor="end" font-size="11" fill="var(--erp-text-muted)" class="wp-num">0</text>

            <!-- Shaded Area Below Line -->
            <path
              v-if="lineChartData.inAreaD"
              :d="lineChartData.inAreaD"
              fill="rgba(86, 117, 100, 0.08)"
            />

            <!-- Line Path -->
            <path
              v-if="lineChartData.inLineD"
              :d="lineChartData.inLineD"
              fill="none"
              stroke="#567564"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />

            <!-- Data Points -->
            <g v-for="(p, i) in lineChartData.points" :key="i">
              <circle
                :cx="p.x"
                :cy="p.y"
                r="5"
                fill="var(--erp-surface)"
                stroke="#567564"
                stroke-width="2.5"
                class="chart-point"
              >
                <title>{{ p.label }}: {{ formatNumber(p.val) }} units</title>
              </circle>

              <!-- Value Above Point -->
              <text
                :x="p.x"
                :y="p.y - 12"
                text-anchor="middle"
                font-size="10"
                font-weight="600"
                fill="var(--erp-text-main)"
                class="wp-num"
              >
                {{ formatNumber(p.val) }}
              </text>

              <!-- X-Axis Label -->
              <text
                :x="p.x"
                :y="352"
                text-anchor="middle"
                font-size="11"
                fill="var(--erp-text-main)"
              >
                {{ p.label.length > 14 ? p.label.substring(0, 12) + '…' : p.label }}
              </text>
            </g>
          </svg>
        </div>

        <!-- Line Chart Fact Line -->
        <div v-if="summaryStats" class="d-flex align-center justify-space-between flex-wrap gap-4 pt-3 border-t mt-2">
          <div>
            <span class="text-caption wp-muted d-block">Total plotted</span>
            <strong class="wp-num font-weight-medium">{{ formatNumber(summaryStats.total) }} units</strong>
          </div>
          <div>
            <span class="text-caption wp-muted d-block">Average</span>
            <span class="wp-num">{{ formatNumber(summaryStats.avg) }} units</span>
          </div>
          <div v-if="summaryStats.peak">
            <span class="text-caption wp-muted d-block">Peak period</span>
            <span class="font-weight-medium">{{ summaryStats.peak.name }}</span>
            <span class="wp-num text-caption wp-muted ml-2">({{ formatNumber(summaryStats.peak.value) }} units)</span>
          </div>
        </div>
      </section>

      <!-- ================= 3. DONUT / PIE CHART ================= -->
      <section v-else-if="activeChartType === 'pie'" class="wp-card mb-4">
        <div class="chart-header">
          <h2 class="wp-section-title mb-0">Share ratio donut chart</h2>
          <span class="wp-muted text-caption">
            Total: <strong class="wp-num text-primary">{{ formatNumber(totalAggregateQty) }} units</strong>
          </span>
        </div>

        <div class="d-flex align-center justify-space-between flex-wrap gap-6 py-4">
          <!-- Donut SVG Ring (420px container height) -->
          <div class="donut-svg-wrapper flex-shrink-0">
            <svg viewBox="0 0 320 320" width="280" height="280" class="donut-svg">
              <circle
                cx="160"
                cy="160"
                r="115"
                fill="none"
                stroke="var(--erp-surface-low)"
                stroke-width="32"
              />

              <circle
                v-for="(slice, i) in donutSlices"
                :key="slice.id || i"
                cx="160"
                cy="160"
                r="115"
                fill="none"
                :stroke="slice.color"
                stroke-width="32"
                :stroke-dasharray="`${slice.dashLength} ${CIRCUMFERENCE - slice.dashLength}`"
                :stroke-dashoffset="-slice.dashOffset"
                transform="rotate(-90 160 160)"
                class="donut-segment"
              >
                <title>{{ slice.name }}: {{ formatNumber(slice.value) }} units ({{ slice.percent }}%)</title>
              </circle>

              <g class="donut-center-text">
                <text x="160" y="152" text-anchor="middle" font-size="11" fill="var(--erp-text-muted)">Total</text>
                <text x="160" y="172" text-anchor="middle" font-size="16" font-weight="700" fill="var(--erp-text-main)" class="wp-num">
                  {{ formatNumber(totalAggregateQty) }}
                </text>
                <text x="160" y="188" text-anchor="middle" font-size="10" fill="var(--erp-text-muted)">units</text>
              </g>
            </svg>
          </div>

          <!-- Structured Legend Table -->
          <div class="flex-grow-1" style="min-width: 320px;">
            <table class="donut-legend-table w-100">
              <thead>
                <tr>
                  <th class="text-left font-weight-medium text-caption wp-muted pb-2">Entity</th>
                  <th class="text-right font-weight-medium text-caption wp-muted pb-2">Share</th>
                  <th class="text-right font-weight-medium text-caption wp-muted pb-2">Quantity</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(slice, i) in donutSlices"
                  :key="slice.id || i"
                  class="border-b"
                >
                  <td class="py-2 d-flex align-center gap-2">
                    <span
                      class="legend-color-dot"
                      :style="{ backgroundColor: slice.color }"
                    />
                    <span class="font-weight-medium">{{ slice.name }}</span>
                  </td>
                  <td class="py-2 text-right">
                    <div class="d-inline-flex align-center gap-2">
                      <div class="progress-bar-track">
                        <div
                          class="progress-bar-fill"
                          :style="{ width: `${slice.percent}%`, backgroundColor: slice.color }"
                        />
                      </div>
                      <span class="wp-num text-caption wp-muted" style="min-width: 32px;">{{ slice.percent }}%</span>
                    </div>
                  </td>
                  <td class="py-2 text-right wp-num font-weight-medium">
                    {{ formatNumber(slice.value) }} units
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- ================= 4. TABLE VIEW ================= -->
      <section v-else-if="activeChartType === 'table'" class="wp-card mb-4">
        <h2 class="wp-section-title mb-3">Tabular detailed breakdown</h2>
        <DataTable
          :columns="activeTableColumns"
          :rows="filteredReportData"
          density="compact"
        >
          <template #cell-inQty="{ value }">
            <span class="wp-num text-success font-weight-medium">+{{ formatNumber(value) }}</span>
          </template>
          <template #cell-outQty="{ value }">
            <span class="wp-num text-error font-weight-medium">-{{ formatNumber(value) }}</span>
          </template>
          <template #cell-netQty="{ value }">
            <span class="wp-num font-weight-medium" :class="Number(value) >= 0 ? 'text-success' : 'text-error'">
              {{ Number(value) >= 0 ? '+' : '' }}{{ formatNumber(value) }}
            </span>
          </template>
          <template #cell-totalQty="{ value }">
            <span class="wp-num font-weight-medium">{{ formatNumber(value) }} units</span>
          </template>
          <template #cell-percentage="{ value }">
            <span class="wp-num">{{ value }}%</span>
          </template>
        </DataTable>
      </section>

      <!-- Secondary Linear Progress Breakdown for Entities (Image 7 Parity) -->
      <section v-if="activeChartType !== 'table'" class="wp-card mb-4">
        <h2 class="wp-section-title mb-3">Entity comparative throughput (Linear distribution)</h2>
        <div class="d-flex flex-column gap-3">
          <div
            v-for="(item, idx) in barChartGeometry.items"
            :key="item.id"
            class="d-flex flex-column gap-1"
          >
            <div class="d-flex justify-space-between align-center text-body-2">
              <div class="d-flex align-center gap-2">
                <span class="item-index-badge">{{ idx + 1 }}</span>
                <span class="font-weight-medium">{{ item.name }}</span>
              </div>
              <div class="d-flex align-center gap-2">
                <span class="wp-num font-weight-medium">{{ formatNumber(item.value) }} units</span>
                <span class="text-caption wp-muted wp-num">({{ item.sharePct }}% of total)</span>
              </div>
            </div>
            <v-progress-linear
              :model-value="item.relativePct"
              :color="item.color"
              height="6"
              rounded
            />
          </div>
        </div>
      </section>

    </div>

    <!-- Empty State -->
    <div v-else class="wp-card text-center py-8">
      <v-icon icon="mdi-history" size="48" color="medium-emphasis" class="mb-2" />
      <h3 class="text-h6 font-weight-medium">No stock movements found</h3>
      <p class="wp-muted text-body-2 mt-1">
        No stock operations or inventory movements have been recorded yet for the selected filters.
      </p>
    </div>
  </div>
</template>

<style scoped>
.custom-tabs {
  min-height: 36px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md, 8px);
  padding: 2px;
}

.report-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md, 8px);
  padding: 8px 12px;
}

.report-toolbar-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--erp-text-muted);
}

.chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.chart-container {
  width: 100%;
  overflow-x: auto;
}

.chart-svg {
  width: 100%;
  height: 420px;
  display: block;
}

.chart-bar {
  transition: opacity 0.2s ease, transform 0.2s ease;
  cursor: pointer;
}

.chart-bar:hover {
  opacity: 0.85;
}

.chart-point {
  cursor: pointer;
  transition: r 0.2s ease;
}

.chart-point:hover {
  r: 7;
}

.donut-svg-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
}

.donut-svg {
  max-width: 100%;
  height: auto;
}

.donut-segment {
  cursor: pointer;
  transition: stroke-width 0.2s ease;
}

.donut-segment:hover {
  stroke-width: 36;
}

.legend-color-dot {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  display: inline-block;
}

.progress-bar-track {
  width: 80px;
  height: 6px;
  background-color: var(--erp-surface-low);
  border-radius: 3px;
  overflow: hidden;
  display: inline-block;
}

.progress-bar-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.3s ease;
}

.item-index-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background-color: var(--erp-surface-low);
  font-size: 10px;
  font-weight: 600;
  color: var(--erp-text-muted);
}

button:focus-visible,
.wp-btn-text:focus-visible,
.chart-bar:focus-visible,
.donut-segment:focus-visible {
  outline: 2px solid var(--erp-primary, #567564);
  outline-offset: 2px;
}
</style>

