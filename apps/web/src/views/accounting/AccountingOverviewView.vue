<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { formatIdr } from '@/features/accounting/accounting.meta';
// avoid-ai-design-ignore-file: K7 — (focus-visible styles for .wp-stat and .link live in styles/workspace-pages.css)

const router = useRouter();
const auth = useAuthStore();
const overview = useRequest(() => accountingApi.getOverview());
onMounted(() => overview.run());

const tiles = computed(() => {
  const d = overview.data.value;
  if (!d) return [];
  const reports = auth.hasPermission('accounting.reports.read');
  return [
    { label: 'Kas & bank', value: formatIdr(d.cashAndBank), hint: 'Saldo akun kas dan bank hari ini', path: '/accounting/bank' },
    { label: 'Piutang usaha', value: formatIdr(d.receivable), hint: 'Saldo buku besar piutang', path: '/accounting/accounts' },
    { label: 'Utang usaha', value: formatIdr(d.payable), hint: 'Saldo buku besar utang', path: '/accounting/accounts' },
    { label: 'Pendapatan bulan ini', value: formatIdr(d.monthIncome), hint: 'Dari jurnal yang diposting', path: reports ? '/accounting/reports/profit-loss' : '/accounting/ledger' },
    { label: 'Beban bulan ini', value: formatIdr(d.monthExpense), hint: 'Dari jurnal yang diposting', path: reports ? '/accounting/reports/profit-loss' : '/accounting/ledger' },
    { label: 'Draf jurnal', value: String(d.draftEntries), hint: 'Belum berdampak ke buku besar', path: '/accounting/entries?status=DRAFT' },
    { label: 'Mutasi bank belum cocok', value: String(d.unreconciledStatementLines), hint: 'Perlu direkonsiliasi', path: '/accounting/reconciliation', alert: d.unreconciledStatementLines > 0 },
    { label: 'Tagihan perlu ditinjau', value: String(d.billsNeedingReview), hint: 'Draf dengan selisih pencocokan', path: '/accounting/matching', alert: d.billsNeedingReview > 0 },
    { label: 'Periode terkunci', value: String(d.lockedPeriods), hint: 'Posting ditolak pada periode ini', path: '/accounting/periods' },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Ringkasan Akuntansi" subtitle="Semua angka dihitung dari baris jurnal yang diposting. Laporan ini bukan laporan keuangan yang diaudit atau tersertifikasi." />
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>
    <v-alert v-if="overview.data.value && !overview.data.value.ledgerBalanced" type="error" variant="tonal" density="compact" class="mb-4">
      Total debit dan kredit buku besar tidak seimbang. Hentikan posting dan hubungi administrator sistem.
    </v-alert>

    <div class="wp-stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 9" :key="n" class="wp-stat" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="wp-stat" @click="router.push(tile.path)">
        <span class="wp-stat-value" :class="{ alert: tile.alert }">{{ tile.value }}</span>
        <span class="wp-stat-label">{{ tile.label }}</span>
        <span class="wp-stat-hint">{{ tile.hint }}</span>
      </button>
    </div>

    <section class="wp-card">
      <h2 class="wp-section-title">Alur kerja</h2>
      <ul class="flow">
        <li><strong>Faktur, tagihan, dan pembayaran</strong> diposting oleh modul Invoicing ke buku besar yang sama. Akuntansi tidak membuat buku besar kedua.</li>
        <li><strong>Jurnal manual</strong> untuk penyesuaian, saldo awal, dan koreksi. Akun kontrol piutang, utang, dan uang muka hanya diisi oleh dokumen.</li>
        <li><strong>Periode terkunci</strong> menolak posting dan pembalikan bertanggal di dalamnya, dari modul mana pun.</li>
        <li><strong>Pencocokan tiga arah</strong> membandingkan PO, penerimaan barang, dan tagihan vendor sebelum tagihan diposting.</li>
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
