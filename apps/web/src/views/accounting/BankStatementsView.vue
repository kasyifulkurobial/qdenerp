<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { JournalConfigDto, StatementLineDto, StatementLineStatus } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { STATEMENT_STATUS_META, formatDate, formatIdr, todayIso } from '@/features/accounting/accounting.meta';

interface DraftLine {
  key: number;
  transactionDate: string;
  description: string;
  reference: string;
  externalId: string;
  amount: number | null;
}

const auth = useAuthStore();
const nav = useAccountingNavigation();
const canReconcile = computed(() => auth.hasPermission('accounting.reconcile'));

const journals = ref<JournalConfigDto[]>([]);
const journalId = ref<string | null>(null);
const filter = ref<'all' | StatementLineStatus>('all');
const page = ref(1);
const limit = ref(20);

const bankJournals = computed(() => journals.value.filter((j) => (j.type === 'BANK' || j.type === 'CASH') && j.isActive && j.defaultAccountId));
const journalOptions = computed(() => bankJournals.value.map((j) => ({ value: j.id, title: `${j.code}, ${j.name} (${j.defaultAccountCode})` })));

onMounted(async () => {
  journals.value = await accountingApi.getJournals();
  journalId.value = bankJournals.value.find((j) => j.type === 'BANK')?.id ?? bankJournals.value[0]?.id ?? null;
});

const list = useRequest(() =>
  accountingApi.getStatementLines({ journalId: journalId.value ?? undefined, status: filter.value === 'all' ? undefined : filter.value, page: page.value, limit: limit.value }),
);
watch([journalId, filter], () => (page.value = 1));
watch([journalId, filter, page, limit], () => journalId.value && list.run());

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  ...(Object.keys(STATEMENT_STATUS_META) as StatementLineStatus[]).map((s) => ({ id: s, label: STATEMENT_STATUS_META[s].label })),
];
const columns: DataTableColumn[] = [
  { key: 'transactionDate', label: 'Tanggal', width: '120px' },
  { key: 'description', label: 'Keterangan' },
  { key: 'reference', label: 'Referensi', width: '160px' },
  { key: 'amount', label: 'Nominal', width: '160px' },
  { key: 'remaining', label: 'Belum cocok', width: '160px' },
  { key: 'status', label: 'Status', width: '130px' },
  { key: 'actions', label: '', width: '56px' },
];

// Manual statement entry (no bank connection; amounts are what the bank statement shows)
let nextKey = 2;
const blank = (key: number): DraftLine => ({ key, transactionDate: todayIso(), description: '', reference: '', externalId: '', amount: null });
const drafts = ref<DraftLine[]>([blank(1)]);
const saving = ref(false);
const formError = ref<string | null>(null);
const notice = ref<string | null>(null);

async function saveLines() {
  formError.value = notice.value = null;
  if (!journalId.value) return;
  const bad = drafts.value.find((d) => !d.transactionDate || d.description.trim().length < 2 || !d.amount);
  if (bad) {
    formError.value = 'Setiap baris memerlukan tanggal, keterangan (min. 2 karakter), dan nominal selain nol.';
    return;
  }
  saving.value = true;
  try {
    const res = await accountingApi.createStatementLines({
      journalId: journalId.value,
      lines: drafts.value.map((d) => ({
        transactionDate: d.transactionDate,
        description: d.description.trim(),
        reference: d.reference.trim() || null,
        externalId: d.externalId.trim() || null,
        amount: d.amount!,
      })),
    });
    notice.value = `${res.created.length} baris mutasi dicatat.${res.possibleDuplicates.length ? ` Perhatian: ${res.possibleDuplicates.length} baris mirip dengan mutasi yang sudah ada (tanggal, nominal, dan keterangan sama). Periksa sebelum merekonsiliasi.` : ''}`;
    drafts.value = [blank(nextKey++)];
    await list.run();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Gagal mencatat mutasi bank';
  } finally {
    saving.value = false;
  }
}

const toDelete = ref<StatementLineDto | null>(null);
const deleting = ref(false);
async function confirmDelete() {
  if (!toDelete.value) return;
  deleting.value = true;
  formError.value = null;
  try {
    await accountingApi.deleteStatementLine(toDelete.value.id);
    await list.run();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Gagal menghapus mutasi';
  } finally {
    deleting.value = false;
    toDelete.value = null;
  }
}

