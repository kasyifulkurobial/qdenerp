<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { chartColor } from './chart-palette';

/**
 * Small dependency-free SVG chart: bar (grouped or stacked), line and donut.
 * Hover or keyboard focus on a category shows a tooltip; a visually hidden table repeats the data for screen readers.
 */
export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}

const props = withDefaults(
  defineProps<{
    type: 'bar' | 'line' | 'donut';
    /** One entry per bar group / line point / donut slice */
    categories: string[];
    series: ChartSeries[];
    /** Full value text for tooltips, legend and the hidden table */
    format?: (value: number) => string;
    /** Short value text for axis ticks */
    axisFormat?: (value: number) => string;
    stacked?: boolean;
    /** Whole-number values (counts): the axis never shows fractions */
    integer?: boolean;
    height?: number;
    /** Accessible name, also the hidden table caption */
    label: string;
    emptyText?: string;
  }>(),
  {
    format: (v: number) => new Intl.NumberFormat('en').format(v),
    axisFormat: (v: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v),
    stacked: false,
    integer: false,
    height: 300,
    emptyText: 'No data for the selected filters.',
  },
);

const wrapper = ref<HTMLElement | null>(null);
const width = ref(640);
let observer: ResizeObserver | null = null;

onMounted(() => {
  if (!wrapper.value) return;
  width.value = Math.max(240, wrapper.value.clientWidth || 640);
  observer = new ResizeObserver(() => {
    if (wrapper.value) width.value = Math.max(240, wrapper.value.clientWidth);
  });
  observer.observe(wrapper.value);
});
onBeforeUnmount(() => observer?.disconnect());

const colored = computed(() => props.series.map((s, i) => ({ ...s, color: s.color ?? chartColor(i) })));
const hasData = computed(() => props.categories.length > 0 && colored.value.some((s) => s.values.some((v) => v > 0)));

const PAD = { l: 52, r: 12, t: 12, b: 44 };
const plotW = computed(() => width.value - PAD.l - PAD.r);
const plotH = computed(() => props.height - PAD.t - PAD.b);
const band = computed(() => plotW.value / Math.max(1, props.categories.length));

const maxValue = computed(() => {
  let max = 0;
  props.categories.forEach((_, i) => {
    const vals = colored.value.map((s) => s.values[i] ?? 0);
    max = Math.max(max, props.type === 'bar' && props.stacked ? vals.reduce((a, b) => a + b, 0) : Math.max(0, ...vals));
  });
  return max;
});

/** Round the axis maximum up to 1, 2, 5 x 10^n so ticks land on readable numbers */
const niceMax = computed(() => {
  const m = maxValue.value;
  if (m <= 0) return 1;
  if (props.integer && m <= 4) return Math.ceil(m);
  const pow = 10 ** Math.floor(Math.log10(m));
  const f = m / pow;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return step * pow;
});
const yOf = (v: number) => PAD.t + plotH.value * (1 - v / niceMax.value);
const ticks = computed(() => {
  // Whole-number axes use 5 steps from 5 up (nice maxima are 5, 10, 20, 50 ...), so tick values stay whole
  const steps = props.integer ? (niceMax.value <= 4 ? niceMax.value : 5) : 4;
  return Array.from({ length: steps + 1 }, (_, i) => i / steps).map((t) => ({ value: niceMax.value * t, y: PAD.t + plotH.value * (1 - t) }));
});

/** Axis label shortened to the band width; the full text stays in the tooltip and the hidden table */
function shortLabel(text: string): string {
  const fit = Math.max(3, Math.floor((band.value - 6) / 6.2));
  return text.length > fit ? `${text.slice(0, Math.max(1, fit - 1))}…` : text;
}
const labelStep = computed(() => (band.value < 28 ? Math.ceil(28 / band.value) : 1));

interface BarRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  si: number;
}
const bars = computed(() => {
  const nSeries = Math.max(1, colored.value.length);
  const baseline = PAD.t + plotH.value;
  return props.categories.map((_, ci) => {
    const list: BarRect[] = [];
    if (props.stacked) {
      const w = Math.min(band.value * 0.62, 56);
      const x = PAD.l + band.value * ci + (band.value - w) / 2;
      let acc = 0;
      colored.value.forEach((s, si) => {
        const v = s.values[ci] ?? 0;
        if (v <= 0) return;
        const y1 = yOf(acc + v);
        list.push({ x, y: y1, w, h: Math.max(1, yOf(acc) - y1), color: s.color, si });
        acc += v;
      });
    } else {
      const group = Math.min(band.value * 0.7, 40 * nSeries);
      const w = group / nSeries;
      const x0 = PAD.l + band.value * ci + (band.value - group) / 2;
      colored.value.forEach((s, si) => {
        const v = s.values[ci] ?? 0;
        if (v <= 0) return;
        list.push({ x: x0 + w * si, y: yOf(v), w: Math.max(2, w - (nSeries > 1 ? 2 : 0)), h: Math.max(1, baseline - yOf(v)), color: s.color, si });
      });
    }
    return list;
  });
});

