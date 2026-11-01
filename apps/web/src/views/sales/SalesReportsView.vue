<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import type { SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useSalesStore } from '@/stores/sales';
import { useWorkspaceStore } from '@/stores/workspace';
import { salesApiService } from '@/features/sales/api/sales.service';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';

type ReportTab = 'sales' | 'salespersons' | 'products' | 'customers';

const router = useRouter();
const route = useRoute();
const salesStore = useSalesStore();
const workspaceStore = useWorkspaceStore();

const activeTab = ref<ReportTab>('sales');
const activeChartType = ref<ViewMode>('bar');
const breakdownLoading = ref(false);
const breakdownData = ref<any[]>([]);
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

function determineActiveTab(): ReportTab {
  if (route.path.includes('salespersons')) return 'salespersons';
  if (route.path.includes('products')) return 'products';
  if (route.path.includes('customers')) return 'customers';
  return 'sales';
}

function handleTabChange(tab: ReportTab) {
  activeTab.value = tab;
  selectedCompareIds.value = [];
  router.push(`/sales/reports/${tab}`);
}

const metrics = computed(() => salesStore.dashboardMetrics);

// All items available for comparison in current tab
const comparisonOptions = computed(() => {
  if (activeTab.value === 'sales') {
    return (breakdownData.value || []).map((m: any) => ({
      id: m.month,
      name: `Month: ${m.month}`,
    }));
  }
  return (breakdownData.value || []).map((row: any) => ({
    id: row.id || row.name,
    name: row.name,
  }));
});

// Filtered report data
const filteredReportData = computed(() => {
  if (activeTab.value === 'sales') {
    if (!breakdownData.value.length) return [];
    if (!selectedCompareIds.value.length) return breakdownData.value;
    return breakdownData.value.filter((m: any) => selectedCompareIds.value.includes(m.month));
  }
  if (!selectedCompareIds.value.length) return breakdownData.value;
  return breakdownData.value.filter((row: any) => selectedCompareIds.value.includes(row.id || row.name));
});

// Maximum value for scaling
const maxChartValue = computed(() => {
  const data = filteredReportData.value;
  if (!data.length) return 100;
  if (activeTab.value === 'sales') {
    return Math.max(...data.map((d: any) => d.revenue || 0), 100);
  }
  return Math.max(...data.map((d: any) => d.totalRevenue || 0), 100);
});

// Total aggregate revenue
const totalAggregateRevenue = computed(() => {
  const data = filteredReportData.value;
  if (activeTab.value === 'sales') {
    return data.reduce((sum: number, d: any) => sum + (d.revenue || 0), 0);
  }
  return data.reduce((sum: number, d: any) => sum + (d.totalRevenue || 0), 0);
});

// Processed bar chart items
const barChartItems = computed(() => {
  const data = filteredReportData.value;
  const max = maxChartValue.value || 1;
  const total = totalAggregateRevenue.value || 1;

  return data.map((item: any, i: number) => {
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const relativePct = Math.min(100, Math.max(6, Math.round((val / max) * 100)));
    const sharePct = Math.round((val / total) * 100);
    return {
      id: item.id || item.month || i,
      name: item.name || item.month,
      value: val,
      relativePct,
      sharePct,
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
    };
  });
});

// Donut slices computation (Circumference = 2 * PI * 70 = 439.823)
interface DonutSlice {
  name: string;
  value: number;
  percent: number;
  color: string;
  dashLength: number;
  dashOffset: number;
}

const CIRCUMFERENCE = 439.823;

const donutSlices = computed<DonutSlice[]>(() => {
  const data = filteredReportData.value;
  const total = totalAggregateRevenue.value;
  if (!data.length || total === 0) return [];

  let accumulatedFraction = 0;

  return data.map((item: any, i: number) => {
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const fraction = total > 0 ? Math.max(0, val / total) : 0;
    const dashLength = fraction * CIRCUMFERENCE;
    const dashOffset = accumulatedFraction * CIRCUMFERENCE;
    accumulatedFraction += fraction;

    return {
      name: item.name || item.month,
      value: val,
      percent: Math.round(fraction * 100),
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
      dashLength,
      dashOffset,
    };
  });
});

