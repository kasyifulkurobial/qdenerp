<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { JournalConfigDto, ReconciliationCandidateDto, StatementLineDto, StatementLineStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { STATEMENT_STATUS_META, formatDate, formatIdr } from '@/features/accounting/accounting.meta';

const route = useRoute();

const journals = ref<JournalConfigDto[]>([]);
const journalId = ref<string | null>(null);
const filter = ref<'open' | StatementLineStatus>('open');
const page = ref(1);
const limit = ref(20);
const selected = ref<StatementLineDto | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);

const bankJournals = computed(() => journals.value.filter((j) => (j.type === 'BANK' || j.type === 'CASH') && j.isActive && j.defaultAccountId));
const journalOptions = computed(() => bankJournals.value.map((j) => ({ value: j.id, title: `${j.code}, ${j.name} (${j.defaultAccountCode})` })));

onMounted(async () => {
  journals.value = await accountingApi.getJournals();
  const lineId = route.query.line as string | undefined;
  if (lineId) {
    try {
      const line = await accountingApi.getStatementLine(lineId);
      journalId.value = line.journalId;
      select(line);
      return;
    } catch {
      // fall through to the default journal
    }
  }
  journalId.value = bankJournals.value.find((j) => j.type === 'BANK')?.id ?? bankJournals.value[0]?.id ?? null;
});

// "Open" = unreconciled and partial lines; the API filters one status at a time
const unreconciled = useRequest(() => accountingApi.getStatementLines({ journalId: journalId.value!, status: 'UNRECONCILED', page: page.value, limit: limit.value }));
const partial = useRequest(() => accountingApi.getStatementLines({ journalId: journalId.value!, status: 'PARTIAL', limit: 200 }));
const byStatus = useRequest(() => accountingApi.getStatementLines({ journalId: journalId.value!, status: filter.value as StatementLineStatus, page: page.value, limit: limit.value }));

async function loadLines() {
  if (!journalId.value) return;
  if (filter.value === 'open') await Promise.all([unreconciled.run(), partial.run()]);
  else await byStatus.run();
}
watch([journalId, filter], () => (page.value = 1));
watch([journalId, filter, page, limit], loadLines);

const rows = computed(() =>
  // Partially matched lines lead the first page; unreconciled lines are paged by the server
  filter.value === 'open'
    ? [...(page.value === 1 ? partial.data.value?.items ?? [] : []), ...(unreconciled.data.value?.items ?? [])]
    : byStatus.data.value?.items ?? [],
);
const total = computed(() =>
  filter.value === 'open' ? (unreconciled.data.value?.total ?? 0) + (partial.data.value?.items.length ?? 0) : byStatus.data.value?.total ?? 0,
);
const listLoading = computed(() => unreconciled.loading.value || partial.loading.value || byStatus.loading.value);
const listError = computed(() => unreconciled.error.value || partial.error.value || byStatus.error.value);

const filters: FilterOption[] = [
  { id: 'open', label: 'Perlu dicocokkan' },
  { id: 'RECONCILED', label: 'Sudah cocok' },
];
const lineColumns: DataTableColumn[] = [
  { key: 'transactionDate', label: 'Tanggal', width: '110px' },
  { key: 'description', label: 'Mutasi' },
  { key: 'remaining', label: 'Sisa', width: '150px' },
];

// Candidates for the selected statement line
const candidates = useRequest((id: string) => accountingApi.getCandidates(id));
const amounts = ref<Record<string, number | null>>({});
const remaining = computed(() => Number(selected.value?.remaining ?? 0));

function select(line: StatementLineDto) {
  selected.value = line;
  actionError.value = null;
  amounts.value = {};
  if (Number(line.remaining) > 0) candidates.run(line.id);
  else candidates.data.value = [];
}

watch(
  () => candidates.data.value,
  (list) => {
    // Default each match to the smaller of the two open amounts
    for (const c of list ?? []) amounts.value[c.entryLineId] = Math.min(remaining.value, Math.abs(Number(c.remaining)));
  },
);

const candidateColumns: DataTableColumn[] = [
  { key: 'date', label: 'Tanggal', width: '110px' },
  { key: 'entryNumber', label: 'Jurnal' },
  { key: 'remaining', label: 'Belum cocok', width: '150px' },
  { key: 'amount', label: 'Cocokkan', width: '170px' },
  { key: 'action', label: '', width: '110px' },
];

async function afterChange(line: StatementLineDto) {
  await loadLines();
  select(line);
}

async function match(c: ReconciliationCandidateDto) {
  const amount = amounts.value[c.entryLineId];
  if (!selected.value || !amount || amount <= 0) {
    actionError.value = 'Isi nominal pencocokan lebih dari 0';
    return;
  }
  busy.value = true;
  actionError.value = null;
  try {
    await afterChange(await accountingApi.match({ statementLineId: selected.value.id, entryLineId: c.entryLineId, amount }));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Gagal mencocokkan mutasi';
  } finally {
    busy.value = false;
  }
}