const centerX = (ci: number) => PAD.l + band.value * ci + band.value / 2;
const lines = computed(() =>
  colored.value.map((s) => ({
    name: s.name,
    color: s.color,
    points: props.categories.map((_, ci) => ({ x: centerX(ci), y: yOf(s.values[ci] ?? 0) })),
  })),
);
const pathOf = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

// ----- donut (first series only)
const slices = computed(() => {
  const values = props.categories.map((c, i) => ({ label: c, value: Math.max(0, colored.value[0]?.values[i] ?? 0), color: chartColor(i) }));
  const total = values.reduce((a, s) => a + s.value, 0);
  const R = 104;
  const r = 66;
  let angle = -Math.PI / 2;
  const pt = (rad: number, a: number) => `${(120 + rad * Math.cos(a)).toFixed(2)},${(120 + rad * Math.sin(a)).toFixed(2)}`;
  return {
    total,
    items: values.map((s, index) => {
      const sweep = total > 0 ? (s.value / total) * Math.PI * 2 : 0;
      const a0 = angle;
      const a1 = angle + sweep;
      angle = a1;
      const large = sweep > Math.PI ? 1 : 0;
      const full = sweep >= Math.PI * 2 - 1e-6;
      const d = full
        ? `M120,${120 - R} A${R},${R} 0 1 1 119.99,${120 - R} L119.99,${120 - r} A${r},${r} 0 1 0 120,${120 - r} Z`
        : `M${pt(R, a0)} A${R},${R} 0 ${large} 1 ${pt(R, a1)} L${pt(r, a1)} A${r},${r} 0 ${large} 0 ${pt(r, a0)} Z`;
      return { ...s, index, d, percent: total > 0 ? (s.value / total) * 100 : 0 };
    }),
  };
});

// ----- tooltip
const active = ref<{ ci: number; x: number; y: number } | null>(null);
function show(ci: number) {
  active.value = { ci, x: centerX(ci), y: PAD.t };
}
function showSlice(ci: number, ev?: MouseEvent) {
  const box = wrapper.value?.getBoundingClientRect();
  active.value = { ci, x: ev && box ? ev.clientX - box.left : 120, y: ev && box ? ev.clientY - box.top : 40 };
}
const hide = () => (active.value = null);
const tipLines = computed(() => {
  if (!active.value) return [];
  const ci = active.value.ci;
  if (props.type === 'donut') {
    const s = slices.value.items[ci];
    return s ? [{ name: s.label, text: `${props.format(s.value)} (${s.percent.toFixed(1)}%)`, color: s.color }] : [];
  }
  return colored.value.map((s) => ({ name: s.name, text: props.format(s.values[ci] ?? 0), color: s.color }));
});
const tipStyle = computed(() => {
  if (!active.value) return {};
  const left = Math.min(Math.max(active.value.x, 90), width.value - 90);
  return { left: `${left}px`, top: `${active.value.y}px` };
});
const bandAria = (ci: number) => `${props.categories[ci]}: ${colored.value.map((s) => `${s.name} ${props.format(s.values[ci] ?? 0)}`).join(', ')}`;
const showLegend = computed(() => props.type !== 'donut' && colored.value.length > 1);
const donutSlices = computed(() => slices.value.items.filter((s) => s.value > 0));
</script>

