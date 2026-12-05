<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { DunningLevelDto, FollowUpLogDto, FollowUpPartnerDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { analyticApiService } from '@/features/accounting/api/analytic.service';
import { useAuthStore } from '@/stores/auth';

type Tab = 'customers' | 'levels' | 'history';

const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('accounting.followups.manage'));

const tab = ref<Tab>('customers');
const tabs: FilterOption[] = [
  { id: 'customers', label: 'Overdue customers' },
  { id: 'levels', label: 'Levels' },
  { id: 'history', label: 'History' },
];

const rows = ref<FollowUpPartnerDto[]>([]);
const levels = ref<DunningLevelDto[]>([]);
const history = ref<FollowUpLogDto[]>([]);
const search = ref('');
const loading = ref(true);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const expanded = ref<string | null>(null);
const busy = ref<string | null>(null);

const columns: DataTableColumn[] = [
  { key: 'partnerName', label: 'Customer' },
  { key: 'invoiceCount', label: 'Invoices', width: '100px' },
  { key: 'overdueAmount', label: 'Overdue', width: '160px' },
  { key: 'oldestDaysOverdue', label: 'Oldest', width: '110px' },
  { key: 'suggestedLevel', label: 'Level', width: '150px' },
  { key: 'lastReminder', label: 'Last reminder', width: '200px' },
];
const historyColumns: DataTableColumn[] = [
  { key: 'sentAt', label: 'Date', width: '170px' },
  { key: 'partnerName', label: 'Customer' },
  { key: 'levelName', label: 'Level', width: '140px' },
  { key: 'overdueAmount', label: 'Overdue', width: '160px' },
  { key: 'channel', label: 'Sent by', width: '120px' },
];

const PLACEHOLDERS = ['partner', 'company', 'amount', 'invoices'].map((k) => '{' + '{' + k + '}' + '}').join(', ');

const fmt = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });

