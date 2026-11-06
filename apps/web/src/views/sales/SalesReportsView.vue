<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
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
const hoveredIdx = ref<number | null>(null);

// Responsive dynamic container tracking for 100% full-width and full-height charts
const chartWrapperRef = ref<HTMLElement | null>(null);
const containerWidth = ref(
  typeof window !== 'undefined' && window.innerWidth > 0 ? Math.max(800, window.innerWidth - 80) : 1200,
);
const CHART_HEIGHT = 580; // Expanded, prominent vertical dimension (hero visualization)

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

// Dynamic Container-Aware Bar Chart Geometry (100% full width and 580px full height)
const barChartGeometry = computed(() => {
  const data = filteredReportData.value;
  const width = Math.max(720, containerWidth.value);
  const height = CHART_HEIGHT;
  const padLeft = 130;
  const padRight = 40;
  const padTop = 50;
  const padBottom = 80;
  const baselineY = height - padBottom; // 500
  const maxBarH = baselineY - padTop; // 450px vertical amplitude!

  if (!data.length) {
    return {
      items: [],
      maxChartValue: 100,
      width,
      height,
      padLeft,
      padRight,
      padTop,
      baselineY,
      maxBarH,
    };
  }

  const max = maxChartValue.value || 1;
  const total = totalAggregateRevenue.value || 1;
  const count = data.length;
  const availableW = width - padLeft - padRight;
  const slotW = availableW / count;

  // Adaptive substantive bar widths across full width: Never look thin or empty
  let barW: number;
  if (count === 1) {
    barW = Math.min(280, slotW * 0.45);
  } else if (count === 2) {
    barW = Math.min(240, slotW * 0.5);
  } else if (count <= 4) {
    barW = Math.min(200, Math.max(100, slotW * 0.58));
  } else if (count <= 8) {
    barW = Math.min(160, Math.max(80, slotW * 0.65));
  } else if (count <= 12) {
    barW = Math.min(120, Math.max(50, slotW * 0.72));
  } else {
    barW = Math.max(28, slotW * 0.82);
  }

  const items = data.map((item: any, i: number) => {
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const relativePct = Math.min(100, Math.max(4, Math.round((val / max) * 100)));
    const sharePct = Math.round((val / total) * 100);
    const center = padLeft + (i + 0.5) * slotW;
    const x = center - barW / 2;
    const barH = Math.max(12, (val / max) * maxBarH);
    const y = baselineY - barH;

    return {
      id: item.id || item.month || i,
      name: item.name || item.month,
      value: val,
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

  return { items, maxChartValue: max, width, height, padLeft, padRight, padTop, baselineY, maxBarH };
});

const barChartItems = computed(() => barChartGeometry.value.items);

// Donut slices computation (Circumference = 2 * PI * 180 = 1130.97)
interface DonutSlice {
  name: string;
  value: number;
  percent: number;
  color: string;
  dashLength: number;
  dashOffset: number;
}

const CIRCUMFERENCE = 1130.97;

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

// Dynamic Container-Aware Line graph coordinates (100% full width and 580px full height)
const lineChartData = computed(() => {
  const data = filteredReportData.value;
  const width = Math.max(720, containerWidth.value);
  const height = CHART_HEIGHT;
  const padLeft = 130;
  const padRight = 40;
  const padTop = 50;
  const padBottom = 80;
  const baseline = height - padBottom; // 500
  const chartW = width - padLeft - padRight;
  const chartH = baseline - padTop; // 450
  const max = maxChartValue.value || 1;

  if (!data.length) {
    return { lineD: '', areaD: '', points: [], isSingle: false, width, height, padLeft, padRight, padTop, baseline, chartH };
  }

  if (data.length === 1) {
    const item = data[0];
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const x = padLeft + chartW / 2;
    const y = baseline - (val / max) * chartH;
    return {
      lineD: `M ${padLeft} ${y} L ${width - padRight} ${y}`,
      areaD: `M ${padLeft} ${y} L ${width - padRight} ${y} L ${width - padRight} ${baseline} L ${padLeft} ${baseline} Z`,
      points: [{
        x,
        y,
        val,
        label: item.name || item.month,
        color: CHART_PALETTE[0] || '#567564',
      }],
      isSingle: true,
      width,
      height,
      padLeft,
      padRight,
      padTop,
      baseline,
      chartH,
    };
  }

  const points = data.map((item: any, i: number) => {
    const val = activeTab.value === 'sales' ? (item.revenue || 0) : (item.totalRevenue || 0);
    const x = padLeft + (i / (data.length - 1)) * chartW;
    const y = baseline - (val / max) * chartH;
    return {
      x,
      y,
      val,
      label: item.name || item.month,
      color: CHART_PALETTE[i % CHART_PALETTE.length] || '#567564',
    };
  });

  const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const lastPt = points[points.length - 1]!;
  const firstPt = points[0]!;
  const areaD = `${lineD} L ${lastPt.x.toFixed(1)} ${baseline} L ${firstPt.x.toFixed(1)} ${baseline} Z`;

  return { lineD, areaD, points, isSingle: false, width, height, padLeft, padRight, padTop, baseline, chartH };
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

function measureContainerWidth() {
  if (chartWrapperRef.value) {
    const w = chartWrapperRef.value.clientWidth || chartWrapperRef.value.getBoundingClientRect().width;
    if (w > 0) {
      containerWidth.value = Math.round(w);
    }
  }
}

let resizeObserver: ResizeObserver | null = null;

function setupObserver(el: HTMLElement | null) {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (!el) return;

  const updateWidth = () => {
    if (el) {
      const w = el.clientWidth || el.getBoundingClientRect().width;
      if (w > 0) {
        containerWidth.value = Math.round(w);
      }
    }
  };

  updateWidth();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) {
          containerWidth.value = Math.round(w);
        }
      }
    });
    resizeObserver.observe(el);
  }
}