// Line graph coordinates computation
const lineChartData = computed(() => {
  const data = filteredReportData.value;
  if (!data.length) return { lineD: '', areaD: '', points: [], isSingle: false };

  const width = 800;
  const height = 240;
  const padLeft = 85;
  const padRight = 40;
  const padTop = 30;
  const padBottom = 40;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const max = maxChartValue.value || 1;

  if (data.length === 1) {
    const item = data[0];
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const x = width / 2;
    const y = padTop + chartH - (val / max) * chartH;
    return {
      lineD: `M ${padLeft} ${y} L ${width - padRight} ${y}`,
      areaD: `M ${padLeft} ${y} L ${width - padRight} ${y} L ${width - padRight} ${padTop + chartH} L ${padLeft} ${padTop + chartH} Z`,
      points: [{
        x,
        y,
        val,
        label: item.name || item.month,
        color: CHART_PALETTE[0] || '#567564',
      }],
      isSingle: true,
    };
  }

  const points = data.map((item: any, i: number) => {
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const x = padLeft + (i / (data.length - 1)) * chartW;
    const y = padTop + chartH - (val / max) * chartH;
    return {
      x,
      y,
      val,
      label: item.name || item.month,
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
    };
  });

  const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const lastPt = points[points.length - 1]!;
  const firstPt = points[0]!;
  const areaD = `${lineD} L ${lastPt.x} ${padTop + chartH} L ${firstPt.x} ${padTop + chartH} Z`;

  return { lineD, areaD, points, isSingle: false };
});

// Summary stats
const summaryStats = computed(() => {
  const items = barChartItems.value;
  if (!items.length) return null;
  const total = totalAggregateRevenue.value;
  const avg = total / items.length;
  const sorted = [...items].sort((a, b) => b.value - a.value);
  return {
    total,
    avg,
    peak: sorted[0],
    lowest: sorted[sorted.length - 1],
  };
});

// Left-aligned column definitions strictly following Design System rules
const overviewColumns: DataTableColumn[] = [
  { key: 'documentNumber', label: 'Number', width: '160px' },
  { key: 'customerName', label: 'Customer' },
  { key: 'status', label: 'Status', width: '130px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
];

const salespersonColumns: DataTableColumn[] = [
  { key: 'name', label: 'Salesperson', sortable: true },
  { key: 'email', label: 'Email' },
  { key: 'orderCount', label: 'Confirmed orders', width: '150px', sortable: true },
  { key: 'totalRevenue', label: 'Total revenue', width: '180px', sortable: true },
  { key: 'avgDealSize', label: 'Avg deal size', width: '180px', sortable: true },
];

const productColumns: DataTableColumn[] = [
  { key: 'name', label: 'Product name', sortable: true },
  { key: 'sku', label: 'SKU', width: '140px' },
  { key: 'unitsSold', label: 'Units sold', width: '140px', sortable: true },
  { key: 'ordersCount', label: 'Orders count', width: '140px', sortable: true },
  { key: 'totalRevenue', label: 'Total sales', width: '180px', sortable: true },
];

const customerColumns: DataTableColumn[] = [
  { key: 'name', label: 'Customer name', sortable: true },
  { key: 'contact', label: 'Contact' },
  { key: 'quotationCount', label: 'Quotations', width: '130px', sortable: true },
  { key: 'orderCount', label: 'Confirmed orders', width: '150px', sortable: true },
  { key: 'totalRevenue', label: 'Total spent', width: '180px', sortable: true },
  { key: 'lastOrderDate', label: 'Last order', width: '140px' },
];

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
}

const conversionRate = computed(() => {
  if (!metrics.value) return 0;
  const totalQuotations = metrics.value.totalDraftQuotations + metrics.value.totalSentQuotations;
  const total = totalQuotations + metrics.value.totalConfirmedOrders;
  if (total === 0) return 0;
  return Math.round((metrics.value.totalConfirmedOrders / total) * 100);
});

const cancellationRate = computed(() => {
  if (!metrics.value) return 0;
  const total =
    metrics.value.totalDraftQuotations +
    metrics.value.totalSentQuotations +
    metrics.value.totalConfirmedOrders +
    metrics.value.totalCancelledOrders;
  if (total === 0) return 0;
  return Math.round((metrics.value.totalCancelledOrders / total) * 100);
});