function openReconcile(row: StatementLineDto) {
  if (!canReconcile.value) return;
  nav.open(`/accounting/reconciliation?line=${row.id}`, 'Rekonsiliasi', 'mdi-check-all', 'reconciliation', `line=${row.id}`);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Mutasi Bank & Kas" subtitle="Salin baris rekening koran secara manual. Nominal positif = uang masuk, negatif = uang keluar. Tidak ada koneksi atau kredensial bank yang disimpan.">
      <template #actions>
        <v-btn v-if="canReconcile" color="primary" elevation="0" class="text-none" prepend-icon="mdi-check-all" @click="nav.open('/accounting/reconciliation', 'Rekonsiliasi', 'mdi-check-all', 'reconciliation')">Rekonsiliasi</v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-4">
      <v-select v-model="journalId" :items="journalOptions" label="Jurnal bank/kas" density="compact" variant="outlined" hide-details class="wp-grow" />
    </div>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <v-alert v-if="formError || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="formError = null">{{ formError || list.error.value }}</v-alert>
    <v-alert v-if="journals.length && !bankJournals.length" type="info" variant="tonal" density="compact" class="mb-4">Belum ada jurnal bank/kas aktif dengan akun default. Atur di Konfigurasi.</v-alert>

    <section v-if="canReconcile && journalId" class="wp-card mb-4" aria-label="Catat mutasi">
      <h2 class="wp-section-title">Catat mutasi</h2>
      <div class="wp-table-scroll">
        <table class="wp-table editor">
          <thead>
            <tr><th style="width: 160px">Tanggal *</th><th>Keterangan *</th><th style="width: 150px">Referensi</th><th style="width: 150px">ID baris bank</th><th class="wp-num" style="width: 170px">Nominal * (±)</th><th style="width: 48px" /></tr>
          </thead>
          <tbody>
            <tr v-for="d in drafts" :key="d.key">
              <td><v-text-field v-model="d.transactionDate" type="date" density="compact" variant="outlined" hide-details aria-label="Tanggal" /></td>
              <td><v-text-field v-model="d.description" density="compact" variant="outlined" hide-details aria-label="Keterangan" maxlength="255" /></td>
              <td><v-text-field v-model="d.reference" density="compact" variant="outlined" hide-details aria-label="Referensi" maxlength="100" /></td>
              <td><v-text-field v-model="d.externalId" density="compact" variant="outlined" hide-details aria-label="ID baris bank" maxlength="100" title="Opsional. Jika diisi, baris dengan ID sama ditolak sebagai duplikat." /></td>
              <td><v-text-field v-model.number="d.amount" type="number" step="0.01" density="compact" variant="outlined" hide-details aria-label="Nominal" class="num-input" /></td>
              <td><v-btn icon="mdi-close" size="small" variant="text" :disabled="drafts.length <= 1" aria-label="Hapus baris" @click="drafts = drafts.filter((x) => x.key !== d.key)" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="wp-toolbar mt-3">
        <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-plus" @click="drafts.push(blank(nextKey++))">Tambah baris</v-btn>
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="saveLines">Simpan mutasi</v-btn>
      </div>
    </section>

    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :clickable-rows="canReconcile"
      empty-icon="mdi-bank-outline"
      empty-title="Belum ada mutasi"
      empty-description="Catat baris rekening koran di atas, lalu cocokkan dengan jurnal di halaman Rekonsiliasi."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openReconcile"
    >
      <template #cell:transactionDate="{ item }">{{ formatDate(item.transactionDate) }}</template>
      <template #cell:description="{ item }">{{ item.description }}<span v-if="item.externalId" class="wp-muted">, ID {{ item.externalId }}</span></template>
      <template #cell:reference="{ item }"><span class="wp-muted">{{ item.reference || '—' }}</span></template>
      <template #cell:amount="{ item }"><span class="wp-num" :class="{ 'wp-negative': Number(item.amount) < 0 }">{{ formatIdr(item.amount) }}</span></template>
      <template #cell:remaining="{ item }"><span class="wp-num">{{ Number(item.remaining) ? formatIdr(item.remaining) : '—' }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="STATEMENT_STATUS_META[item.status as StatementLineStatus]" /></template>
      <template #cell:actions="{ item }">
        <v-btn v-if="canReconcile && item.matches.length === 0" icon="mdi-delete-outline" size="small" variant="text" aria-label="Hapus mutasi" @click.stop="toDelete = item" />
      </template>
    </DataTable>

    <ConfirmDialog
      :model-value="toDelete !== null"
      title="Hapus mutasi?"
      :message="toDelete ? `Baris ${toDelete.description} (${formatIdr(toDelete.amount)}) belum pernah dicocokkan dan akan dihapus.` : ''"
      confirm-text="Hapus"
      color="error"
      icon="mdi-delete-outline"
      :loading="deleting"
      @update:model-value="(v: boolean) => !v && (toDelete = null)"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.editor {
  min-width: 860px;
}

.editor td {
  padding: 6px 8px;
}

.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}
</style>