watch(chartWrapperRef, (newEl) => {
  if (newEl) {
    nextTick(() => setupObserver(newEl));
  }
});

onMounted(() => {
  loadTabData();
  nextTick(() => {
    measureContainerWidth();
    if (chartWrapperRef.value) {
      setupObserver(chartWrapperRef.value);
    }
  });
  window.addEventListener('resize', measureContainerWidth);
});

onUnmounted(() => {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  window.removeEventListener('resize', measureContainerWidth);
});

watch(activeChartType, () => {
  nextTick(measureContainerWidth);
});

watch(activeTab, () => {
  nextTick(measureContainerWidth);
});

watch(() => route.path, loadTabData);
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
      <div ref="chartWrapperRef" class="chart-wrapper">

        <!-- ================= 1. BAR CHART ================= -->
        <section v-if="activeChartType === 'bar'" class="wp-card mb-4">
          <div class="chart-header">
            <h2 class="wp-section-title mb-0">Distribution bar chart</h2>
            <span class="wp-muted text-caption">
              Peak: <strong class="wp-num text-primary">{{ formatIdr(maxChartValue) }}</strong>
            </span>
          </div>

          <!-- Full-Width Responsive SVG Bar Chart -->
          <div class="chart-container py-2">
            <svg
              :viewBox="`0 0 ${barChartGeometry.width} ${barChartGeometry.height}`"
              class="chart-svg"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient
                  v-for="(item, idx) in barChartGeometry.items"
                  :id="`barGrad-${idx}`"
                  :key="`grad-${idx}`"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" :stop-color="item.color" stop-opacity="1" />
                  <stop offset="100%" :stop-color="item.color" stop-opacity="0.88" />
                </linearGradient>
              </defs>

              <!-- Guide Lines spanning padLeft to width - padRight -->
              <line
                :x1="barChartGeometry.padLeft"
                :y1="barChartGeometry.padTop"
                :x2="barChartGeometry.width - barChartGeometry.padRight"
                :y2="barChartGeometry.padTop"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="barChartGeometry.padLeft - 14"
                :y="barChartGeometry.padTop + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue) }}
              </text>

              <!-- 75% level -->
              <line
                :x1="barChartGeometry.padLeft"
                :y1="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.25"
                :x2="barChartGeometry.width - barChartGeometry.padRight"
                :y2="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.25"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="barChartGeometry.padLeft - 14"
                :y="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.25 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.75) }}
              </text>

              <!-- 50% level -->
              <line
                :x1="barChartGeometry.padLeft"
                :y1="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.5"
                :x2="barChartGeometry.width - barChartGeometry.padRight"
                :y2="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.5"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="barChartGeometry.padLeft - 14"
                :y="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.5 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.5) }}
              </text>

              <!-- 25% level -->
              <line
                :x1="barChartGeometry.padLeft"
                :y1="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.75"
                :x2="barChartGeometry.width - barChartGeometry.padRight"
                :y2="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.75"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="barChartGeometry.padLeft - 14"
                :y="barChartGeometry.padTop + barChartGeometry.maxBarH * 0.75 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.25) }}
              </text>

              <!-- Baseline 0% -->
              <line
                :x1="barChartGeometry.padLeft"
                :y1="barChartGeometry.baselineY"
                :x2="barChartGeometry.width - barChartGeometry.padRight"
                :y2="barChartGeometry.baselineY"
                stroke="var(--erp-border)"
                stroke-width="1.5"
              />
              <text
                :x="barChartGeometry.padLeft - 14"
                :y="barChartGeometry.baselineY + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                Rp 0
              </text>

              <!-- Bars -->
              <g
                v-for="(item, idx) in barChartGeometry.items"
                :key="item.id || idx"
                class="bar-group"
                @mouseenter="hoveredIdx = idx"
                @mouseleave="hoveredIdx = null"
              >
                <!-- Subtle column hover guide -->
                <rect
                  v-if="hoveredIdx === idx"
                  :x="item.center - item.barW / 2 - 8"
                  :y="barChartGeometry.padTop"
                  :width="item.barW + 16"
                  :height="barChartGeometry.maxBarH"
                  fill="rgba(86, 117, 100, 0.05)"
                  rx="6"
                />

                <!-- Bar Column -->
                <rect
                  :x="item.x"
                  :y="item.y"
                  :width="item.barW"
                  :height="item.barH"
                  :fill="`url(#barGrad-${idx})`"
                  rx="6"
                  ry="6"
                  class="bar-rect"
                  :class="{ 'bar-rect-hovered': hoveredIdx === idx }"
                >
                  <title>{{ item.name }}: {{ formatIdr(item.value) }} ({{ item.sharePct }}%)</title>
                </rect>

                <!-- Value Above Bar -->
                <text
                  :x="item.center"
                  :y="item.y - 12"
                  text-anchor="middle"
                  font-size="12"
                  font-weight="600"
                  fill="var(--erp-text-primary)"
                  class="wp-num"
                >
                  {{ formatIdr(item.value) }}
                </text>

                <!-- Label Below Baseline -->
                <text
                  :x="item.center"
                  :y="barChartGeometry.baselineY + 26"
                  text-anchor="middle"
                  font-size="12"
                  font-weight="600"
                  fill="var(--erp-text-secondary)"
                >
                  {{ item.name.length > 26 ? item.name.slice(0, 24) + '…' : item.name }}
                </text>

                <!-- Percentage Share -->
                <text
                  :x="item.center"
                  :y="barChartGeometry.baselineY + 48"
                  text-anchor="middle"
                  font-size="11"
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

          <div class="chart-container py-2">
            <svg
              :viewBox="`0 0 ${lineChartData.width} ${lineChartData.height}`"
              class="chart-svg"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="lineAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#567564" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="#567564" stop-opacity="0.02" />
                </linearGradient>
              </defs>

              <!-- Guide Lines spanning padLeft to width - padRight -->
              <line
                :x1="lineChartData.padLeft"
                :y1="lineChartData.padTop"
                :x2="lineChartData.width - lineChartData.padRight"
                :y2="lineChartData.padTop"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="lineChartData.padLeft - 14"
                :y="lineChartData.padTop + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue) }}
              </text>

              <!-- 75% level -->
              <line
                :x1="lineChartData.padLeft"
                :y1="lineChartData.padTop + lineChartData.chartH * 0.25"
                :x2="lineChartData.width - lineChartData.padRight"
                :y2="lineChartData.padTop + lineChartData.chartH * 0.25"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="lineChartData.padLeft - 14"
                :y="lineChartData.padTop + lineChartData.chartH * 0.25 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.75) }}
              </text>

              <!-- 50% level -->
              <line
                :x1="lineChartData.padLeft"
                :y1="lineChartData.padTop + lineChartData.chartH * 0.5"
                :x2="lineChartData.width - lineChartData.padRight"
                :y2="lineChartData.padTop + lineChartData.chartH * 0.5"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="lineChartData.padLeft - 14"
                :y="lineChartData.padTop + lineChartData.chartH * 0.5 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.5) }}
              </text>

              <!-- 25% level -->
              <line
                :x1="lineChartData.padLeft"
                :y1="lineChartData.padTop + lineChartData.chartH * 0.75"
                :x2="lineChartData.width - lineChartData.padRight"
                :y2="lineChartData.padTop + lineChartData.chartH * 0.75"
                stroke="var(--erp-divider)"
                stroke-dasharray="3"
              />
              <text
                :x="lineChartData.padLeft - 14"
                :y="lineChartData.padTop + lineChartData.chartH * 0.75 + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                {{ formatIdr(maxChartValue * 0.25) }}
              </text>

              <!-- Baseline 0% -->
              <line
                :x1="lineChartData.padLeft"
                :y1="lineChartData.baseline"
                :x2="lineChartData.width - lineChartData.padRight"
                :y2="lineChartData.baseline"
                stroke="var(--erp-border)"
                stroke-width="1.5"
              />
              <text
                :x="lineChartData.padLeft - 14"
                :y="lineChartData.baseline + 4"
                text-anchor="end"
                font-size="11"
                fill="var(--erp-text-muted)"
                class="wp-num"
              >
                Rp 0
              </text>

              <!-- Gradient Area Fill -->
              <path :d="lineChartData.areaD" fill="url(#lineAreaGrad)" />

              <!-- Main Curve Stroke -->
              <path
                :d="lineChartData.lineD"
                fill="none"
                stroke="#567564"
                stroke-width="4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />

              <!-- Points & Tooltip Callouts -->
              <g
                v-for="(p, idx) in lineChartData.points"
                :key="idx"
                class="point-group"
                @mouseenter="hoveredIdx = idx"
                @mouseleave="hoveredIdx = null"
              >
                <!-- Vertical guide on hover -->
                <line
                  v-if="hoveredIdx === idx"
                  :x1="p.x"
                  :y1="lineChartData.padTop"
                  :x2="p.x"
                  :y2="lineChartData.baseline"
                  stroke="#567564"
                  stroke-width="1.5"
                  stroke-dasharray="4"
                  opacity="0.6"
                />

                <circle
                  v-if="lineChartData.isSingle"
                  :cx="p.x"
                  :cy="p.y"
                  r="18"
                  fill="rgba(86, 117, 100, 0.15)"
                />
                <circle
                  :cx="p.x"
                  :cy="p.y"
                  :r="hoveredIdx === idx ? 8 : 6"
                  fill="#FFFFFF"
                  stroke="#567564"
                  stroke-width="3"
                />
                <!-- Value badge above -->
                <rect
                  :x="p.x - 60"
                  :y="p.y - 34"
                  width="120"
                  height="24"
                  rx="5"
                  fill="var(--erp-surface)"
                  stroke="var(--erp-border)"
                  stroke-width="1"
                />
                <text
                  :x="p.x"
                  :y="p.y - 18"
                  text-anchor="middle"
                  font-size="11"
                  font-weight="600"
                  fill="var(--erp-text-primary)"
                  class="wp-num"
                >
                  {{ formatIdr(p.val) }}
                </text>
                <!-- Label below -->
                <text
                  :x="p.x"
                  :y="lineChartData.baseline + 26"
                  text-anchor="middle"
                  font-size="12"
                  font-weight="600"
                  fill="var(--erp-text-secondary)"
                >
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

          <div class="donut-grid">
            <!-- Left: Large SVG Donut Ring -->
            <div class="donut-canvas-container">
              <svg viewBox="0 0 500 500" class="donut-svg">
                <!-- Background Ring Track -->
                <circle
                  cx="250"
                  cy="250"
                  r="180"
                  fill="transparent"
                  stroke="var(--erp-primary-soft)"
                  stroke-width="54"
                />
                <!-- Colored Proportional Arc Slices -->
                <circle
                  v-for="(slice, sIdx) in donutSlices"
                  :key="sIdx"
                  cx="250"
                  cy="250"
                  r="180"
                  fill="transparent"
                  :stroke="slice.color"
                  :stroke-width="hoveredIdx === sIdx ? 62 : 54"
                  :stroke-dasharray="`${Math.max(1, slice.dashLength)} ${CIRCUMFERENCE}`"
                  :stroke-dashoffset="`${-slice.dashOffset}`"
                  stroke-linecap="butt"
                  class="donut-segment"
                  @mouseenter="hoveredIdx = sIdx"
                  @mouseleave="hoveredIdx = null"
                >
                  <title>{{ slice.name }}: {{ formatIdr(slice.value) }} ({{ slice.percent }}%)</title>
                </circle>
              </svg>
              <!-- Center Total Metric -->
              <div class="donut-center-metric">
                <span class="text-caption text-muted font-weight-medium text-uppercase" style="letter-spacing: 0.5px;">Total Plotted</span>
                <span class="wp-num font-weight-bold my-1" style="font-size: 26px; color: var(--erp-text-primary); line-height: 1.2;">
                  {{ formatIdr(totalAggregateRevenue) }}
                </span>
                <v-chip size="x-small" variant="tonal" color="primary">
                  {{ donutSlices.length }} item(s) plotted
                </v-chip>
              </div>
            </div>

            <!-- Right: Clean Proportion Breakdown Table -->
            <div class="donut-breakdown-table">
              <table class="wp-table">
                <thead>
                  <tr>
                    <th style="width: 36px;"></th>
                    <th>Entity</th>
                    <th style="min-width: 220px;">Share ratio</th>
                    <th style="width: 220px;">Total revenue (IDR)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(slice, sIdx) in donutSlices"
                    :key="slice.name"
                    :class="{ 'row-hovered': hoveredIdx === sIdx }"
                    @mouseenter="hoveredIdx = sIdx"
                    @mouseleave="hoveredIdx = null"
                  >
                    <td>
                      <span class="color-badge" :style="{ backgroundColor: slice.color }" />
                    </td>
                    <td>
                      <span class="wp-strong">{{ slice.name }}</span>
                    </td>
                    <td>
                      <div class="d-flex align-center gap-3">
                        <div class="mini-progress-track flex-grow-1">
                          <div class="mini-progress-fill" :style="{ width: `${slice.percent}%`, backgroundColor: slice.color }" />
                        </div>
                        <span class="wp-num text-caption font-weight-medium" style="min-width: 44px;">{{ slice.percent }}%</span>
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
              <dt>Top contributor</dt>
              <dd class="wp-num text-primary">{{ formatIdr(summaryStats.peak?.value) }}</dd>
              <dd class="wp-muted">{{ summaryStats.peak?.name }}</dd>
            </div>
          </dl>
        </section>
      </div>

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
  margin-bottom: 16px;
}
.chart-wrapper {
  width: 100%;
}
.chart-container {
  width: 100%;
  height: 580px;
  min-height: 580px;
  position: relative;
  overflow: hidden;
}
.chart-svg {
  display: block;
  width: 100%;
  height: 100%;
}
.bar-rect {
  transition: opacity 0.2s ease, filter 0.2s ease;
  cursor: pointer;
}
.bar-rect:hover,
.bar-rect-hovered {
  filter: brightness(1.08);
}
.donut-grid {
  display: grid;
  grid-template-columns: minmax(480px, 540px) 1fr;
  align-items: center;
  gap: 40px;
  min-height: 580px;
  padding: 24px 16px;
}
@media (max-width: 1100px) {
  .donut-grid {
    grid-template-columns: 1fr;
    justify-items: center;
    gap: 32px;
  }
}
.donut-canvas-container {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 500px;
  height: 500px;
  flex-shrink: 0;
  margin: 0 auto;
}
.donut-svg {
  width: 500px;
  height: 500px;
  transform: rotate(-90deg);
}
.donut-segment {
  transition: stroke-dasharray 0.3s ease, stroke-dashoffset 0.3s ease, stroke-width 0.2s ease, filter 0.2s ease;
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
  max-width: 280px;
}
.donut-breakdown-table {
  width: 100%;
  min-width: 0;
}
.donut-breakdown-table .row-hovered {
  background-color: var(--erp-primary-soft, #EFF4F1);
}
.color-badge {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 3px;
}
.mini-progress-track {
  height: 8px;
  background-color: var(--erp-primary-soft, #EFF4F1);
  border-radius: 4px;
  overflow: hidden;
}
.mini-progress-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}
</style>
