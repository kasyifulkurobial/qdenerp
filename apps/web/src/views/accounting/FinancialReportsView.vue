<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type {
  AgedPartnerBalanceDto,
  BalanceSheetDto,
  PartnerLedgerDto,
  ProfitLossDto,
  ReportLineDto,
  TrialBalanceDto,
} from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import CashFlowPanel from './CashFlowPanel.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { GROUP_LABELS, formatDate, formatIdr, monthStartIso, todayIso, yearStartIso } from '@/features/accounting/accounting.meta';

type Report = 'trial-balance' | 'profit-loss' | 'balance-sheet' | 'cash-flow' | 'aged-balances' | 'partner-ledger';
const route = useRoute();
const nav = useAccountingNavigation();
const report = computed(() => (route.meta.report as Report) ?? 'trial-balance');

const REPORTS: Record<Report, { title: string; subtitle: string; icon: string }> = {
  'trial-balance': {
    title: 'Trial Balance',
    subtitle: 'Opening balance, movements and closing balance of every account. Total debit and credit must be equal.',
    icon: 'mdi-scale-balance',
  },
  'profit-loss': {
    title: 'Profit and Loss',
    subtitle: 'Income and expenses from journal entries posted in the selected period.',
    icon: 'mdi-chart-line',
  },
  'balance-sheet': {
    title: 'Balance Sheet',
    subtitle: 'Assets, liabilities and equity as of a date. Current earnings not yet closed are shown under equity.',
    icon: 'mdi-bank-outline',
  },
  'cash-flow': {
    title: 'Cash Flow Statement',
    subtitle: 'Cash received and paid in the period by operating, investing and financing activity, with the liquidity trend per month.',
    icon: 'mdi-cash-multiple',
  },
  'aged-balances': {
    title: 'Aged Receivable & Payable',
    subtitle: 'Open customer receivables and vendor payables grouped by overdue aging buckets (Not Due, 1–30, 31–60, 61–90, > 90 days).',
    icon: 'mdi-clock-alert-outline',
  },
  'partner-ledger': {
    title: 'Partner Ledger',
    subtitle: 'Chronological movement ledger per customer/vendor across Receivable (1100), Customer Down Payment (2200) and Payable (2100).',
    icon: 'mdi-account-details-outline',
  },
};
const switcher: FilterOption[] = (Object.keys(REPORTS) as Report[]).map((r) => ({ id: r, label: REPORTS[r].title, icon: REPORTS[r].icon }));
function switchReport(r: string) {
  if (r === report.value) return;
  const target = r as Report;
  nav.open(`/accounting/reports/${target}`, REPORTS[target].title, REPORTS[target].icon, `report-${target}`);
}

const dateFrom = ref(report.value === 'trial-balance' || report.value === 'partner-ledger' ? yearStartIso() : monthStartIso());
const dateTo = ref(todayIso());
const compare = ref(false);
const agedSide = ref<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
const ledgerSide = ref<'ALL' | 'CUSTOMER' | 'VENDOR'>('ALL');
const ledgerPartnerId = ref<string | null>(null);
const ledgerPartnerName = ref<string | null>(null);

const tb = useRequest(() => accountingApi.getTrialBalance(dateFrom.value || undefined, dateTo.value || undefined));
const pl = useRequest(() => accountingApi.getProfitLoss(dateFrom.value || undefined, dateTo.value || undefined, compare.value));
const bs = useRequest(() => accountingApi.getBalanceSheet(dateTo.value || undefined));
const aged = useRequest(() => accountingApi.getAgedBalances(agedSide.value, dateTo.value || undefined));
const plg = useRequest(() =>
  accountingApi.getPartnerLedger({
    side: ledgerSide.value,
    partnerId: ledgerPartnerId.value || undefined,
    dateFrom: dateFrom.value || undefined,
    dateTo: dateTo.value || undefined,
  }),
);

const active = computed(() =>
  report.value === 'trial-balance'
    ? tb
    : report.value === 'profit-loss'
      ? pl
      : report.value === 'balance-sheet'
        ? bs
        : report.value === 'aged-balances'
          ? aged
          : plg,
);

watch(
  [report, dateFrom, dateTo, compare, agedSide, ledgerSide, ledgerPartnerId],
  () => {
    // The cash flow panel loads its own data
    if (report.value !== 'cash-flow') active.value.run();
  },
  { immediate: true },
);

const tbData = computed(() => tb.data.value as TrialBalanceDto | null);
const plData = computed(() => pl.data.value as ProfitLossDto | null);
const bsData = computed(() => bs.data.value as BalanceSheetDto | null);
const agedData = computed(() => aged.data.value as AgedPartnerBalanceDto | null);
const plgData = computed(() => plg.data.value as PartnerLedgerDto | null);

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