<template>
  <figure ref="wrapper" class="erp-chart">
    <div v-if="!hasData" class="chart-empty" role="status">
      <v-icon icon="mdi-chart-box-outline" size="32" aria-hidden="true" />
      <span>{{ emptyText }}</span>
    </div>

    <template v-else>
      <div v-if="showLegend" class="legend">
        <span v-for="s in colored" :key="s.name" class="legend-item"><i class="swatch" :style="{ background: s.color }" />{{ s.name }}</span>
      </div>

      <!-- Bar and line -->
      <div v-if="type !== 'donut'" class="plot" @mouseleave="hide">
        <svg :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" role="group" :aria-label="label">
          <title>{{ label }}</title>
          <g v-for="t in ticks" :key="t.y">
            <line :x1="PAD.l" :x2="width - PAD.r" :y1="t.y" :y2="t.y" stroke="var(--erp-divider)" />
            <text :x="PAD.l - 8" :y="t.y + 4" text-anchor="end" class="axis-text">{{ axisFormat(t.value) }}</text>
          </g>
          <line :x1="PAD.l" :x2="width - PAD.r" :y1="PAD.t + plotH" :y2="PAD.t + plotH" stroke="var(--erp-border-strong)" />

          <rect
            v-for="(_, ci) in categories"
            :key="`hit-${ci}`"
            :x="PAD.l + band * ci"
            :y="PAD.t"
            :width="band"
            :height="plotH"
            class="hit"
            :class="{ on: active?.ci === ci }"
            tabindex="0"
            role="img"
            :aria-label="bandAria(ci)"
            @mouseenter="show(ci)"
            @focus="show(ci)"
            @blur="hide"
          />

          <template v-if="type === 'bar'">
            <g v-for="(list, ci) in bars" :key="`bars-${ci}`" class="no-pointer">
              <rect v-for="r in list" :key="r.si" :x="r.x" :y="r.y" :width="r.w" :height="r.h" :fill="r.color" rx="2" />
            </g>
          </template>
          <template v-else>
            <g v-for="l in lines" :key="l.name" class="no-pointer">
              <path :d="pathOf(l.points)" fill="none" :stroke="l.color" stroke-width="2" stroke-linejoin="round" />
              <circle v-for="(p, i) in l.points" :key="i" :cx="p.x" :cy="p.y" r="3.5" fill="var(--erp-surface)" :stroke="l.color" stroke-width="2" />
            </g>
          </template>

          <template v-for="(c, ci) in categories" :key="`x-${ci}`">
            <text v-if="ci % labelStep === 0" :x="centerX(ci)" :y="PAD.t + plotH + 18" text-anchor="middle" class="axis-text">{{ shortLabel(c) }}</text>
          </template>
        </svg>
      </div>

      <!-- Donut -->
      <div v-else class="donut-row">
        <div class="plot donut-plot" @mouseleave="hide">
          <svg width="240" height="240" viewBox="0 0 240 240" role="group" :aria-label="label">
            <title>{{ label }}</title>
            <path
              v-for="s in donutSlices"
              :key="s.label"
              :d="s.d"
              :fill="s.color"
              stroke="var(--erp-surface)"
              stroke-width="1.5"
              @mouseenter="showSlice(s.index, $event)"
              @mousemove="showSlice(s.index, $event)"
            />
            <text x="120" y="118" text-anchor="middle" class="donut-total">{{ axisFormat(slices.total) }}</text>
            <text x="120" y="136" text-anchor="middle" class="axis-text">total</text>
          </svg>
        </div>
        <ul class="donut-legend">
          <li v-for="s in slices.items" :key="s.label" tabindex="0" @mouseenter="showSlice(s.index)" @focus="showSlice(s.index)" @blur="hide" @mouseleave="hide">
            <i class="swatch" :style="{ background: s.color }" />
            <span class="legend-name" :title="s.label">{{ s.label }}</span>
            <span class="legend-value">{{ format(s.value) }} · {{ s.percent.toFixed(1) }}%</span>
          </li>
        </ul>
      </div>

      <div v-if="active && tipLines.length" class="tip" :style="tipStyle" role="presentation">
        <div v-if="type !== 'donut'" class="tip-title">{{ categories[active.ci] }}</div>
        <div v-for="l in tipLines" :key="l.name" class="tip-line"><i class="swatch" :style="{ background: l.color }" />{{ l.name }}: <b>{{ l.text }}</b></div>
      </div>

      <table class="sr-only">
        <caption>{{ label }}</caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th v-for="s in colored" :key="s.name" scope="col">{{ s.name }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(c, ci) in categories" :key="ci">
            <th scope="row">{{ c }}</th>
            <td v-for="s in colored" :key="s.name">{{ format(s.values[ci] ?? 0) }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </figure>
</template>

<style scoped>
.erp-chart {
  position: relative;
  margin: 0;
  min-width: 0;
}
.plot {
  position: relative;
  overflow: hidden;
}
.plot svg {
  display: block;
  max-width: 100%;
}
.axis-text {
  font-size: 11px;
  fill: var(--erp-text-muted);
}
.hit {
  fill: transparent;
  outline: none;
}
.hit.on,
.hit:focus-visible {
  fill: var(--erp-hover);
}
.hit:focus-visible {
  stroke: var(--erp-focus-ring);
  stroke-width: 2;
}
.no-pointer {
  pointer-events: none;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-bottom: 8px;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
}
.legend-item,
.tip-line,
.donut-legend li {
  display: flex;
  align-items: center;
  gap: 6px;
}
.swatch {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.tip {
  position: absolute;
  z-index: 2;
  transform: translate(-50%, 6px);
  min-width: 140px;
  max-width: 260px;
  padding: 8px 10px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border-strong);
  border-radius: var(--erp-radius-md);
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-primary);
  pointer-events: none;
}
.tip-title {
  margin-bottom: 4px;
  font-weight: 600;
}
.donut-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 24px;
}
.donut-plot {
  flex: 0 0 240px;
}
.donut-total {
  font-size: 20px;
  font-weight: 600;
  fill: var(--erp-text-primary);
  font-variant-numeric: tabular-nums;
}
.donut-legend {
  flex: 1 1 220px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--erp-fs-table);
}
.donut-legend li {
  padding: 5px 0;
  border-bottom: 1px solid var(--erp-divider);
  outline: none;
}
.donut-legend li:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
.legend-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.legend-value {
  flex: 0 0 auto;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}
.chart-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 40px 16px;
  color: var(--erp-text-muted);
  font-size: var(--erp-fs-body);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
