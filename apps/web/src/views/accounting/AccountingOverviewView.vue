<script setup lang="ts">
import { computed, onMounted } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { formatIdr } from '@/features/accounting/accounting.meta';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
// avoid-ai-design-ignore-file: K7 — (focus-visible styles for .wp-stat and .link live in styles/workspace-pages.css)

const nav = useAccountingNavigation();
const auth = useAuthStore();
const overview = useRequest(() => accountingApi.getOverview());
onMounted(() => overview.run());

/** title, icon, viewId, recordId of the tab a tile drills into */
type TileTab = [string, string, string, string?];
const tiles = computed<Array<{ label: string; value: string; hint: string; path: string; tab: TileTab; alert?: boolean }>>(() => {
  const d = overview.data.value;
  if (!d) return [];
  const reports = auth.hasPermission('accounting.reports.read');
  const reportTab: TileTab = reports ? ['Profit and Loss', 'mdi-chart-line', 'report-profit-loss'] : ['General Ledger', 'mdi-book-open-page-variant-outline', 'ledger'];
  return [
    { label: 'Bank & Cash', value: formatIdr(d.cashAndBank), hint: 'Balance of the bank and cash accounts today', path: '/accounting/bank', tab: ['Bank & Cash', 'mdi-bank-outline', 'bank'] },
    { label: 'Accounts receivable', value: formatIdr(d.receivable), hint: 'General Ledger balance of receivables', path: '/accounting/accounts', tab: ['Chart of Accounts', 'mdi-file-tree-outline', 'accounts'] },
    { label: 'Accounts payable', value: formatIdr(d.payable), hint: 'General Ledger balance of payables', path: '/accounting/accounts', tab: ['Chart of Accounts', 'mdi-file-tree-outline', 'accounts'] },
    { label: 'Income this month', value: formatIdr(d.monthIncome), hint: 'From posted journal entries', path: reports ? '/accounting/reports/profit-loss' : '/accounting/ledger', tab: reportTab },
    { label: 'Expenses this month', value: formatIdr(d.monthExpense), hint: 'From posted journal entries', path: reports ? '/accounting/reports/profit-loss' : '/accounting/ledger', tab: reportTab },
    { label: 'Draft journal entries', value: String(d.draftEntries), hint: 'Not yet in the General Ledger', path: '/accounting/entries?status=DRAFT', tab: ['Journal Entries', 'mdi-notebook-edit-outline', 'entries', 'status=DRAFT'] },
    { label: 'Unreconciled bank lines', value: String(d.unreconciledStatementLines), hint: 'To be reconciled', path: '/accounting/reconciliation', tab: ['Reconciliation', 'mdi-check-all', 'reconciliation'], alert: d.unreconciledStatementLines > 0 },
    { label: 'Bills to review', value: String(d.billsNeedingReview), hint: 'Drafts with matching differences', path: '/accounting/matching', tab: ['Bill Matching', 'mdi-compare-horizontal', 'matching'], alert: d.billsNeedingReview > 0 },
    { label: 'Locked periods', value: String(d.lockedPeriods), hint: 'Posting is rejected in these periods', path: '/accounting/periods', tab: ['Accounting Periods', 'mdi-calendar-lock-outline', 'periods'] },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Accounting Overview" subtitle="All figures come from posted journal items. This is not an audited or certified financial statement." />
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>
    <v-alert v-if="overview.data.value && !overview.data.value.ledgerBalanced" type="error" variant="tonal" density="compact" class="mb-4">
      The General Ledger debit and credit totals are not balanced. Stop posting and contact the system administrator.
    </v-alert>

    <div class="wp-stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 9" :key="n" class="wp-stat" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="wp-stat" @click="nav.open(tile.path, ...tile.tab)">
        <span class="wp-stat-value" :class="{ alert: tile.alert }">{{ tile.value }}</span>
        <span class="wp-stat-label">{{ tile.label }}</span>
        <span class="wp-stat-hint">{{ tile.hint }}</span>
      </button>
    </div>

    <section class="wp-card">
      <h2 class="wp-section-title">How it works</h2>
      <ul class="flow">
        <li><strong>Invoices, bills and payments</strong> are posted by Invoicing to the same General Ledger. Accounting does not keep a second ledger.</li>
        <li><strong>Journal entries</strong> are for adjustments, opening balances and corrections. The receivable, payable and down payment control accounts are filled only by documents.</li>
        <li><strong>Locked periods</strong> reject postings and reversals dated inside them, from any module.</li>
        <li><strong>Three-way matching</strong> compares the purchase order, the receipt and the vendor bill before the bill is posted.</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.flow {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 8px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.flow strong {
  color: var(--erp-text-primary);
}
</style>
