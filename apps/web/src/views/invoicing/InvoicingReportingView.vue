<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AgedPartnerBalanceDto, PartnerBalanceRowDto, PartnerLedgerDto, PartnerLedgerLineDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const todayIso = () => new Date().toISOString().slice(0, 10);

type TabMode = 'CUSTOMER' | 'VENDOR' | 'LEDGER';

const nav = useInvoicingNavigation();
const tab = ref<TabMode>('CUSTOMER');
const asOf = ref(todayIso());
const dateFrom = ref(`${todayIso().slice(0, 4)}-01-01`);
const dateTo = ref(todayIso());
const ledgerSide = ref<'ALL' | 'CUSTOMER' | 'VENDOR'>('ALL');
const selectedPartnerId = ref<string | null>(null);
const selectedPartnerName = ref<string | null>(null);

const agedSide = computed<'CUSTOMER' | 'VENDOR'>(() => (tab.value === 'VENDOR' ? 'VENDOR' : 'CUSTOMER'));

const agedReport = useRequest(() => invoicingApi.getAgedBalances(agedSide.value, asOf.value || undefined));
const ledgerReport = useRequest(() =>
  invoicingApi.getPartnerLedger({
    side: ledgerSide.value,
    partnerId: selectedPartnerId.value || undefined,
    dateFrom: dateFrom.value || undefined,
    dateTo: dateTo.value || undefined,
  }),
);

watch(
  [tab, asOf, dateFrom, dateTo, ledgerSide, selectedPartnerId],
  () => {
    if (tab.value === 'LEDGER') {
      ledgerReport.run();
    } else {
      agedReport.run();
    }
  },
  { immediate: true },
);

const options: FilterOption[] = [
  { id: 'CUSTOMER', label: 'Aged Receivable', icon: 'mdi-account-cash-outline' },
  { id: 'VENDOR', label: 'Aged Payable', icon: 'mdi-truck-outline' },
  { id: 'LEDGER', label: 'Partner Ledger', icon: 'mdi-book-open-page-variant-outline' },
];

const agedData = computed<AgedPartnerBalanceDto | null>(() => agedReport.data.value ?? null);
const ledgerData = computed<PartnerLedgerDto | null>(() => ledgerReport.data.value ?? null);

const columns: DataTableColumn[] = [
  { key: 'partnerName', label: 'Partner' },
  { key: 'documentCount', label: 'Open Docs', width: '105px' },
  { key: 'current', label: 'Not Due', width: '145px' },
  { key: 'days1To30', label: '1–30 Days', width: '145px' },
  { key: 'days31To60', label: '31–60 Days', width: '145px' },
  { key: 'days61To90', label: '61–90 Days', width: '145px' },
  { key: 'daysOver90', label: '> 90 Days', width: '145px' },
  { key: 'overdueAmount', label: 'Total Overdue', width: '155px' },
  { key: 'amountDue', label: 'Total Balance', width: '165px' },
  { key: 'actions', label: '', width: '110px' },
];

function openPartnerDocuments(row: PartnerBalanceRowDto) {
  const path = row.side === 'CUSTOMER' ? '/invoicing/customer-invoices' : '/invoicing/vendor-bills';
  nav.open(
    `${path}?partnerId=${row.partnerId}`,
    row.partnerName,
    'mdi-account-outline',
    row.side === 'CUSTOMER' ? 'customer-invoices' : 'vendor-bills',
    `partnerId=${row.partnerId}`,
  );
}

function drillDownLedger(row: PartnerBalanceRowDto) {
  selectedPartnerId.value = row.partnerId;
  selectedPartnerName.value = row.partnerName;
  ledgerSide.value = row.side;
  tab.value = 'LEDGER';
}

function clearPartnerFilter() {
  selectedPartnerId.value = null;
  selectedPartnerName.value = null;
}

