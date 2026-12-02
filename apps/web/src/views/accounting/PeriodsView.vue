<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AccountingPeriodDto, LockDatesDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { formatDate } from '@/features/accounting/accounting.meta';

const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('accounting.periods.manage'));
const periods = useRequest(() => accountingApi.getPeriods());

// Lock dates of the company (Odoo): nothing is posted on or before them
const lockKeys = [
  { key: 'fiscalLockDate', label: 'Fiscal year lock date', hint: 'No entry of any journal on or before this date' },
  { key: 'taxLockDate', label: 'Tax lock date', hint: 'No entry that carries PPN on or before this date' },
  { key: 'saleLockDate', label: 'Sales lock date', hint: 'No sales journal entry on or before this date' },
  { key: 'purchaseLockDate', label: 'Purchase lock date', hint: 'No purchase journal entry on or before this date' },
  { key: 'hardLockDate', label: 'Hard lock date', hint: 'Nothing at all, for everyone. It can only move forward, never back or away' },
] as const;
const locks = ref<LockDatesDto>({ fiscalLockDate: null, taxLockDate: null, saleLockDate: null, purchaseLockDate: null, hardLockDate: null });
const lockSaving = ref(false);
const lockNotice = ref<string | null>(null);
async function loadLocks() {
  try {
    locks.value = await accountingApi.getLockDates();
  } catch {
    // the page works without the card
  }
}
async function saveLocks() {
  error.value = lockNotice.value = null;
  lockSaving.value = true;
  try {
    locks.value = await accountingApi.setLockDates({ ...locks.value });
    lockNotice.value = 'Lock dates saved.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The lock dates could not be saved';
    await loadLocks();
  } finally {
    lockSaving.value = false;
  }
}
onMounted(() => {
  periods.run();
  loadLocks();
});

const STATUS = {
  OPEN: { label: 'Open', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  LOCKED: { label: 'Locked', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
};

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Period' },
  { key: 'range', label: 'Range', width: '240px' },
  { key: 'entryCount', label: 'Entries', width: '100px' },
  { key: 'status', label: 'Status', width: '120px' },
  { key: 'lockedAt', label: 'Locked', width: '220px' },
  { key: 'actions', label: '', width: '150px' },
];

// New period: defaults to the current month
const now = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
const name = ref(now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
const startDate = ref(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`);
const endDate = ref(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(lastDay)}`);
const saving = ref(false);
const error = ref<string | null>(null);

async function create() {
  error.value = null;
  if (name.value.trim().length < 2 || !startDate.value || !endDate.value || endDate.value < startDate.value) {
    error.value = 'Enter the period name and the start and end dates (the end cannot be before the start).';
    return;
  }
  saving.value = true;
  try {
    periods.data.value = await accountingApi.createPeriod({ name: name.value.trim(), startDate: startDate.value, endDate: endDate.value });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The period could not be created';
  } finally {
    saving.value = false;
  }
}

const target = ref<AccountingPeriodDto | null>(null);
const reason = ref('');
const busy = ref(false);
async function toggle() {
  const p = target.value;
  if (!p) return;
  if (p.status === 'LOCKED' && reason.value.trim().length < 5) return;
  busy.value = true;
  error.value = null;
  try {
    periods.data.value = p.status === 'OPEN' ? await accountingApi.lockPeriod(p.id) : await accountingApi.unlockPeriod(p.id, reason.value.trim());
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The period status could not be changed';
  } finally {
    busy.value = false;
    target.value = null;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Accounting Periods" subtitle="A locked period rejects postings, reversals, payments and cancellations dated inside it, from any module. Dates outside the defined periods stay open." />

    <v-alert v-if="error || periods.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error || periods.error.value }}</v-alert>

    <section class="wp-card mb-4" aria-label="Lock dates">
      <h2 class="wp-section-title">Lock dates</h2>
      <p class="wp-hint mb-3">Postings, reversals, payments and cancellations dated on or before a lock date are refused, from any module. Clear a date to remove its lock; the hard lock date cannot be removed.</p>
      <div class="wp-form-grid">
        <v-text-field
          v-for="l in lockKeys"
          :key="l.key"
          v-model="locks[l.key]"
          type="date"
          :label="l.label"
          :hint="l.hint"
          persistent-hint
          clearable
          density="comfortable"
          variant="outlined"
          :disabled="!canManage"
          @update:model-value="(v: string | null) => (locks[l.key] = v || null)"
        />
      </div>
      <v-alert v-if="lockNotice" type="success" variant="tonal" density="compact" class="mt-3" closable @click:close="lockNotice = null">{{ lockNotice }}</v-alert>
      <div v-if="canManage" class="wp-toolbar mt-3">
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="lockSaving" @click="saveLocks">Save lock dates</v-btn>
      </div>
    </section>

    <section v-if="canManage" class="wp-card mb-4" aria-label="New period">
      <h2 class="wp-section-title">New period</h2>
      <div class="wp-toolbar">
        <v-text-field v-model="name" label="Name *" density="compact" variant="outlined" hide-details class="wp-grow" maxlength="60" />
        <v-text-field v-model="startDate" type="date" label="Start *" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="endDate" type="date" label="End *" density="compact" variant="outlined" hide-details />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :loading="saving" @click="create">Add period</v-btn>
      </div>
    </section>

    <DataTable
      :columns="columns"
      :rows="periods.data.value ?? []"
      :loading="periods.loading.value"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-calendar-lock-outline"
      empty-title="No periods yet"
      empty-description="Create periods (for example monthly) so that closed months can be locked against posting."
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:range="{ item }">{{ formatDate(item.startDate) }} – {{ formatDate(item.endDate) }}</template>
      <template #cell:entryCount="{ item }"><span class="wp-num">{{ item.entryCount }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="STATUS[item.status as 'OPEN' | 'LOCKED']" /></template>
      <template #cell:lockedAt="{ item }"><span class="wp-muted">{{ item.lockedAt ? `${formatDate(item.lockedAt)}, ${item.lockedByName ?? ''}` : '—' }}</span></template>
      <template #cell:actions="{ item }">
        <v-btn
          v-if="canManage"
          size="small"
          :variant="item.status === 'OPEN' ? 'outlined' : 'text'"
          :color="item.status === 'OPEN' ? 'error' : 'primary'"
          class="text-none"
          :prepend-icon="item.status === 'OPEN' ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'"
          @click="target = item"
        >
          {{ item.status === 'OPEN' ? 'Lock' : 'Unlock' }}
        </v-btn>
      </template>
    </DataTable>

    <ConfirmDialog
      :model-value="target !== null"
      :title="target?.status === 'OPEN' ? `Lock ${target?.name}?` : `Unlock ${target?.name}?`"
      :message="target?.status === 'OPEN'
        ? 'Once locked, no document or journal entry dated in this period can be posted, reversed or cancelled.'
        : 'Unlocking allows changes to a period that may already be reported. The reason is recorded in the audit trail.'"
      :confirm-text="target?.status === 'OPEN' ? 'Lock period' : 'Unlock'"
      :color="target?.status === 'OPEN' ? 'error' : undefined"
      :icon="target?.status === 'OPEN' ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'"
      :loading="busy"
      @update:model-value="(v: boolean) => !v && (target = null)"
      @confirm="toggle"
    >
      <v-textarea v-if="target?.status === 'LOCKED'" v-model="reason" label="Reason for unlocking *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 5 ? 'At least 5 characters' : ''" persistent-hint />
    </ConfirmDialog>
  </div>
</template>
