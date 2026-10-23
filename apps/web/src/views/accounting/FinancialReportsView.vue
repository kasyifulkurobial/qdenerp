<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { BalanceSheetDto, ProfitLossDto, ReportLineDto, TrialBalanceDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { GROUP_LABELS, formatDate, formatIdr, monthStartIso, todayIso, yearStartIso } from '@/features/accounting/accounting.meta';

type Report = 'trial-balance' | 'profit-loss' | 'balance-sheet';
const route = useRoute();
const nav = useAccountingNavigation();
const report = computed(() => (route.meta.report as Report) ?? 'trial-balance');

const REPORTS: Record<Report, { title: string; subtitle: string; icon: string }> = {
  'trial-balance': { title: 'Neraca Saldo', subtitle: 'Saldo awal, mutasi, dan saldo akhir setiap akun. Total debit dan kredit harus sama.', icon: 'mdi-scale-balance' },
  'profit-loss': { title: 'Laba Rugi', subtitle: 'Pendapatan dan beban dari jurnal yang diposting pada periode terpilih.', icon: 'mdi-chart-line' },
  'balance-sheet': { title: 'Neraca', subtitle: 'Aset, liabilitas, dan ekuitas per tanggal. Laba berjalan yang belum ditutup ditampilkan di ekuitas.', icon: 'mdi-bank-outline' },
};
const switcher: FilterOption[] = (Object.keys(REPORTS) as Report[]).map((r) => ({ id: r, label: REPORTS[r].title, icon: REPORTS[r].icon }));
function switchReport(r: string) {
  if (r === report.value) return;
  const target = r as Report;
  nav.open(`/accounting/reports/${target}`, REPORTS[target].title, REPORTS[target].icon, `report-${target}`);
}

const dateFrom = ref(report.value === 'trial-balance' ? yearStartIso() : monthStartIso());
const dateTo = ref(todayIso());
const compare = ref(false);

const tb = useRequest(() => accountingApi.getTrialBalance(dateFrom.value || undefined, dateTo.value || undefined));
const pl = useRequest(() => accountingApi.getProfitLoss(dateFrom.value || undefined, dateTo.value || undefined, compare.value));
const bs = useRequest(() => accountingApi.getBalanceSheet(dateTo.value || undefined));
const active = computed(() => (report.value === 'trial-balance' ? tb : report.value === 'profit-loss' ? pl : bs));

watch([dateFrom, dateTo, compare], () => active.value.run(), { immediate: true });

const tbData = computed(() => tb.data.value as TrialBalanceDto | null);
const plData = computed(() => pl.data.value as ProfitLossDto | null);
const bsData = computed(() => bs.data.value as BalanceSheetDto | null);

/** Report lines grouped by report group, in server order. */
function grouped(lines: ReportLineDto[]) {
  const groups: Array<{ group: string; label: string; lines: ReportLineDto[]; total: number; compareTotal: number }> = [];
  for (const l of lines) {
    let g = groups.find((x) => x.group === l.group);
    if (!g) {
      g = { group: l.group, label: GROUP_LABELS[l.group as keyof typeof GROUP_LABELS] ?? l.group, lines: [], total: 0, compareTotal: 0 };
      groups.push(g);
    }
    g.lines.push(l);
    g.total += Number(l.amount);
    g.compareTotal += Number(l.compareAmount ?? 0);
  }
  return groups;
}

function openLine(l: ReportLineDto) {
  if (!l.accountId) return;
  const from = report.value === 'balance-sheet' ? undefined : dateFrom.value || undefined;
  nav.openLedger(l.accountId, l.code ?? l.name, { dateFrom: from, dateTo: dateTo.value || undefined });
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="REPORTS[report].title" :subtitle="REPORTS[report].subtitle" />

    <FilterToolbar :model-value="report" :options="switcher" class="mb-4" @update:model-value="switchReport" />

    <section class="wp-card mb-4" aria-label="Periode laporan">
      <div class="wp-toolbar">
        <v-text-field v-if="report !== 'balance-sheet'" v-model="dateFrom" type="date" label="Dari" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateTo" type="date" :label="report === 'balance-sheet' ? 'Per tanggal' : 'Sampai'" density="compact" variant="outlined" hide-details />
        <v-checkbox v-if="report === 'profit-loss'" v-model="compare" label="Bandingkan dengan periode sebelumnya" density="compact" hide-details color="primary" />
      </div>
      <p class="wp-hint mt-3">Dihitung dari baris jurnal yang diposting. Laporan dasar untuk pengelolaan usaha, bukan laporan keuangan yang diaudit dan tidak mengklaim kepatuhan SAK EMKM.</p>
    </section>

    <v-alert v-if="active.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ active.error.value }}</v-alert>
    <LoadingState v-if="active.loading.value && !active.data.value" :rows="6" :columns="4" />

    <!-- TRIAL BALANCE -->
    <template v-else-if="report === 'trial-balance' && tbData">
      <v-alert v-if="!tbData.isBalanced" type="error" variant="tonal" density="compact" class="mb-4">Neraca saldo tidak seimbang. Hubungi administrator sistem sebelum melanjutkan posting.</v-alert>
      <div class="wp-table-scroll">
        <table class="wp-table tb">
          <thead>
            <tr>
              <th rowspan="2">Akun</th>
              <th colspan="2" class="wp-num">Saldo awal</th>
              <th colspan="2" class="wp-num">Mutasi</th>
              <th colspan="2" class="wp-num">Saldo akhir</th>
            </tr>
            <tr>
              <th class="wp-num">Debit</th><th class="wp-num">Kredit</th>
              <th class="wp-num">Debit</th><th class="wp-num">Kredit</th>
              <th class="wp-num">Debit</th><th class="wp-num">Kredit</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in tbData.rows"
              :key="r.accountId"
              class="wp-clickable"
              tabindex="0"
              @click="nav.openLedger(r.accountId, r.code, { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined })"
              @keydown.enter="nav.openLedger(r.accountId, r.code, { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined })"
            >
              <td><span class="wp-code">{{ r.code }}</span> {{ r.name }}<span v-if="!r.isActive" class="wp-muted"> (diarsipkan)</span></td>
              <td class="wp-num">{{ Number(r.openingDebit) ? formatIdr(r.openingDebit) : '' }}</td>
              <td class="wp-num">{{ Number(r.openingCredit) ? formatIdr(r.openingCredit) : '' }}</td>
              <td class="wp-num">{{ Number(r.periodDebit) ? formatIdr(r.periodDebit) : '' }}</td>
              <td class="wp-num">{{ Number(r.periodCredit) ? formatIdr(r.periodCredit) : '' }}</td>
              <td class="wp-num wp-strong">{{ Number(r.closingDebit) ? formatIdr(r.closingDebit) : '' }}</td>
              <td class="wp-num wp-strong">{{ Number(r.closingCredit) ? formatIdr(r.closingCredit) : '' }}</td>
            </tr>
            <tr v-if="tbData.rows.length === 0"><td colspan="7" class="wp-muted">Belum ada jurnal yang diposting.</td></tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total {{ tbData.isBalanced ? '(seimbang)' : '(TIDAK SEIMBANG)' }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.openingDebit) }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.openingCredit) }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.periodDebit) }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.periodCredit) }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.closingDebit) }}</td>
              <td class="wp-num">{{ formatIdr(tbData.totals.closingCredit) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>

    <!-- PROFIT & LOSS -->
    <template v-else-if="report === 'profit-loss' && plData">
      <div class="wp-table-scroll">
        <table class="wp-table statement">
          <thead>
            <tr>
              <th>{{ formatDate(plData.dateFrom) }} – {{ formatDate(plData.dateTo) }}</th>
              <th class="wp-num">Jumlah</th>
              <th v-if="plData.compareFrom" class="wp-num">{{ formatDate(plData.compareFrom) }} – {{ formatDate(plData.compareTo) }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="section in [{ title: 'Pendapatan', lines: plData.income, total: plData.totalIncome }, { title: 'Beban', lines: plData.expense, total: plData.totalExpense }]" :key="section.title">
              <tr class="wp-group"><td :colspan="plData.compareFrom ? 3 : 2">{{ section.title }}</td></tr>
              <template v-for="g in grouped(section.lines)" :key="g.group">
                <tr><td class="wp-muted sub">{{ g.label }}</td><td /><td v-if="plData.compareFrom" /></tr>
                <tr v-for="l in g.lines" :key="l.accountId ?? l.name" class="wp-clickable" tabindex="0" @click="openLine(l)" @keydown.enter="openLine(l)">
                  <td class="wp-indent"><span class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                  <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                  <td v-if="plData.compareFrom" class="wp-num wp-muted">{{ formatIdr(l.compareAmount) }}</td>
                </tr>
              </template>
              <tr v-if="section.lines.length === 0"><td class="wp-indent wp-muted">Tidak ada</td><td /><td v-if="plData.compareFrom" /></tr>
              <tr class="wp-total"><td>Total {{ section.title.toLowerCase() }}</td><td class="wp-num">{{ formatIdr(section.total) }}</td><td v-if="plData.compareFrom" /></tr>
            </template>
          </tbody>
          <tfoot>
            <tr>
              <td>{{ Number(plData.netProfit) >= 0 ? 'Laba bersih' : 'Rugi bersih' }}</td>
              <td class="wp-num" :class="{ 'wp-negative': Number(plData.netProfit) < 0 }">{{ formatIdr(plData.netProfit) }}</td>
              <td v-if="plData.compareFrom" class="wp-num">{{ formatIdr(plData.compareNetProfit) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>

    <!-- BALANCE SHEET -->
    <template v-else-if="report === 'balance-sheet' && bsData">
      <v-alert v-if="!bsData.isBalanced" type="error" variant="tonal" density="compact" class="mb-4">
        Neraca tidak seimbang (selisih {{ formatIdr(bsData.difference) }}). Hubungi administrator sistem.
      </v-alert>
      <div class="bs-grid">
        <div class="wp-table-scroll">
          <table class="wp-table statement">
            <thead><tr><th>Aset per {{ formatDate(bsData.asOf) }}</th><th class="wp-num">Jumlah</th></tr></thead>
            <tbody>
              <template v-for="g in grouped(bsData.assets)" :key="g.group">
                <tr class="wp-group"><td colspan="2">{{ g.label }}</td></tr>
                <tr v-for="l in g.lines" :key="l.accountId ?? l.name" class="wp-clickable" tabindex="0" @click="openLine(l)" @keydown.enter="openLine(l)">
                  <td class="wp-indent"><span class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                  <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                </tr>
              </template>
            </tbody>
            <tfoot><tr><td>Total aset</td><td class="wp-num">{{ formatIdr(bsData.totalAssets) }}</td></tr></tfoot>
          </table>
        </div>
        <div class="wp-table-scroll">
          <table class="wp-table statement">
            <thead><tr><th>Liabilitas & ekuitas</th><th class="wp-num">Jumlah</th></tr></thead>
            <tbody>
              <template v-for="section in [{ title: 'Liabilitas', lines: bsData.liabilities, total: bsData.totalLiabilities }, { title: 'Ekuitas', lines: bsData.equity, total: bsData.totalEquity }]" :key="section.title">
                <template v-for="g in grouped(section.lines)" :key="`${section.title}-${g.group}`">
                  <tr class="wp-group"><td colspan="2">{{ g.label }}</td></tr>
                  <tr v-for="l in g.lines" :key="l.accountId ?? l.name" :class="{ 'wp-clickable': l.accountId }" :tabindex="l.accountId ? 0 : undefined" @click="openLine(l)" @keydown.enter="openLine(l)">
                    <td class="wp-indent"><span v-if="l.code" class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                    <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                  </tr>
                </template>
                <tr v-if="section.lines.length === 0" class="wp-group"><td colspan="2">{{ section.title }}: tidak ada</td></tr>
                <tr class="wp-total"><td>Total {{ section.title.toLowerCase() }}</td><td class="wp-num">{{ formatIdr(section.total) }}</td></tr>
              </template>
            </tbody>
            <tfoot>
              <tr><td>Total liabilitas & ekuitas</td><td class="wp-num">{{ formatIdr(Number(bsData.totalLiabilities) + Number(bsData.totalEquity)) }}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tb {
  min-width: 900px;
}

.statement {
  min-width: 420px;
}

.sub {
  color: var(--erp-text-secondary);
}

.bs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 16px;
  align-items: start;
}

@media (max-width: 480px) {
  .bs-grid {
    grid-template-columns: 1fr;
  }
}
</style>