function openLedgerSource(line: PartnerLedgerLineDto) {
  if (line.source.kind === 'INVOICE' && line.source.id) {
    nav.open(`/invoicing/invoices/${line.source.id}`, line.reference || 'Document', 'mdi-receipt-text-outline', 'invoice', line.source.id);
  } else if (line.source.kind === 'PAYMENT' && line.source.id) {
    nav.open(`/invoicing/payments/${line.source.id}`, line.reference || 'Payment', 'mdi-cash-multiple', 'payment', line.source.id);
  }
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader
      title="Receivables, Payables & Partner Ledger"
      subtitle="Aged receivable/payable breakdown by overdue buckets (Current, 1–30, 31–60, 61–90, > 90 days) and full Partner Ledger."
    />

    <FilterToolbar v-model="tab" :options="options" class="mb-4" />

    <!-- AGED RECEIVABLE / PAYABLE -->
    <template v-if="tab !== 'LEDGER'">
      <section class="filter-bar mb-4" aria-label="Aging date filter">
        <v-text-field
          v-model="asOf"
          type="date"
          label="Aging as of date"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 220px"
        />
        <span class="hint">
          Buckets are calculated from each open posted document's due date relative to {{ formatDate(asOf) }}. Credit notes reduce the Not Due bucket.
        </span>
      </section>

      <v-alert v-if="agedReport.error.value" type="error" variant="tonal" density="compact" class="mb-4">
        {{ agedReport.error.value }}
      </v-alert>

      <DataTable
        :columns="columns"
        :rows="agedData?.rows ?? []"
        :loading="agedReport.loading.value"
        hide-pagination
        empty-icon="mdi-check-circle-outline"
        :empty-title="tab === 'CUSTOMER' ? 'No open receivables' : 'No open payables'"
        empty-description="All posted documents are fully paid."
        @row-click="openPartnerDocuments"
      >
        <template #cell:partnerName="{ item }">
          <span class="strong">{{ item.partnerName }}</span>
        </template>
        <template #cell:current="{ item }">
          <span class="num">{{ formatIdr(item.current ?? 0) }}</span>
        </template>
        <template #cell:days1To30="{ item }">
          <span class="num" :class="{ warn: Number(item.days1To30 ?? 0) > 0 }">{{ formatIdr(item.days1To30 ?? 0) }}</span>
        </template>
        <template #cell:days31To60="{ item }">
          <span class="num" :class="{ warn: Number(item.days31To60 ?? 0) > 0 }">{{ formatIdr(item.days31To60 ?? 0) }}</span>
        </template>
        <template #cell:days61To90="{ item }">
          <span class="num" :class="{ alert: Number(item.days61To90 ?? 0) > 0 }">{{ formatIdr(item.days61To90 ?? 0) }}</span>
        </template>
        <template #cell:daysOver90="{ item }">
          <span class="num" :class="{ alert: Number(item.daysOver90 ?? 0) > 0 }">{{ formatIdr(item.daysOver90 ?? 0) }}</span>
        </template>
        <template #cell:overdueAmount="{ item }">
          <span class="num" :class="{ alert: Number(item.overdueAmount) > 0 }">{{ formatIdr(item.overdueAmount) }}</span>
        </template>
        <template #cell:amountDue="{ item }">
          <span class="num strong">{{ formatIdr(item.amountDue) }}</span>
        </template>
        <template #cell:actions="{ item }">
          <v-btn
            size="x-small"
            variant="tonal"
            color="primary"
            class="text-none"
            prepend-icon="mdi-book-open-variant"
            @click.stop="drillDownLedger(item)"
          >
            Ledger
          </v-btn>
        </template>
      </DataTable>

      <dl v-if="agedData && agedData.rows.length" class="totals">
        <div>
          <dt>Not Due</dt>
          <dd>{{ formatIdr(agedData.totals.current) }}</dd>
        </div>
        <div>
          <dt>1–30 Days</dt>
          <dd>{{ formatIdr(agedData.totals.days1To30) }}</dd>
        </div>
        <div>
          <dt>31–60 Days</dt>
          <dd>{{ formatIdr(agedData.totals.days31To60) }}</dd>
        </div>
        <div>
          <dt>61–90 Days</dt>
          <dd class="alert">{{ formatIdr(agedData.totals.days61To90) }}</dd>
        </div>
        <div>
          <dt>&gt; 90 Days</dt>
          <dd class="alert">{{ formatIdr(agedData.totals.daysOver90) }}</dd>
        </div>
        <div>
          <dt>Total Overdue</dt>
          <dd class="alert">{{ formatIdr(agedData.totals.overdueAmount) }}</dd>
        </div>
        <div>
          <dt>Total Balance</dt>
          <dd>{{ formatIdr(agedData.totals.amountDue) }}</dd>
        </div>
      </dl>
    </template>

    <!-- PARTNER LEDGER -->
    <template v-else>
      <section class="filter-bar mb-4" aria-label="Partner ledger filter">
        <v-select
          v-model="ledgerSide"
          :items="[
            { value: 'ALL', title: 'All Control Accounts (AR + AP)' },
            { value: 'CUSTOMER', title: 'Customer Receivables (1100 / 2200)' },
            { value: 'VENDOR', title: 'Vendor Payables (2100)' },
          ]"
          label="Ledger side"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 280px"
        />
        <v-text-field
          v-model="dateFrom"
          type="date"
          label="From"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 180px"
        />
        <v-text-field
          v-model="dateTo"
          type="date"
          label="To"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 180px"
        />
        <v-chip
          v-if="selectedPartnerId"
          closable
          color="primary"
          variant="tonal"
          @click:close="clearPartnerFilter"
        >
          Partner: {{ selectedPartnerName || selectedPartnerId }}
        </v-chip>
      </section>

      <v-alert v-if="ledgerReport.error.value" type="error" variant="tonal" density="compact" class="mb-4">
        {{ ledgerReport.error.value }}
      </v-alert>
      <LoadingState v-if="ledgerReport.loading.value && !ledgerData" :rows="6" :columns="6" />

      <template v-else-if="ledgerData">
        <div v-if="ledgerData.partners.length === 0" class="empty-box">
          No posted partner ledger movements in the selected period.
        </div>

        <div v-for="p in ledgerData.partners" :key="p.partnerId" class="ledger-card mb-4">
          <div class="ledger-card-header">
            <div>
              <h3 class="ledger-partner-title">{{ p.partnerName }}</h3>
              <span class="hint">{{ p.lines.length }} movement line(s)</span>
            </div>
            <div class="ledger-summary-pills">
              <span>Opening: <strong>{{ formatIdr(p.openingBalance) }}</strong></span>
              <span>Debit: <strong>{{ formatIdr(p.periodDebit) }}</strong></span>
              <span>Credit: <strong>{{ formatIdr(p.periodCredit) }}</strong></span>
              <span>Closing: <strong>{{ formatIdr(p.closingBalance) }}</strong></span>
            </div>
          </div>

          <div class="table-scroll">
            <table class="ledger-table">
              <thead>
                <tr>
                  <th style="width: 115px">Date</th>
                  <th style="width: 145px">Journal Entry</th>
                  <th style="width: 150px">Account</th>
                  <th style="width: 150px">Reference</th>
                  <th>Label</th>
                  <th class="num-col" style="width: 145px">Debit</th>
                  <th class="num-col" style="width: 145px">Credit</th>
                  <th class="num-col" style="width: 155px">Running Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr class="opening-row">
                  <td colspan="5">Opening balance prior to {{ formatDate(ledgerData.dateFrom) }}</td>
                  <td class="num-col">—</td>
                  <td class="num-col">—</td>
                  <td class="num-col strong">{{ formatIdr(p.openingBalance) }}</td>
                </tr>
                <tr
                  v-for="l in p.lines"
                  :key="l.entryLineId"
                  :class="{ clickable: l.source.id !== null }"
                  @click="openLedgerSource(l)"
                >
                  <td>{{ formatDate(l.date) }}</td>
                  <td><span class="mono">{{ l.entryNumber }}</span> <span class="muted">({{ l.journalCode }})</span></td>
                  <td><span class="mono">{{ l.accountCode }}</span> {{ l.accountName }}</td>
                  <td>{{ l.reference }}</td>
                  <td>{{ l.label }}</td>
                  <td class="num-col">{{ Number(l.debit) ? formatIdr(l.debit) : '' }}</td>
                  <td class="num-col">{{ Number(l.credit) ? formatIdr(l.credit) : '' }}</td>
                  <td class="num-col strong">{{ formatIdr(l.runningBalance) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="5">Closing balance &amp; period totals for {{ p.partnerName }}</td>
                  <td class="num-col">{{ formatIdr(p.periodDebit) }}</td>
                  <td class="num-col">{{ formatIdr(p.periodCredit) }}</td>
                  <td class="num-col">{{ formatIdr(p.closingBalance) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <dl v-if="ledgerData.partners.length" class="totals">
          <div>
            <dt>Total Opening</dt>
            <dd>{{ formatIdr(ledgerData.totals.openingBalance) }}</dd>
          </div>
          <div>
            <dt>Total Period Debit</dt>
            <dd>{{ formatIdr(ledgerData.totals.periodDebit) }}</dd>
          </div>
          <div>
            <dt>Total Period Credit</dt>
            <dd>{{ formatIdr(ledgerData.totals.periodCredit) }}</dd>
          </div>
          <div>
            <dt>Total Closing Balance</dt>
            <dd>{{ formatIdr(ledgerData.totals.closingBalance) }}</dd>
          </div>
        </dl>
      </template>
    </template>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
}

.hint {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.warn {
  color: #b45309;
  font-weight: 600;
}

.alert {
  color: var(--erp-status-error);
  font-weight: 600;
}

.totals {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 24px;
  margin: 14px 0 0;
  padding: 12px 16px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  font-size: 13px;
}

.totals dt {
  color: var(--erp-text-secondary);
}

.totals dd {
  margin: 2px 0 0;
  font-weight: 700;
  font-size: 14px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.ledger-card {
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  overflow: hidden;
}

.ledger-card-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--erp-border);
}

.ledger-partner-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.ledger-summary-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.table-scroll {
  overflow-x: auto;
}

.ledger-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 860px;
}

.ledger-table th,
.ledger-table td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--erp-border);
  text-align: left;
}

.ledger-table thead th {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--erp-text-secondary);
  background: rgba(0, 0, 0, 0.02);
}

.ledger-table tfoot td {
  font-weight: 700;
  background: rgba(0, 0, 0, 0.02);
  border-bottom: none;
}

.opening-row td {
  color: var(--erp-text-secondary);
  font-style: italic;
}

.num-col {
  text-align: right !important;
  font-variant-numeric: tabular-nums;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.muted {
  color: var(--erp-text-secondary);
  font-size: 12px;
}

.clickable {
  cursor: pointer;
}

.clickable:hover {
  background: rgba(0, 0, 0, 0.025);
}

.empty-box {
  padding: 32px;
  text-align: center;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  color: var(--erp-text-secondary);
}
</style>