async function load() {
  loading.value = true;
  error.value = null;
  try {
    [rows.value, levels.value, history.value] = await Promise.all([analyticApiService.followUps(search.value.trim() || undefined), analyticApiService.levels(), analyticApiService.followUpLog()]);
  } catch (e: any) {
    error.value = e?.message || 'The follow-ups could not be loaded.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);

// Sending is confirmed first: the customer receives an email
const pending = ref<{ row: FollowUpPartnerDto; recordOnly: boolean } | null>(null);
// Level chosen per customer (defaults to the suggested one) and the "send again" override for a level sent in the last 7 days
const levelPick = ref<Record<string, string>>({});
const sendAgain = ref<Record<string, boolean>>({});
const activeLevels = computed(() => levels.value.filter((l) => l.isActive).map((l) => ({ value: l.id, title: l.name })));
const chosenLevelId = (row: FollowUpPartnerDto) => levelPick.value[row.partnerId] ?? row.suggestedLevel?.id ?? null;
const chosenLevelName = (row: FollowUpPartnerDto) => levels.value.find((l) => l.id === chosenLevelId(row))?.name ?? row.suggestedLevel?.name ?? '';
const confirmOpen = computed({ get: () => pending.value !== null, set: (v: boolean) => !v && (pending.value = null) });

async function runSend() {
  if (!pending.value) return;
  const { row, recordOnly } = pending.value;
  busy.value = row.partnerId;
  error.value = null;
  notice.value = null;
  try {
    const log = await analyticApiService.sendFollowUp(row.partnerId, {
      recordOnly,
      levelId: chosenLevelId(row) ?? undefined,
      sendAgain: sendAgain.value[row.partnerId] || undefined,
    });
    notice.value = recordOnly ? `Reminder "${log.levelName}" recorded for ${row.partnerName}.` : `Reminder "${log.levelName}" sent to ${log.recipientEmail}.`;
    pending.value = null;
    await load();
  } catch (e: any) {
    error.value = e?.message || 'The reminder could not be sent.';
    pending.value = null;
  } finally {
    busy.value = null;
  }
}

function printLetter(row: FollowUpPartnerDto) {
  window.open(analyticApiService.letterUrl(row.partnerId, chosenLevelId(row) ?? undefined), '_blank', 'noopener');
}

// Levels: edited in place, saved per level
const levelDraft = ref<Record<string, DunningLevelDto>>({});
function editableLevel(l: DunningLevelDto) {
  return (levelDraft.value[l.id] ??= { ...l });
}
const levelBusy = ref<string | null>(null);
async function saveLevel(l: DunningLevelDto) {
  const d = editableLevel(l);
  levelBusy.value = l.id;
  error.value = null;
  notice.value = null;
  try {
    await analyticApiService.updateLevel(l.id, { name: d.name, delayDays: Number(d.delayDays), subject: d.subject, body: d.body, isActive: d.isActive });
    delete levelDraft.value[l.id];
    notice.value = `Level "${d.name}" saved.`;
    await load();
  } catch (e: any) {
    error.value = e?.message || 'The level could not be saved.';
  } finally {
    levelBusy.value = null;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Follow-ups" subtitle="Customers with overdue invoices and the reminder each one has reached. Reminders are emailed in Indonesian and logged." />

    <FilterToolbar v-model="tab" :options="tabs" class="mb-4">
      <template v-if="tab === 'customers'" #append>
        <SearchField v-model="search" placeholder="Search customers…" @search="load" />
      </template>
    </FilterToolbar>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" density="compact" closable class="mb-4" @click:close="notice = null">{{ notice }}</v-alert>

    <template v-if="tab === 'customers'">
      <DataTable
        :rows="rows.map((r) => ({ ...r, id: r.partnerId }))"
        :columns="columns"
        :loading="loading"
        :total="rows.length"
        hide-pagination
        empty-icon="mdi-bell-check-outline"
        empty-title="No overdue customers"
        empty-description="Every posted customer invoice is paid or not yet due."
        @row-click="(r: any) => (expanded = expanded === r.partnerId ? null : r.partnerId)"
      >
        <template #cell:partnerName="{ item }">
          <span class="wp-strong">{{ item.partnerName }}</span>
          <span class="wp-muted sub">{{ item.email || 'No email address' }}</span>
          <div v-if="expanded === item.partnerId" class="inv-list" @click.stop>
            <div v-for="i in item.invoices" :key="i.id" class="inv-row">
              <span class="wp-code">{{ i.documentNumber }}</span>
              <span>{{ i.daysOverdue }} days overdue</span>
              <span class="wp-num">{{ fmt(i.amountDue) }}</span>
            </div>
            <div class="inv-actions">
              <v-select
                :model-value="chosenLevelId(item)"
                :items="activeLevels"
                label="Reminder level"
                density="compact"
                variant="outlined"
                hide-details
                class="level-pick"
                :disabled="activeLevels.length === 0"
                @update:model-value="(v: string) => (levelPick[item.partnerId] = v)"
              />
              <v-checkbox
                v-if="canManage"
                :model-value="sendAgain[item.partnerId] ?? false"
                label="Send again"
                density="compact"
                hide-details
                color="primary"
                @update:model-value="(v: boolean | null) => (sendAgain[item.partnerId] = Boolean(v))"
              />
              <template v-if="canManage">
                <v-btn
                  color="primary"
                  elevation="0"
                  size="small"
                  class="text-none"
                  prepend-icon="mdi-email-send-outline"
                  :disabled="!chosenLevelId(item) || !item.email"
                  :loading="busy === item.partnerId"
                  @click="pending = { row: item, recordOnly: false }"
                >
                  Send reminder
                </v-btn>
                <v-btn variant="tonal" size="small" class="text-none" prepend-icon="mdi-notebook-check-outline" :disabled="!chosenLevelId(item)" @click="pending = { row: item, recordOnly: true }">
                  Record without sending
                </v-btn>
              </template>
              <v-btn variant="text" size="small" class="text-none" prepend-icon="mdi-file-pdf-box" :disabled="!chosenLevelId(item)" @click="printLetter(item)">Print letter</v-btn>
              <span v-if="!chosenLevelId(item)" class="wp-muted">No level applies yet.</span>
              <span v-else-if="canManage && !item.email" class="wp-muted">Add an email address to the customer to send.</span>
            </div>
          </div>
        </template>
        <template #cell:overdueAmount="{ item }"><span class="wp-num wp-strong">{{ fmt(item.overdueAmount) }}</span></template>
        <template #cell:oldestDaysOverdue="{ item }">{{ item.oldestDaysOverdue }} days</template>
        <template #cell:suggestedLevel="{ item }">{{ item.suggestedLevel?.name ?? '—' }}</template>
        <template #cell:lastReminder="{ item }">
          <template v-if="item.lastReminder">{{ item.lastReminder.levelName }}, {{ fmtDate(item.lastReminder.sentAt) }}</template>
          <template v-else>—</template>
        </template>
      </DataTable>
    </template>

    <template v-else-if="tab === 'levels'">
      <p class="wp-muted mb-3">A customer reaches a level when the oldest unpaid invoice is that many days past due. Placeholders: {{ PLACEHOLDERS }}.</p>
      <section v-for="l in levels" :key="l.id" class="level-card">
        <div class="level-head">
          <span class="level-seq">Level {{ l.sequence }}</span>
          <v-checkbox :model-value="editableLevel(l).isActive" label="Active" density="compact" hide-details color="primary" :disabled="!canManage" @update:model-value="(v: boolean | null) => (editableLevel(l).isActive = Boolean(v))" />
        </div>
        <div class="level-grid">
          <v-text-field v-model="editableLevel(l).name" label="Name" density="comfortable" variant="outlined" hide-details :disabled="!canManage" />
          <v-text-field v-model.number="editableLevel(l).delayDays" type="number" min="0" label="Days after due date" density="comfortable" variant="outlined" hide-details :disabled="!canManage" />
        </div>
        <v-text-field v-model="editableLevel(l).subject" label="Email subject" density="comfortable" variant="outlined" hide-details class="mt-3" :disabled="!canManage" />
        <v-textarea v-model="editableLevel(l).body" label="Email text" rows="6" auto-grow density="comfortable" variant="outlined" hide-details class="mt-3" :disabled="!canManage" />
        <div v-if="canManage" class="mt-3">
          <v-btn color="primary" elevation="0" size="small" class="text-none" :loading="levelBusy === l.id" @click="saveLevel(l)">Save level</v-btn>
        </div>
      </section>
    </template>

    <DataTable
      v-else
      :rows="history"
      :columns="historyColumns"
      :loading="loading"
      :total="history.length"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-history"
      empty-title="No reminders yet"
      empty-description="Reminders you send or record appear here."
    >
      <template #cell:sentAt="{ item }">{{ fmtDate(item.sentAt) }}</template>
      <template #cell:overdueAmount="{ item }"><span class="wp-num">{{ fmt(item.overdueAmount) }}</span></template>
      <template #cell:channel="{ item }">{{ item.channel === 'EMAIL' ? 'Email' : 'Recorded' }}</template>
    </DataTable>

    <ConfirmDialog
      v-model="confirmOpen"
      :title="pending?.recordOnly ? 'Record this reminder?' : 'Send this reminder?'"
      :message="
        pending
          ? pending.recordOnly
            ? `Record the ${chosenLevelName(pending.row)} reminder for ${pending.row.partnerName} without sending an email.`
            : `${pending.row.partnerName} will receive the ${chosenLevelName(pending.row)} reminder at ${pending.row.email}.`
          : ''
      "
      :confirm-text="pending?.recordOnly ? 'Record' : 'Send'"
      icon="mdi-email-send-outline"
      :loading="busy !== null"
      @confirm="runSend"
    />
  </div>
</template>

<style scoped>
.sub {
  display: block;
  font-size: 12px;
}

.inv-list {
  margin-top: 8px;
  padding: 8px 0 0;
  border-top: 1px solid var(--erp-border);
}

.inv-row {
  display: grid;
  grid-template-columns: 180px 1fr auto;
  gap: 12px;
  padding: 3px 0;
  font-size: 13px;
}

.inv-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.level-pick {
  max-width: 220px;
}

.level-card {
  max-width: 760px;
  padding: 16px;
  margin-bottom: 12px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.level-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.level-seq {
  font-weight: 600;
}

.level-grid {
  display: grid;
  grid-template-columns: 1fr 220px;
  gap: 12px;
}
</style>