function drillPartnerLedger(partnerId: string, partnerName: string, side: 'CUSTOMER' | 'VENDOR') {
  ledgerPartnerId.value = partnerId;
  ledgerPartnerName.value = partnerName;
  ledgerSide.value = side;
  switchReport('partner-ledger');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="REPORTS[report].title" :subtitle="REPORTS[report].subtitle" />

    <FilterToolbar :model-value="report" :options="switcher" class="mb-4" @update:model-value="switchReport" />

    <CashFlowPanel v-if="report === 'cash-flow'" />

    <section v-else class="wp-card mb-4" aria-label="Report period">
      <div class="wp-toolbar">
        <v-select
          v-if="report === 'aged-balances'"
          v-model="agedSide"
          :items="[
            { value: 'CUSTOMER', title: 'Customer Receivables (AR)' },
            { value: 'VENDOR', title: 'Vendor Payables (AP)' },
          ]"
          label="Side"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 250px"
        />
        <v-select
          v-if="report === 'partner-ledger'"
          v-model="ledgerSide"
          :items="[
            { value: 'ALL', title: 'All Control Accounts (AR + AP)' },
            { value: 'CUSTOMER', title: 'Customer Receivables (1100 / 2200)' },
            { value: 'VENDOR', title: 'Vendor Payables (2100)' },
          ]"
          label="Control Account Side"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 280px"
        />
        <v-text-field
          v-if="report !== 'balance-sheet' && report !== 'aged-balances'"
          v-model="dateFrom"
          type="date"
          label="From"
          density="compact"
          variant="outlined"
          hide-details
        />
        <v-text-field
          v-model="dateTo"
          type="date"
          :label="report === 'balance-sheet' || report === 'aged-balances' ? 'As of' : 'To'"
          density="compact"
          variant="outlined"
          hide-details
        />
        <v-checkbox
          v-if="report === 'profit-loss'"
          v-model="compare"
          label="Compare with the previous period"
          density="compact"
          hide-details
          color="primary"
        />
        <v-chip
          v-if="report === 'partner-ledger' && ledgerPartnerId"
          closable
          color="primary"
          variant="tonal"
          @click:close="
            ledgerPartnerId = null;
            ledgerPartnerName = null;
          "
        >
          Partner: {{ ledgerPartnerName || ledgerPartnerId }}
        </v-chip>
      </div>
      <p class="wp-hint mt-3">
        Calculated from posted journal items and open invoices/bills. A management report, not an audited financial statement.
      </p>
    </section>

    <v-alert v-if="report !== 'cash-flow' && active.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ active.error.value }}</v-alert>
    <LoadingState v-if="report !== 'cash-flow' && active.loading.value && !active.data.value" :rows="6" :columns="4" />

    <!-- TRIAL BALANCE -->
    <template v-else-if="report === 'trial-balance' && tbData">
      <v-alert v-if="!tbData.isBalanced" type="error" variant="tonal" density="compact" class="mb-4">
        The Trial Balance is not balanced. Contact the system administrator before posting further.
      </v-alert>
      <div class="wp-table-scroll">
        <table class="wp-table tb">
          <thead>
            <tr>
              <th rowspan="2">Account</th>
              <th colspan="2" class="wp-num">Opening balance</th>
              <th colspan="2" class="wp-num">Movements</th>
              <th colspan="2" class="wp-num">Closing balance</th>
            </tr>
            <tr>
              <th class="wp-num">Debit</th><th class="wp-num">Credit</th>
              <th class="wp-num">Debit</th><th class="wp-num">Credit</th>
              <th class="wp-num">Debit</th><th class="wp-num">Credit</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in tbData.rows"
              :key="r.accountId || r.name"
              :class="{ 'wp-clickable': r.accountId }"
              :tabindex="r.accountId ? 0 : undefined"
              @click="r.accountId && nav.openLedger(r.accountId, r.code, { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined })"
              @keydown.enter="r.accountId && nav.openLedger(r.accountId, r.code, { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined })"
            >
              <td><span v-if="r.code" class="wp-code">{{ r.code }}</span> {{ r.name }}<span v-if="!r.isActive" class="wp-muted"> (archived)</span></td>
              <td class="wp-num">{{ Number(r.openingDebit) ? formatIdr(r.openingDebit) : '' }}</td>
              <td class="wp-num">{{ Number(r.openingCredit) ? formatIdr(r.openingCredit) : '' }}</td>
              <td class="wp-num">{{ Number(r.periodDebit) ? formatIdr(r.periodDebit) : '' }}</td>
              <td class="wp-num">{{ Number(r.periodCredit) ? formatIdr(r.periodCredit) : '' }}</td>
              <td class="wp-num wp-strong">{{ Number(r.closingDebit) ? formatIdr(r.closingDebit) : '' }}</td>
              <td class="wp-num wp-strong">{{ Number(r.closingCredit) ? formatIdr(r.closingCredit) : '' }}</td>
            </tr>
            <tr v-if="tbData.rows.length === 0"><td colspan="7" class="wp-muted">No journal entries posted yet.</td></tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total {{ tbData.isBalanced ? '(balanced)' : '(NOT BALANCED)' }}</td>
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
              <th class="wp-num">Amount</th>
              <th v-if="plData.compareFrom" class="wp-num">{{ formatDate(plData.compareFrom) }} – {{ formatDate(plData.compareTo) }}</th>
            </tr>
          </thead>
          <tbody>
            <template
              v-for="section in [
                { title: 'Income', lines: plData.income, total: plData.totalIncome },
                { title: 'Expenses', lines: plData.expense, total: plData.totalExpense },
              ]"
              :key="section.title"
            >
              <tr class="wp-group"><td :colspan="plData.compareFrom ? 3 : 2">{{ section.title }}</td></tr>
              <template v-for="g in grouped(section.lines)" :key="g.group">
                <tr><td class="wp-muted sub">{{ g.label }}</td><td /><td v-if="plData.compareFrom" /></tr>
                <tr v-for="l in g.lines" :key="l.accountId ?? l.name" class="wp-clickable" tabindex="0" @click="openLine(l)" @keydown.enter="openLine(l)">
                  <td class="wp-indent"><span class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                  <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                  <td v-if="plData.compareFrom" class="wp-num wp-muted">{{ formatIdr(l.compareAmount) }}</td>
                </tr>
              </template>
              <tr v-if="section.lines.length === 0"><td class="wp-indent wp-muted">None</td><td /><td v-if="plData.compareFrom" /></tr>
              <tr class="wp-total"><td>Total {{ section.title.toLowerCase() }}</td><td class="wp-num">{{ formatIdr(section.total) }}</td><td v-if="plData.compareFrom" /></tr>
            </template>
          </tbody>
          <tfoot>
            <tr>
              <td>{{ Number(plData.netProfit) >= 0 ? 'Net profit' : 'Net loss' }}</td>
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
        The Balance Sheet is not balanced (difference {{ formatIdr(bsData.difference) }}). Contact the system administrator.
      </v-alert>
      <div class="bs-grid">
        <div class="wp-table-scroll">
          <table class="wp-table statement">
            <thead><tr><th>Assets as of {{ formatDate(bsData.asOf) }}</th><th class="wp-num">Amount</th></tr></thead>
            <tbody>
              <template v-for="g in grouped(bsData.assets)" :key="g.group">
                <tr class="wp-group"><td colspan="2">{{ g.label }}</td></tr>
                <tr v-for="l in g.lines" :key="l.accountId ?? l.name" class="wp-clickable" tabindex="0" @click="openLine(l)" @keydown.enter="openLine(l)">
                  <td class="wp-indent"><span class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                  <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                </tr>
              </template>
            </tbody>
            <tfoot><tr><td>Total assets</td><td class="wp-num">{{ formatIdr(bsData.totalAssets) }}</td></tr></tfoot>
          </table>
        </div>
        <div class="wp-table-scroll">
          <table class="wp-table statement">
            <thead><tr><th>Liabilities and equity</th><th class="wp-num">Amount</th></tr></thead>
            <tbody>
              <template
                v-for="section in [
                  { title: 'Liabilities', lines: bsData.liabilities, total: bsData.totalLiabilities },
                  { title: 'Equity', lines: bsData.equity, total: bsData.totalEquity },
                ]"
                :key="section.title"
              >
                <template v-for="g in grouped(section.lines)" :key="`${section.title}-${g.group}`">
                  <tr class="wp-group"><td colspan="2">{{ g.label }}</td></tr>
                  <tr
                    v-for="l in g.lines"
                    :key="l.accountId ?? l.name"
                    :class="{ 'wp-clickable': l.accountId }"
                    :tabindex="l.accountId ? 0 : undefined"
                    @click="openLine(l)"
                    @keydown.enter="openLine(l)"
                  >
                    <td class="wp-indent"><span v-if="l.code" class="wp-code">{{ l.code }}</span> {{ l.name }}</td>
                    <td class="wp-num">{{ formatIdr(l.amount) }}</td>
                  </tr>
                </template>
                <tr v-if="section.lines.length === 0" class="wp-group"><td colspan="2">{{ section.title }}: none</td></tr>
                <tr class="wp-total"><td>Total {{ section.title.toLowerCase() }}</td><td class="wp-num">{{ formatIdr(section.total) }}</td></tr>
              </template>
            </tbody>
            <tfoot>
              <tr><td>Total liabilities and equity</td><td class="wp-num">{{ formatIdr(Number(bsData.totalLiabilities) + Number(bsData.totalEquity)) }}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>
    </template>

    <!-- AGED RECEIVABLE & PAYABLE -->
    <template v-else-if="report === 'aged-balances' && agedData">
      <div class="wp-table-scroll">
        <table class="wp-table tb">
          <thead>
            <tr>
              <th>Partner</th>
              <th class="wp-num">Open Docs</th>
              <th class="wp-num">Not Due</th>
              <th class="wp-num">1–30 Days</th>
              <th class="wp-num">31–60 Days</th>
              <th class="wp-num">61–90 Days</th>
              <th class="wp-num">&gt; 90 Days</th>
              <th class="wp-num">Total Overdue</th>
              <th class="wp-num">Total Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in agedData.rows"
              :key="r.partnerId"
              class="wp-clickable"
              tabindex="0"
              @click="drillPartnerLedger(r.partnerId, r.partnerName, r.side)"
              @keydown.enter="drillPartnerLedger(r.partnerId, r.partnerName, r.side)"
            >
              <td class="wp-strong">{{ r.partnerName }}</td>
              <td class="wp-num">{{ r.documentCount }}</td>
              <td class="wp-num">{{ formatIdr(r.current ?? 0) }}</td>
              <td class="wp-num">{{ formatIdr(r.days1To30 ?? 0) }}</td>
              <td class="wp-num">{{ formatIdr(r.days31To60 ?? 0) }}</td>
              <td class="wp-num" :class="{ 'wp-negative': Number(r.days61To90 ?? 0) > 0 }">{{ formatIdr(r.days61To90 ?? 0) }}</td>
              <td class="wp-num" :class="{ 'wp-negative': Number(r.daysOver90 ?? 0) > 0 }">{{ formatIdr(r.daysOver90 ?? 0) }}</td>
              <td class="wp-num" :class="{ 'wp-negative': Number(r.overdueAmount) > 0 }">{{ formatIdr(r.overdueAmount) }}</td>
              <td class="wp-num wp-strong">{{ formatIdr(r.amountDue) }}</td>
            </tr>
            <tr v-if="agedData.rows.length === 0">
              <td colspan="9" class="wp-muted">No open documents as of {{ formatDate(agedData.asOf) }}.</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total ({{ agedData.side === 'CUSTOMER' ? 'Receivables' : 'Payables' }})</td>
              <td />
              <td class="wp-num">{{ formatIdr(agedData.totals.current) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.days1To30) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.days31To60) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.days61To90) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.daysOver90) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.overdueAmount) }}</td>
              <td class="wp-num">{{ formatIdr(agedData.totals.amountDue) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </template>

    <!-- PARTNER LEDGER -->
    <template v-else-if="report === 'partner-ledger' && plgData">
      <div class="wp-table-scroll">
        <table class="wp-table tb">
          <thead>
            <tr>
              <th>Date</th>
              <th>Entry</th>
              <th>Account</th>
              <th>Reference</th>
              <th>Label</th>
              <th class="wp-num">Debit</th>
              <th class="wp-num">Credit</th>
              <th class="wp-num">Running Balance</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="p in plgData.partners" :key="p.partnerId">
              <tr class="wp-group">
                <td colspan="5">{{ p.partnerName }} (Opening: {{ formatIdr(p.openingBalance) }})</td>
                <td class="wp-num">{{ formatIdr(p.periodDebit) }}</td>
                <td class="wp-num">{{ formatIdr(p.periodCredit) }}</td>
                <td class="wp-num wp-strong">{{ formatIdr(p.closingBalance) }}</td>
              </tr>
              <tr v-for="l in p.lines" :key="l.entryLineId">
                <td>{{ formatDate(l.date) }}</td>
                <td><span class="wp-code">{{ l.entryNumber }}</span> <span class="wp-muted">({{ l.journalCode }})</span></td>
                <td><span class="wp-code">{{ l.accountCode }}</span> {{ l.accountName }}</td>
                <td>{{ l.reference }}</td>
                <td>{{ l.label }}</td>
                <td class="wp-num">{{ Number(l.debit) ? formatIdr(l.debit) : '' }}</td>
                <td class="wp-num">{{ Number(l.credit) ? formatIdr(l.credit) : '' }}</td>
                <td class="wp-num wp-strong">{{ formatIdr(l.runningBalance) }}</td>
              </tr>
            </template>
            <tr v-if="plgData.partners.length === 0">
              <td colspan="8" class="wp-muted">No partner ledger movements in the selected period.</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="5">Grand Total (Opening: {{ formatIdr(plgData.totals.openingBalance) }})</td>
              <td class="wp-num">{{ formatIdr(plgData.totals.periodDebit) }}</td>
              <td class="wp-num">{{ formatIdr(plgData.totals.periodCredit) }}</td>
              <td class="wp-num">{{ formatIdr(plgData.totals.closingBalance) }}</td>
            </tr>
          </tfoot>
        </table>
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