async function loadTabData() {
  activeTab.value = determineActiveTab();
  breakdownLoading.value = true;
  try {
    if (activeTab.value === 'sales') {
      await salesStore.fetchDashboardMetrics();
      const res = await salesApiService.getReportingBreakdown({ groupBy: 'sales' });
      breakdownData.value = res.rows || [];
    } else {
      const groupBy =
        activeTab.value === 'salespersons'
          ? 'salesperson'
          : activeTab.value === 'products'
            ? 'product'
            : 'customer';
      const res = await salesApiService.getReportingBreakdown({ groupBy });
      breakdownData.value = res.rows || [];
    }
  } catch (err) {
    console.error('Failed to load report data:', err);
  } finally {
    breakdownLoading.value = false;
  }
}

function openOrderDetail(order: SalesOrderListItemDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: order.id,
    title: order.documentNumber,
    icon: 'mdi-file-document-outline',
    path: `/sales/orders/${order.id}`,
    closable: true,
  });
  router.push(`/sales/orders/${order.id}`);
}

watch(() => route.path, loadTabData);
onMounted(loadTabData);
</script>

<template>
  <div class="wp-page">
    <PageHeader
      title="Sales reporting & analytics"
      subtitle="Performance breakdown by period, salesperson, product and customer"
    />

    <!-- Navigation Subtabs & Exact ViewSwitcher Component (Image 1 Style) -->
    <div class="d-flex align-center justify-space-between flex-wrap gap-3 mb-4 border-b pb-2">
      <v-tabs
        :model-value="activeTab"
        color="primary"
        density="compact"
        hide-slider
        class="custom-tabs"
        @update:model-value="(val) => handleTabChange(val as ReportTab)"
      >
        <v-tab value="sales" prepend-icon="mdi-chart-line">Sales analysis</v-tab>
        <v-tab value="salespersons" prepend-icon="mdi-account-tie">Salespersons</v-tab>
        <v-tab value="products" prepend-icon="mdi-package-variant">Products</v-tab>
        <v-tab value="customers" prepend-icon="mdi-account-group">Customers</v-tab>
      </v-tabs>

      <!-- Reusable ViewSwitcher Component: 100% Identical to Image 1 -->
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

    <v-alert v-if="salesStore.error" type="error" variant="tonal" density="compact" class="mb-4">
      {{ salesStore.error }}
    </v-alert>

    <!-- Top KPI Cards (Sales Overview) -->
    <section v-if="activeTab === 'sales' && metrics" class="wp-card mb-4" aria-label="Overview">
      <dl class="wp-facts">
        <div>
          <dt>Confirmed order revenue</dt>
          <dd class="wp-num wp-strong">{{ formatIdr(metrics.totalConfirmedAmount) }}</dd>
          <dd class="wp-muted">{{ metrics.totalConfirmedOrders }} orders</dd>
        </div>
        <div>
          <dt>Sent quotation value</dt>
          <dd class="wp-num">{{ formatIdr(metrics.totalSentQuotationsAmount) }}</dd>
          <dd class="wp-muted">{{ metrics.totalSentQuotations }} awaiting confirmation</dd>
        </div>
        <div>
          <dt>Conversion rate</dt>
          <dd class="wp-num">{{ conversionRate }}%</dd>
          <dd class="wp-muted">Quotations converted to confirmed orders</dd>
        </div>
        <div>
          <dt>Cancellation rate</dt>
          <dd class="wp-num">{{ cancellationRate }}%</dd>
          <dd class="wp-muted">{{ metrics.totalCancelledOrders }} cancelled documents</dd>
        </div>
      </dl>
    </section>

    <!-- Loading State -->
    <LoadingState v-if="breakdownLoading" :rows="3" :columns="4" />

    <!-- Chart & Table Views -->
    <div v-else-if="filteredReportData.length > 0">

      <!-- ================= 1. BAR CHART ================= -->
      <section v-if="activeChartType === 'bar'" class="wp-card mb-4">
        <div class="chart-header">
          <h2 class="wp-section-title mb-0">Distribution bar chart</h2>
          <span class="wp-muted text-caption">
            Peak: <strong class="wp-num text-primary">{{ formatIdr(maxChartValue) }}</strong>
          </span>
        </div>

        <!-- Clean SVG Bar Chart with Guide Lines -->
        <div class="chart-scroll-box py-2">
          <svg
            :viewBox="`0 0 ${Math.max(650, barChartItems.length * 90 + 100)} 240`"
            class="chart-svg"
            :style="{ minWidth: `${Math.max(650, barChartItems.length * 90 + 100)}px`, height: '240px' }"
          >
            <!-- Guide Lines -->
            <line x1="75" y1="20" :x2="Math.max(650, barChartItems.length * 90 + 100) - 20" y2="20" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="70" y="24" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">{{ formatIdr(maxChartValue) }}</text>

            <line x1="75" y1="105" :x2="Math.max(650, barChartItems.length * 90 + 100) - 20" y2="105" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="70" y="109" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">{{ formatIdr(maxChartValue / 2) }}</text>

            <line x1="75" y1="190" :x2="Math.max(650, barChartItems.length * 90 + 100) - 20" y2="190" stroke="var(--erp-border)" stroke-width="1.5" />
            <text x="70" y="194" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">Rp 0</text>

            <!-- Bars -->
            <g
              v-for="(item, idx) in barChartItems"
              :key="item.id || idx"
              class="bar-group"
            >
              <!-- Bar Column (proportional height, capped max height 160) -->
              <rect
                :x="100 + idx * Math.max(90, (Math.max(650, barChartItems.length * 90 + 100) - 140) / Math.max(1, barChartItems.length))"
                :y="190 - Math.max(8, (item.relativePct / 100) * 160)"
                :width="barChartItems.length === 1 ? 56 : Math.min(48, Math.max(28, 500 / barChartItems.length))"
                :height="Math.max(8, (item.relativePct / 100) * 160)"
                :fill="item.color"
                rx="4"
                class="bar-rect"
              >
                <title>{{ item.name }}: {{ formatIdr(item.value) }} ({{ item.sharePct }}%)</title>
              </rect>

              <!-- Value Above Bar -->
              <text
                :x="100 + idx * Math.max(90, (Math.max(650, barChartItems.length * 90 + 100) - 140) / Math.max(1, barChartItems.length)) + (barChartItems.length === 1 ? 28 : Math.min(48, Math.max(28, 500 / barChartItems.length)) / 2)"
                :y="190 - Math.max(8, (item.relativePct / 100) * 160) - 8"
                text-anchor="middle"
                font-size="10"
                font-weight="600"
                fill="var(--erp-text-primary)"
                class="wp-num"
              >
                {{ formatIdr(item.value) }}
              </text>

              <!-- Label Below Baseline -->
              <text
                :x="100 + idx * Math.max(90, (Math.max(650, barChartItems.length * 90 + 100) - 140) / Math.max(1, barChartItems.length)) + (barChartItems.length === 1 ? 28 : Math.min(48, Math.max(28, 500 / barChartItems.length)) / 2)"
                y="210"
                text-anchor="middle"
                font-size="11"
                font-weight="500"
                fill="var(--erp-text-secondary)"
              >
                {{ item.name.length > 14 ? item.name.slice(0, 12) + '…' : item.name }}
              </text>

              <!-- Percentage Share -->
              <text
                :x="100 + idx * Math.max(90, (Math.max(650, barChartItems.length * 90 + 100) - 140) / Math.max(1, barChartItems.length)) + (barChartItems.length === 1 ? 28 : Math.min(48, Math.max(28, 500 / barChartItems.length)) / 2)"
                y="226"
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

        <!-- Facts Summary Bar -->
        <dl v-if="summaryStats" class="wp-facts mt-4 pt-3 border-t">
          <div>
            <dt>Total plotted</dt>
            <dd class="wp-num wp-strong">{{ formatIdr(summaryStats.total) }}</dd>
          </div>
          <div>
            <dt>Average per entity</dt>
            <dd class="wp-num">{{ formatIdr(summaryStats.avg) }}</dd>
          </div>
          <div>
            <dt>Highest contribution</dt>
            <dd class="wp-num text-primary">{{ formatIdr(summaryStats.peak?.value) }}</dd>
            <dd class="wp-muted">{{ summaryStats.peak?.name }}</dd>
          </div>
        </dl>
      </section>

      <!-- ================= 2. LINE GRAPH ================= -->
      <section v-else-if="activeChartType === 'line'" class="wp-card mb-4">
        <div class="chart-header">
          <h2 class="wp-section-title mb-0">Trend & trajectory line graph</h2>
          <span class="wp-muted text-caption">
            {{ lineChartData.points.length }} period(s) plotted
          </span>
        </div>

        <div class="chart-scroll-box py-2">
          <svg viewBox="0 0 800 240" class="chart-svg w-100" style="min-width: 600px; height: 240px;">
            <!-- Guide Lines -->
            <line x1="85" y1="30" x2="760" y2="30" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="80" y="34" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">{{ formatIdr(maxChartValue) }}</text>

            <line x1="85" y1="110" x2="760" y2="110" stroke="var(--erp-divider)" stroke-dasharray="3" />
            <text x="80" y="114" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">{{ formatIdr(maxChartValue / 2) }}</text>

            <line x1="85" y1="190" x2="760" y2="190" stroke="var(--erp-border)" stroke-width="1.5" />
            <text x="80" y="194" text-anchor="end" font-size="10" fill="var(--erp-text-muted)" class="wp-num">Rp 0</text>

            <!-- Subtle Gradient Area Fill -->
            <path :d="lineChartData.areaD" fill="rgba(86, 117, 100, 0.08)" />

            <!-- Main Curve Stroke -->
            <path
              :d="lineChartData.lineD"
              fill="none"
              stroke="#567564"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />

            <!-- Points & Tooltip Callouts -->
            <g v-for="(p, idx) in lineChartData.points" :key="idx">
              <!-- Pulse circle for single point -->
              <circle
                v-if="lineChartData.isSingle"
                :cx="p.x"
                :cy="p.y"
                r="12"
                fill="rgba(86, 117, 100, 0.15)"
              />
              <circle
                :cx="p.x"
                :cy="p.y"
                r="5"
                fill="#FFFFFF"
                stroke="#567564"
                stroke-width="2.5"
              />
              <!-- Value badge above -->
              <rect
                :x="p.x - 42"
                :y="p.y - 26"
                width="84"
                height="18"
                rx="3"
                fill="var(--erp-surface)"
                stroke="var(--erp-border)"
              />
              <text
                :x="p.x"
                :y="p.y - 13"
                text-anchor="middle"
                font-size="10"
                font-weight="600"
                fill="var(--erp-text-primary)"
                class="wp-num"
              >
                {{ formatIdr(p.val) }}
              </text>
              <!-- Label below -->
              <text :x="p.x" y="210" text-anchor="middle" font-size="11" font-weight="500" fill="var(--erp-text-secondary)">
                {{ p.label }}
              </text>
            </g>
          </svg>
        </div>

        <dl v-if="summaryStats" class="wp-facts mt-4 pt-3 border-t">
          <div>
            <dt>Total plotted</dt>
            <dd class="wp-num wp-strong">{{ formatIdr(summaryStats.total) }}</dd>
          </div>
          <div>
            <dt>Average</dt>
            <dd class="wp-num">{{ formatIdr(summaryStats.avg) }}</dd>
          </div>
          <div>
            <dt>Peak period</dt>
            <dd class="wp-num text-primary">{{ formatIdr(summaryStats.peak?.value) }}</dd>
            <dd class="wp-muted">{{ summaryStats.peak?.name }}</dd>
          </div>
        </dl>
      </section>

      <!-- ================= 3. DONUT / PIE CHART ================= -->
      <section v-else-if="activeChartType === 'pie'" class="wp-card mb-4">
        <div class="chart-header mb-3">
          <h2 class="wp-section-title mb-0">Share ratio donut chart</h2>
          <span class="wp-muted text-caption">
            Total: <strong class="wp-num text-primary">{{ formatIdr(totalAggregateRevenue) }}</strong>
          </span>
        </div>

        <div class="donut-layout">
          <!-- Left: SVG Donut Ring (Circumference calculation prevents single-slice collapse) -->
          <div class="donut-canvas-container">
            <svg viewBox="0 0 180 180" class="donut-svg">
              <!-- Background Ring Track -->
              <circle
                cx="90"
                cy="90"
                r="70"
                fill="transparent"
                stroke="var(--erp-primary-soft)"
                stroke-width="22"
              />
              <!-- Colored Proportional Arc Slices -->
              <circle
                v-for="(slice, sIdx) in donutSlices"
                :key="sIdx"
                cx="90"
                cy="90"
                r="70"
                fill="transparent"
                :stroke="slice.color"
                stroke-width="22"
                :stroke-dasharray="`${Math.max(1, slice.dashLength)} ${CIRCUMFERENCE}`"
                :stroke-dashoffset="`${-slice.dashOffset}`"
                stroke-linecap="butt"
                class="donut-segment"
              >
                <title>{{ slice.name }}: {{ formatIdr(slice.value) }} ({{ slice.percent }}%)</title>
              </circle>
            </svg>
            <!-- Center Total Metric -->
            <div class="donut-center-metric">
              <span class="text-caption text-muted">Total</span>
              <span class="wp-num font-weight-bold" style="font-size: 13px;">{{ formatIdr(totalAggregateRevenue) }}</span>
              <span class="text-caption text-muted">{{ donutSlices.length }} item(s)</span>
            </div>
          </div>

          <!-- Right: Clean Proportion Breakdown Table -->
          <div class="donut-breakdown-table">
            <table class="wp-table">
              <thead>
                <tr>
                  <th style="width: 32px;"></th>
                  <th>Entity</th>
                  <th style="width: 120px;">Share</th>
                  <th style="width: 160px;">Total (IDR)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="slice in donutSlices" :key="slice.name">
                  <td>
                    <span class="color-badge" :style="{ backgroundColor: slice.color }" />
                  </td>
                  <td>
                    <span class="wp-strong">{{ slice.name }}</span>
                  </td>
                  <td>
                    <div class="d-flex align-center gap-2">
                      <div class="mini-progress-track">
                        <div class="mini-progress-fill" :style="{ width: `${slice.percent}%`, backgroundColor: slice.color }" />
                      </div>
                      <span class="wp-num text-caption">{{ slice.percent }}%</span>
                    </div>
                  </td>
                  <td>
                    <span class="wp-num wp-strong">{{ formatIdr(slice.value) }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- ================= 4. DETAILED DATA TABLE ================= -->
      <!-- Appears either when Table mode is selected or as the data companion below charts -->
      <section class="wp-card">
        <div class="d-flex align-center justify-space-between mb-3">
          <h2 class="wp-section-title mb-0">Detailed data breakdown</h2>
          <span class="wp-muted text-caption">
            {{ filteredReportData.length }} records
          </span>
        </div>

        <!-- Sales Tab Table -->
        <DataTable
          v-if="activeTab === 'sales' && metrics"
          :columns="overviewColumns"
          :rows="metrics.recentOrders"
          hide-pagination
          empty-icon="mdi-cart-outline"
          empty-title="No sales orders"
          empty-description="Confirmed sales orders will appear here."
          @row-click="openOrderDetail"
        >
          <template #cell:documentNumber="{ value }"><span class="wp-code">{{ value }}</span></template>
          <template #cell:status="{ value }"><ErpStatusChip :status="value" /></template>
          <template #cell:totalAmount="{ value }"><span class="wp-num wp-strong">{{ formatIdr(value) }}</span></template>
        </DataTable>

        <!-- Salespersons Tab Table -->
        <DataTable
          v-else-if="activeTab === 'salespersons'"
          :columns="salespersonColumns"
          :rows="filteredReportData"
          hide-pagination
          empty-icon="mdi-account-tie-outline"
          empty-title="No salesperson data"
          empty-description="Confirmed sales orders with assigned salespersons will appear here."
        >
          <template #cell:name="{ item }">
            <span class="wp-strong">{{ item.name }}</span>
          </template>
          <template #cell:orderCount="{ item }">
            <span class="wp-num">{{ item.orderCount }}</span>
          </template>
          <template #cell:totalRevenue="{ item }">
            <span class="wp-num wp-strong">{{ formatIdr(item.totalRevenue) }}</span>
          </template>
          <template #cell:avgDealSize="{ item }">
            <span class="wp-num">{{ formatIdr(item.avgDealSize) }}</span>
          </template>
        </DataTable>

        <!-- Products Tab Table -->
        <DataTable
          v-else-if="activeTab === 'products'"
          :columns="productColumns"
          :rows="filteredReportData"
          hide-pagination
          empty-icon="mdi-package-variant-closed"
          empty-title="No product sales data"
          empty-description="Products from confirmed sales orders will appear here."
        >
          <template #cell:name="{ item }">
            <span class="wp-strong">{{ item.name }}</span>
          </template>
          <template #cell:sku="{ item }">
            <span class="wp-code">{{ item.sku }}</span>
          </template>
          <template #cell:unitsSold="{ item }">
            <span class="wp-num">{{ item.unitsSold }} {{ item.uom }}</span>
          </template>
          <template #cell:ordersCount="{ item }">
            <span class="wp-num">{{ item.ordersCount }}</span>
          </template>
          <template #cell:totalRevenue="{ item }">
            <span class="wp-num wp-strong">{{ formatIdr(item.totalRevenue) }}</span>
          </template>
        </DataTable>

        <!-- Customers Tab Table -->
        <DataTable
          v-else-if="activeTab === 'customers'"
          :columns="customerColumns"
          :rows="filteredReportData"
          hide-pagination
          empty-icon="mdi-account-group-outline"
          empty-title="No customer sales data"
          empty-description="Customers with quotation and sales order activity will appear here."
        >
          <template #cell:name="{ item }">
            <span class="wp-strong">{{ item.name }}</span>
          </template>
          <template #cell:contact="{ item }">
            <span class="text-caption">
              <span v-if="item.email">{{ item.email }}</span>
              <span v-if="item.phone" class="wp-muted ml-1">({{ item.phone }})</span>
              <span v-if="!item.email && !item.phone" class="wp-muted">—</span>
            </span>
          </template>
          <template #cell:quotationCount="{ item }">
            <span class="wp-num">{{ item.quotationCount }}</span>
          </template>
          <template #cell:orderCount="{ item }">
            <span class="wp-num">{{ item.orderCount }}</span>
          </template>
          <template #cell:totalRevenue="{ item }">
            <span class="wp-num wp-strong">{{ formatIdr(item.totalRevenue) }}</span>
          </template>
          <template #cell:lastOrderDate="{ item }">
            <span>{{ formatDate(item.lastOrderDate) }}</span>
          </template>
        </DataTable>
      </section>
    </div>

    <!-- Empty State -->
    <div v-else class="wp-card text-center py-12">
      <v-icon icon="mdi-chart-line-variant" size="48" color="grey" class="mb-2" />
      <div class="text-subtitle-1 font-weight-bold">No report data available</div>
      <div class="text-caption wp-muted">No sales records match the selected comparison criteria.</div>
    </div>
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px var(--erp-page-pad, 20px);
  width: 100%;
}
.gap-1 {
  gap: 4px;
}
.gap-2 {
  gap: 8px;
}
.gap-3 {
  gap: 12px;
}
.report-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 14px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md, 8px);
}
.report-toolbar-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.wp-btn-text {
  background: transparent;
  border: none;
  font-size: 12px;
  font-weight: 500;
  color: var(--erp-link, #567564);
  cursor: pointer;
  padding: 4px 8px;
}
.wp-btn-text:hover {
  text-decoration: underline;
}
.wp-btn-text:focus-visible {
  outline: 2px solid var(--erp-focus-ring, #5E7F6D);
  outline-offset: 2px;
}
.chart-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.chart-scroll-box {
  overflow-x: auto;
  width: 100%;
}
.chart-svg {
  display: block;
}
.bar-rect {
  transition: opacity 0.2s ease;
  cursor: pointer;
}
.bar-rect:hover {
  opacity: 0.85;
}
.donut-layout {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 24px;
  padding: 8px 0;
}
.donut-canvas-container {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 180px;
  height: 180px;
  flex-shrink: 0;
}
.donut-svg {
  width: 180px;
  height: 180px;
  transform: rotate(-90deg);
}
.donut-segment {
  transition: stroke-dasharray 0.3s ease, stroke-dashoffset 0.3s ease;
  cursor: pointer;
}
.donut-segment:hover {
  filter: brightness(1.1);
}
.donut-center-metric {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  text-align: center;
}
.donut-breakdown-table {
  flex: 1 1 360px;
  min-width: 0;
}
.color-badge {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.mini-progress-track {
  width: 64px;
  height: 6px;
  background-color: var(--erp-primary-soft, #EFF4F1);
  border-radius: 3px;
  overflow: hidden;
}
.mini-progress-fill {
  height: 100%;
  border-radius: 3px;
}
</style>
