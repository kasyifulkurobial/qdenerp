<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AccountDto, GeneralLedgerDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ACCOUNT_TYPE_LABELS, GROUP_LABELS, ROLE_LABELS, formatDate, formatIdr, yearStartIso, todayIso } from '@/features/accounting/accounting.meta';
// avoid-ai-design-ignore-file: K7 — (focus-visible styles for .wp-stat and .link live in styles/workspace-pages.css)

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useAccountingNavigation();

const account = ref<AccountDto | null>(null);
const recent = ref<GeneralLedgerDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const archiveOpen = ref(false);
const canManage = computed(() => auth.hasPermission('accounting.accounts.manage'));
const range = { dateFrom: yearStartIso(), dateTo: todayIso() };

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const id = route.params.id as string;
    const [a, l] = await Promise.all([accountingApi.getAccount(id), accountingApi.getLedger({ accountId: id, ...range, limit: 10 })]);
    account.value = a;
    recent.value = l;
    workspace.updateTabTitle(`accounting:account:${a.id}`, `${a.code} ${a.name}`);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'The account could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'accounting-account-detail' && load(), { immediate: true });

async function toggleArchive() {
  if (!account.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    account.value = await accountingApi.updateAccount(account.value.id, { isActive: !account.value.isActive });
    archiveOpen.value = false;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The account status could not be changed';
    archiveOpen.value = false;
  } finally {
    busy.value = false;
  }
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  const a = account.value;
  if (!a) return [];
  return [
    {
      id: `ledger-${a.id}`,
      icon: 'mdi-book-open-page-variant-outline',
      label: 'Ledger this year',
      count: recent.value?.lines.total ?? null,
      module: 'accounting',
      permission: 'accounting.read',
      onClick: () => nav.openLedger(a.id, a.code, range),
    },
  ];
});

const actions = computed<RecordAction[]>(() => {
  const a = account.value;
  if (!a || !canManage.value) return [];
  const list: RecordAction[] = [{ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: () => nav.editAccount(a) }];
  if (!a.role) {
    list.push(
      a.isActive
        ? { id: 'archive', label: 'Archive', icon: 'mdi-archive-outline', danger: true, disabled: busy.value, onClick: () => (archiveOpen.value = true) }
        : { id: 'restore', label: 'Restore', icon: 'mdi-archive-arrow-up-outline', loading: busy.value, onClick: toggleArchive },
    );
  }
  return list;
});

const ARCHIVED_TONE = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !account" :rows="4" :columns="3" />
    <EmptyState v-else-if="loadError && !account" icon="mdi-alert-circle-outline" title="The account could not be loaded" :description="loadError" />

    <template v-else-if="account">
      <RecordHeader
        :title="`${account.code} ${account.name}`"
        :subtitle="`${ACCOUNT_TYPE_LABELS[account.type]}${account.reportGroup ? `, ${GROUP_LABELS[account.reportGroup]}` : ''}`"
        :status="account.isActive ? null : ARCHIVED_TONE"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="!account.isActive" type="warning" variant="tonal" density="compact" class="mb-4">This account is archived: it cannot be selected on new journal entries. Its history is kept.</v-alert>

      <section class="wp-card mb-4">
        <dl class="wp-facts">
          <div><dt>Balance (debit − credit)</dt><dd>{{ formatIdr(account.balance) }}</dd></div>
          <div><dt>System role</dt><dd>{{ account.role ? ROLE_LABELS[account.role] ?? account.role : '—' }}</dd></div>
          <div><dt>Parent account</dt><dd>{{ account.parentCode ?? '—' }}</dd></div>
          <div><dt>Bank reconciliation</dt><dd>{{ account.reconcilable ? 'Yes' : 'No' }}</dd></div>
          <div><dt>Journal entries</dt><dd>{{ account.isControlAccount ? 'Not allowed (document control account)' : 'Allowed' }}</dd></div>
          <div><dt>Status</dt><dd>{{ account.isActive ? 'Active' : 'Archived' }}</dd></div>
        </dl>
      </section>

      <section class="wp-card">
        <h2 class="wp-section-title">Movements this year</h2>
        <p v-if="!recent || recent.lines.items.length === 0" class="wp-hint">No journal entries were posted to this account this year.</p>
        <div v-else class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Date</th><th>Number</th><th>Label</th><th class="wp-num">Debit</th><th class="wp-num">Credit</th><th class="wp-num">Running balance</th></tr>
            </thead>
            <tbody>
              <tr v-for="l in recent.lines.items" :key="l.entryLineId">
                <td>{{ formatDate(l.date) }}</td>
                <td class="wp-strong">{{ l.entryNumber }}</td>
                <td>{{ l.label || l.reference }}<span v-if="l.partnerName" class="wp-muted">, {{ l.partnerName }}</span></td>
                <td class="wp-num">{{ Number(l.debit) ? formatIdr(l.debit) : '' }}</td>
                <td class="wp-num">{{ Number(l.credit) ? formatIdr(l.credit) : '' }}</td>
                <td class="wp-num">{{ formatIdr(l.runningBalance) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="recent && recent.lines.total > recent.lines.items.length" class="wp-hint mt-2">
          Showing {{ recent.lines.items.length }} of {{ recent.lines.total }} lines.
          <a href="#" class="link" @click.prevent="nav.openLedger(account.id, account.code, range)">Open the full General Ledger</a>
        </p>
      </section>

      <ConfirmDialog
        v-model="archiveOpen"
        title="Archive this account?"
        message="An archived account cannot be selected on new journal entries. Posted entries do not change and still appear in reports."
        confirm-text="Archive"
        color="error"
        icon="mdi-archive-outline"
        :loading="busy"
        @confirm="toggleArchive"
      />
    </template>
  </div>
</template>
