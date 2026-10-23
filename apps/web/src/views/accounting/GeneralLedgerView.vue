<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AccountDto, JournalConfigDto, LedgerLineDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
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
const accountOptions = computed(() => accounts.value.map((a) => ({ value: a.id, title: `${a.code} ${a.name}${a.isActive ? '' : ' (diarsipkan)'}` })));
const journalOptions = computed(() => journals.value.map((j) => ({ value: j.id, title: `${j.code}, ${j.name}` })));

const columns: DataTableColumn[] = [
  { key: 'date', label: 'Tanggal', width: '110px' },
  { key: 'entryNumber', label: 'Nomor', width: '160px' },
  { key: 'journalCode', label: 'Jurnal', width: '80px' },
  { key: 'label', label: 'Keterangan' },
  { key: 'debit', label: 'Debit', width: '150px' },
  { key: 'credit', label: 'Kredit', width: '150px' },
  { key: 'runningBalance', label: 'Saldo', width: '160px' },
];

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
    <PageHeader title="Buku Besar" subtitle="Mutasi per akun dari jurnal yang diposting, dengan saldo awal, saldo berjalan, dan saldo akhir. Klik baris untuk membuka dokumen sumber." />

    <section class="wp-card mb-4" aria-label="Filter buku besar">
      <div class="wp-toolbar">
        <v-autocomplete v-model="accountId" :items="accountOptions" label="Akun *" density="compact" variant="outlined" hide-details class="wp-grow" />
        <v-select v-model="journalId" :items="journalOptions" label="Jurnal" clearable density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateFrom" type="date" label="Dari" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="dateTo" type="date" label="Sampai" density="compact" variant="outlined" hide-details />
      </div>
    </section>

    <EmptyState v-if="!accountId" icon="mdi-book-open-page-variant-outline" title="Pilih akun" description="Pilih akun untuk melihat saldo awal, mutasi periode, dan saldo akhirnya." />
    <template v-else>
      <v-alert v-if="ledger.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ ledger.error.value }}</v-alert>

      <div v-if="ledger.data.value" class="wp-stat-strip summary mb-4">
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.openingBalance) }}</span><span class="wp-stat-label">Saldo awal</span><span class="wp-stat-hint">{{ ledger.data.value.dateFrom ? `Sebelum ${formatDate(ledger.data.value.dateFrom)}` : 'Tanpa batas awal' }}</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.periodDebit) }}</span><span class="wp-stat-label">Debit periode</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.periodCredit) }}</span><span class="wp-stat-label">Kredit periode</span></div>
        <div class="wp-stat"><span class="wp-stat-value">{{ formatIdr(ledger.data.value.closingBalance) }}</span><span class="wp-stat-label">Saldo akhir</span><span class="wp-stat-hint">Per {{ formatDate(ledger.data.value.dateTo) }}, debit − kredit</span></div>
      </div>

      <DataTable
        :columns="columns"
        :rows="ledger.data.value?.lines.items ?? []"
        :loading="ledger.loading.value"
        :total="ledger.data.value?.lines.total ?? 0"
        :page="page"
        :limit="limit"
        empty-icon="mdi-book-open-page-variant-outline"
        empty-title="Tidak ada mutasi"
        empty-description="Tidak ada jurnal yang diposting ke akun ini pada rentang tanggal terpilih."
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
