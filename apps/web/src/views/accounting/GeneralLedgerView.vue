<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AccountDto, JournalConfigDto, LedgerLineDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { downloadCsv } from '@/lib/csv';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { formatDate, formatIdr, todayIso, yearStartIso } from '@/features/accounting/accounting.meta';

const route = useRoute();
const nav = useAccountingNavigation();
const invoicingNav = useInvoicingNavigation();

const accounts = ref<AccountDto[]>([]);
const journals = ref<JournalConfigDto[]>([]);
const accountId = ref<string | null>((route.query.accountId as string) || null);
const journalId = ref<string | null>((route.query.journalId as string) || null);
const dateFrom = ref((route.query.dateFrom as string) || yearStartIso());
const dateTo = ref((route.query.dateTo as string) || todayIso());
const page = ref(1);
const limit = ref(50);

onMounted(async () => {
  const [a, j] = await Promise.all([accountingApi.getAccounts({ includeArchived: true }), accountingApi.getJournals()]);
  accounts.value = a;
  journals.value = j;
});

const ledger = useRequest(() =>
  accountingApi.getLedger({
    accountId: accountId.value!,
    journalId: journalId.value || undefined,
    dateFrom: dateFrom.value || undefined,
    dateTo: dateTo.value || undefined,
    page: page.value,
    limit: limit.value,
  }),
);
watch([accountId, journalId, dateFrom, dateTo], () => (page.value = 1));
watch(
  [accountId, journalId, dateFrom, dateTo, page, limit],
  () => {
    if (accountId.value) ledger.run();
  },
  { immediate: true },
);

// The initial filter comes from the URL (tab identity); later changes stay local so the tab is not re-keyed
const accountOptions = computed(() => accounts.value.map((a) => ({ value: a.id, title: `${a.code} ${a.name}${a.isActive ? '' : ' (archived)'}` })));
const journalOptions = computed(() => journals.value.map((j) => ({ value: j.id, title: `${j.code}, ${j.name}` })));

const columns: DataTableColumn[] = [
  { key: 'date', label: 'Date', width: '110px' },
  { key: 'entryNumber', label: 'Number', width: '160px' },
  { key: 'journalCode', label: 'Journal', width: '80px' },
  { key: 'label', label: 'Label' },
  { key: 'debit', label: 'Debit', width: '150px' },
  { key: 'credit', label: 'Credit', width: '150px' },
  { key: 'runningBalance', label: 'Balance', width: '160px' },
];

/** Exports the lines currently loaded (the selected page). */
function exportCsv() {
  const d = ledger.data.value;
  if (!d) return;
  downloadCsv(`general-ledger-${d.account.code}`, [
    ['Date', 'Number', 'Journal', 'Reference', 'Label', 'Partner', 'Debit', 'Credit', 'Balance'],
    ['', '', '', '', 'Opening balance', '', '', '', d.openingBalance],
    ...d.lines.items.map((l) => [l.date.slice(0, 10), l.entryNumber, l.journalCode, l.reference, l.label, l.partnerName, l.debit, l.credit, l.runningBalance]),
  ]);
}

function openSource(l: LedgerLineDto) {
  const { kind, id } = l.source;
  if (!id) return;
  if (kind === 'MANUAL') nav.openEntry({ id, entryNumber: l.entryNumber });
  else if (kind === 'INVOICE') invoicingNav.open(`/invoicing/invoices/${id}`, l.reference || l.entryNumber, 'mdi-receipt-text-outline', 'invoice', id);
  else if (kind === 'PAYMENT') invoicingNav.openPayment({ id, paymentNumber: l.reference || l.entryNumber });
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="General Ledger" subtitle="Movements per account from posted journal entries, with opening, running and closing balance. Click a line to open its source document." />

    <section class="wp-card mb-4" aria-label="General Ledger filters">
      <div class="wp-toolbar">
        <v-autocomplete v-model="accountId" :items="accountOptions" label="Account *" density="compact" variant="outlined" hide-details class="wp-grow" />
        <v-select v-model="journalId" :items="journalOptions" label="Journal" clearable density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateFrom" type="date" label="From" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateTo" type="date" label="To" density="compact" variant="outlined" hide-details />
        <v-btn variant="tonal" class="text-none" prepend-icon="mdi-download-outline" :disabled="!ledger.data.value" @click="exportCsv">Export CSV</v-btn>
      </div>
    </section>

    <EmptyState v-if="!accountId" icon="mdi-book-open-page-variant-outline" title="Select an account" description="Select an account to see its opening balance, period movements and closing balance." />
    <template v-else>
      <v-alert v-if="ledger.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ ledger.error.value }}</v-alert>

      <div v-if="ledger.data.value" class="wp-stat-strip summary mb-4">
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.openingBalance) }}</span><span class="wp-stat-label">Opening balance</span><span class="wp-stat-hint">{{ ledger.data.value.dateFrom ? `Before ${formatDate(ledger.data.value.dateFrom)}` : 'No start date' }}</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.periodDebit) }}</span><span class="wp-stat-label">Period debit</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.periodCredit) }}</span><span class="wp-stat-label">Period credit</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.closingBalance) }}</span><span class="wp-stat-label">Closing balance</span><span class="wp-stat-hint">As of {{ formatDate(ledger.data.value.dateTo) }}, debit − credit</span></div>
      </div>

      <DataTable
        :columns="columns"
        :rows="ledger.data.value?.lines.items ?? []"
        :loading="ledger.loading.value"
        :total="ledger.data.value?.lines.total ?? 0"
        :page="page"
        :limit="limit"
        empty-icon="mdi-book-open-page-variant-outline"
        empty-title="No movements"
        empty-description="No journal entries were posted to this account in the selected date range."
        @update:page="page = $event"
        @update:limit="limit = $event"
        @row-click="openSource"
      >
        <template #cell:date="{ item }">{{ formatDate(item.date) }}</template>
        <template #cell:entryNumber="{ item }"><span class="wp-code">{{ item.entryNumber }}</span></template>
        <template #cell:label="{ item }">
          {{ item.label || item.reference }}
          <span v-if="item.partnerName" class="wp-muted">, {{ item.partnerName }}</span>
        </template>
        <template #cell:debit="{ item }"><span class="wp-num">{{ Number(item.debit) ? formatIdr(item.debit) : '' }}</span></template>
        <template #cell:credit="{ item }"><span class="wp-num">{{ Number(item.credit) ? formatIdr(item.credit) : '' }}</span></template>
        <template #cell:runningBalance="{ item }"><span class="wp-num wp-strong">{{ formatIdr(item.runningBalance) }}</span></template>
      </DataTable>
    </template>
  </div>
</template>

<style scoped>
.summary .wp-stat {
  cursor: default;
}

.summary .wp-stat:hover {
  background: none;
}
</style>
