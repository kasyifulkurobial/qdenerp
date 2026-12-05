<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { JournalConfigDto, ReconcileModelDto, ReconciliationCandidateDto, StatementLineDto, StatementLineStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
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

const autoNotice = ref<string | null>(null);
async function autoMatch() {
  if (!journalId.value) return;
  busy.value = true;
  actionError.value = null;
  autoNotice.value = null;
  try {
    const r = await accountingApi.autoMatch(journalId.value);
    autoNotice.value = `${r.matched} of ${r.checked} statement lines matched by themselves${r.ambiguous ? `, ${r.ambiguous} have several candidates` : ''}${r.notFound ? `, ${r.notFound} have none` : ''}.`;
    await loadLines();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The automatic matching failed';
  } finally {
    busy.value = false;
  }
}

const models = ref<ReconcileModelDto[]>([]);
// The models of the journal of the selected line (a model can be tied to one journal)
const lineModels = computed(() => models.value.filter((m) => m.isActive && (!m.journalId || m.journalId === selected.value?.journalId)));
async function applyModel(m: ReconcileModelDto) {
  if (!selected.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    await afterChange(await accountingApi.applyReconcileModel(selected.value.id, m.id));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The model could not be applied';
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  journals.value = await accountingApi.getJournals();
  accountingApi.getReconcileModels().then((list) => (models.value = list)).catch(() => (models.value = []));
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
  { id: 'open', label: 'To reconcile' },
  { id: 'RECONCILED', label: 'Reconciled' },
];
const lineColumns: DataTableColumn[] = [
  { key: 'transactionDate', label: 'Date', width: '110px' },
  { key: 'description', label: 'Statement line' },
  { key: 'remaining', label: 'Remaining', width: '150px' },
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
  { key: 'date', label: 'Date', width: '110px' },
  { key: 'entryNumber', label: 'Journal entry' },
  { key: 'remaining', label: 'Unmatched', width: '150px' },
  { key: 'amount', label: 'Match amount', width: '170px' },
  { key: 'action', label: '', width: '110px' },
];

async function afterChange(line: StatementLineDto) {
  await loadLines();
  select(line);
}

async function match(c: ReconciliationCandidateDto) {
  const amount = amounts.value[c.entryLineId];
  if (!selected.value || !amount || amount <= 0) {
    actionError.value = 'Enter a match amount greater than 0';
    return;
  }
  busy.value = true;
  actionError.value = null;
  try {
    await afterChange(await accountingApi.match({ statementLineId: selected.value.id, entryLineId: c.entryLineId, amount }));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The statement line could not be matched';
  } finally {
    busy.value = false;
  }
}

const unmatchId = ref<string | null>(null);
const unmatchOpen = computed({ get: () => unmatchId.value !== null, set: (v: boolean) => !v && (unmatchId.value = null) });

async function unmatch(matchId: string) {
  unmatchId.value = null;
  busy.value = true;
  actionError.value = null;
  try {
    await afterChange(await accountingApi.unmatch(matchId));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The match could not be removed';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Reconciliation" subtitle="Match each bank statement line with journal items posted to the same bank account. The server re-checks direction and remaining amounts." />

    <div class="wp-toolbar mb-4">
      <v-select v-model="journalId" :items="journalOptions" label="Bank or cash journal" density="compact" variant="outlined" hide-details class="wp-grow" />
      <v-btn variant="tonal" color="primary" class="text-none" prepend-icon="mdi-auto-fix" :loading="busy" :disabled="!journalId" @click="autoMatch">Auto-match</v-btn>
      <FilterToolbar v-model="filter" :options="filters" />
    </div>
    <v-alert v-if="autoNotice" type="info" variant="tonal" density="compact" class="mb-4" closable @click:close="autoNotice = null">{{ autoNotice }}</v-alert>
    <v-alert v-if="listError" type="error" variant="tonal" density="compact" class="mb-4">{{ listError }}</v-alert>

    <div class="workspace">
      <section aria-label="Bank statement lines">
        <DataTable
          :columns="lineColumns"
          :rows="rows"
          :loading="listLoading"
          :total="total"
          :page="page"
          :limit="limit"
          empty-icon="mdi-check-all"
          :empty-title="filter === 'open' ? 'All statement lines are reconciled' : 'No reconciled statement lines yet'"
          empty-description="New statement lines are recorded in Bank & Cash."
          @update:page="page = $event"
          @update:limit="limit = $event"
          @row-click="select"
        >
          <template #cell:transactionDate="{ item }">{{ formatDate(item.transactionDate) }}</template>
          <template #cell:description="{ item }">
            <span :class="{ 'wp-strong': selected?.id === item.id }">{{ item.description }}</span>
            <div class="wp-muted">
              <span :class="{ 'wp-negative': Number(item.amount) < 0 }">{{ Number(item.amount) > 0 ? 'In' : 'Out' }} {{ formatIdr(Math.abs(Number(item.amount))) }}</span>
              <span v-if="item.reference">, {{ item.reference }}</span>
            </div>
          </template>
          <template #cell:remaining="{ item }">
            <span v-if="Number(item.remaining)" class="wp-num">{{ formatIdr(item.remaining) }}</span>
            <ToneChip v-else :tone="STATEMENT_STATUS_META[item.status as StatementLineStatus]" />
          </template>
        </DataTable>
      </section>

      <section class="wp-card" aria-label="Matching">
        <EmptyState v-if="!selected" icon="mdi-gesture-tap" title="Select a statement line" description="Select a bank statement line on the left to see the journal items it can be matched with." />
        <template v-else>
          <div class="selected-head">
            <div>
              <h2 class="wp-section-title mb-1">{{ selected.description }}</h2>
              <p class="wp-hint">{{ formatDate(selected.transactionDate) }}, {{ Number(selected.amount) > 0 ? 'Money in' : 'Money out' }} {{ formatIdr(Math.abs(Number(selected.amount))) }}, remaining {{ formatIdr(selected.remaining) }}</p>
            </div>
            <ToneChip :tone="STATEMENT_STATUS_META[selected.status]" />
          </div>

          <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="my-3" closable @click:close="actionError = null">{{ actionError }}</v-alert>

          <template v-if="selected.matches.length">
            <h3 class="sub-title">Matches</h3>
            <ul class="matches">
              <li v-for="m in selected.matches" :key="m.id" :class="{ reversed: m.status === 'REVERSED' }">
                <span class="wp-code">{{ m.entryNumber }}</span>
                <span class="wp-num">{{ formatIdr(m.amount) }}</span>
                <span class="wp-muted">{{ m.status === 'ACTIVE' ? formatDate(m.createdAt) : 'removed' }}</span>
                <v-btn v-if="m.status === 'ACTIVE'" size="small" variant="text" color="error" class="text-none" :disabled="busy" @click="unmatchId = m.id">Unmatch</v-btn>
              </li>
            </ul>
          </template>

          <template v-if="Number(selected.remaining) > 0">
            <template v-if="lineModels.length">
              <h3 class="sub-title">Settle with a model</h3>
              <p class="wp-hint mb-2">For what no document explains: the entry is posted and the line reconciled in one step.</p>
              <div class="model-buttons">
                <v-btn v-for="m in lineModels" :key="m.id" size="small" variant="tonal" color="primary" class="text-none" prepend-icon="mdi-bank-transfer" :disabled="busy" @click="applyModel(m)">
                  {{ m.name }}
                </v-btn>
              </div>
            </template>
            <h3 class="sub-title">Candidate journal items</h3>
            <DataTable
              :columns="candidateColumns"
              :rows="candidates.data.value ?? []"
              :loading="candidates.loading.value"
              hide-pagination
              :clickable-rows="false"
              empty-icon="mdi-book-search-outline"
              empty-title="No candidate journal items"
              empty-description="No journal items in the same direction are posted to this bank account. Record a payment or a journal entry first."
            >
              <template #cell:date="{ item }">{{ formatDate(item.date) }}</template>
              <template #cell:entryNumber="{ item }">
                <span class="wp-code">{{ item.entryNumber }}</span>
                <span v-if="item.isExactMatch" class="exact">same amount</span>
                <div class="wp-muted">{{ item.label || item.reference }}<span v-if="item.partnerName">, {{ item.partnerName }}</span></div>
              </template>
              <template #cell:remaining="{ item }"><span class="wp-num">{{ formatIdr(Math.abs(Number(item.remaining))) }}</span></template>
              <template #cell:amount="{ item }">
                <v-text-field v-model.number="amounts[item.entryLineId]" type="number" min="0" step="0.01" density="compact" variant="outlined" hide-details aria-label="Amount to match" class="num-input" />
              </template>
              <template #cell:action="{ item }">
                <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="busy" @click="match(item)">Match</v-btn>
              </template>
            </DataTable>
          </template>
          <p v-else class="wp-hint mt-3">This statement line is fully reconciled. Unmatch it to make a correction.</p>
        </template>
      </section>
    </div>

    <ConfirmDialog
      v-model="unmatchOpen"
      title="Remove this match?"
      message="The statement line and the journal item become unreconciled again."
      confirm-text="Unmatch"
      cancel-text="Back"
      color="error"
      icon="mdi-link-variant-off"
      :loading="busy"
      @confirm="unmatchId && unmatch(unmatchId)"
    />
  </div>
</template>

<style scoped>
.model-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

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