async function unmatch(matchId: string) {
  busy.value = true;
  actionError.value = null;
  try {
    await afterChange(await accountingApi.unmatch(matchId));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Gagal melepas pencocokan';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Rekonsiliasi Bank" subtitle="Cocokkan setiap baris rekening koran dengan jurnal yang diposting ke akun bank yang sama. Arah dan sisa nominal diperiksa ulang oleh server." />

    <div class="wp-toolbar mb-4">
      <v-select v-model="journalId" :items="journalOptions" label="Jurnal bank/kas" density="compact" variant="outlined" hide-details class="wp-grow" />
      <FilterToolbar v-model="filter" :options="filters" />
    </div>
    <v-alert v-if="listError" type="error" variant="tonal" density="compact" class="mb-4">{{ listError }}</v-alert>

    <div class="workspace">
      <section aria-label="Mutasi bank">
        <DataTable
          :columns="lineColumns"
          :rows="rows"
          :loading="listLoading"
          :total="total"
          :page="page"
          :limit="limit"
          empty-icon="mdi-check-all"
          :empty-title="filter === 'open' ? 'Semua mutasi sudah cocok' : 'Belum ada mutasi yang cocok'"
          empty-description="Mutasi baru dicatat di halaman Mutasi Bank & Kas."
          @update:page="page = $event"
          @update:limit="limit = $event"
          @row-click="select"
        >
          <template #cell:transactionDate="{ item }">{{ formatDate(item.transactionDate) }}</template>
          <template #cell:description="{ item }">
            <span :class="{ 'wp-strong': selected?.id === item.id }">{{ item.description }}</span>
            <div class="wp-muted">
              <span :class="{ 'wp-negative': Number(item.amount) < 0 }">{{ Number(item.amount) > 0 ? 'Masuk' : 'Keluar' }} {{ formatIdr(Math.abs(Number(item.amount))) }}</span>
              <span v-if="item.reference">, {{ item.reference }}</span>
            </div>
          </template>
          <template #cell:remaining="{ item }">
            <span v-if="Number(item.remaining)" class="wp-num">{{ formatIdr(item.remaining) }}</span>
            <ToneChip v-else :tone="STATEMENT_STATUS_META[item.status as StatementLineStatus]" />
          </template>
        </DataTable>
      </section>

      <section class="wp-card" aria-label="Pencocokan">
        <EmptyState v-if="!selected" icon="mdi-gesture-tap" title="Pilih mutasi" description="Pilih baris rekening koran di sebelah kiri untuk melihat jurnal yang dapat dicocokkan." />
        <template v-else>
          <div class="selected-head">
            <div>
              <h2 class="wp-section-title mb-1">{{ selected.description }}</h2>
              <p class="wp-hint">{{ formatDate(selected.transactionDate) }}, {{ Number(selected.amount) > 0 ? 'Uang masuk' : 'Uang keluar' }} {{ formatIdr(Math.abs(Number(selected.amount))) }}, sisa {{ formatIdr(selected.remaining) }}</p>
            </div>
            <ToneChip :tone="STATEMENT_STATUS_META[selected.status]" />
          </div>

          <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="my-3" closable @click:close="actionError = null">{{ actionError }}</v-alert>

          <template v-if="selected.matches.length">
            <h3 class="sub-title">Pencocokan</h3>
            <ul class="matches">
              <li v-for="m in selected.matches" :key="m.id" :class="{ reversed: m.status === 'REVERSED' }">
                <span class="wp-code">{{ m.entryNumber }}</span>
                <span class="wp-num">{{ formatIdr(m.amount) }}</span>
                <span class="wp-muted">{{ m.status === 'ACTIVE' ? formatDate(m.createdAt) : 'dilepas' }}</span>
                <v-btn v-if="m.status === 'ACTIVE'" size="small" variant="text" color="error" class="text-none" :disabled="busy" @click="unmatch(m.id)">Lepas</v-btn>
              </li>
            </ul>
          </template>

          <template v-if="Number(selected.remaining) > 0">
            <h3 class="sub-title">Jurnal kandidat</h3>
            <DataTable
              :columns="candidateColumns"
              :rows="candidates.data.value ?? []"
              :loading="candidates.loading.value"
              hide-pagination
              :clickable-rows="false"
              empty-icon="mdi-book-search-outline"
              empty-title="Tidak ada jurnal kandidat"
              empty-description="Belum ada jurnal diposting ke akun bank ini dengan arah yang sama. Catat pembayaran atau jurnal manual terlebih dahulu."
            >
              <template #cell:date="{ item }">{{ formatDate(item.date) }}</template>
              <template #cell:entryNumber="{ item }">
                <span class="wp-code">{{ item.entryNumber }}</span>
                <span v-if="item.isExactMatch" class="exact">nominal sama</span>
                <div class="wp-muted">{{ item.label || item.reference }}<span v-if="item.partnerName">, {{ item.partnerName }}</span></div>
              </template>
              <template #cell:remaining="{ item }"><span class="wp-num">{{ formatIdr(Math.abs(Number(item.remaining))) }}</span></template>
              <template #cell:amount="{ item }">
                <v-text-field v-model.number="amounts[item.entryLineId]" type="number" min="0" step="0.01" density="compact" variant="outlined" hide-details aria-label="Nominal dicocokkan" class="num-input" />
              </template>
              <template #cell:action="{ item }">
                <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="busy" @click="match(item)">Cocokkan</v-btn>
              </template>
            </DataTable>
          </template>
          <p v-else class="wp-hint mt-3">Mutasi ini sudah cocok seluruhnya. Lepas pencocokan untuk mengoreksi.</p>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: minmax(320px, 2fr) minmax(360px, 3fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 960px) {
  .workspace {
    grid-template-columns: 1fr;
  }
}

.selected-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.sub-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  margin: 16px 0 8px;
}

.matches {
  list-style: none;
  margin: 0;
  padding: 0;
}

.matches li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 0;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
}

.matches li.reversed {
  color: var(--erp-text-muted);
  text-decoration: line-through;
}

.exact {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--erp-status-success);
  background-color: var(--erp-status-success-bg);
  padding: 2px 6px;
  border-radius: var(--erp-radius-sm);
}

.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}
</style>
