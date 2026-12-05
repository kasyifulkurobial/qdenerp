<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ManualEntryDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction, type RecordStep } from '@/components/common/RecordHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ENTRY_STATUS_META, formatDate, formatIdr } from '@/features/accounting/accounting.meta';
// avoid-ai-design-ignore-file: K7 — (onClick here is RecordAction data; the buttons and their focus styles live in RecordHeader)

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useAccountingNavigation();

const entry = ref<ManualEntryDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const postOpen = ref(false);
const cancelOpen = ref(false);
const reverseOpen = ref(false);
const reverseReason = ref('');
const reverseDate = ref(new Date().toISOString().slice(0, 10));
const deleteOpen = ref(false);
const resetOpen = ref(false);

const steps: RecordStep[] = [
  { key: 'DRAFT', label: 'Draft' },
  { key: 'POSTED', label: 'Posted' },
];

function set(e: ManualEntryDetailDto) {
  entry.value = e;
  workspace.updateTabTitle(`accounting:entry:${e.id}`, e.entryNumber ?? 'Draft journal entry');
}

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await accountingApi.getEntry(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'The journal entry could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'accounting-entry-detail' && load(), { immediate: true });

async function run(action: () => Promise<ManualEntryDetailDto>, close: () => void) {
  busy.value = true;
  actionError.value = null;
  try {
    set(await action());
    close();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The action could not be completed';
    close();
  } finally {
    busy.value = false;
  }
}

const postEntry = () => run(() => accountingApi.postEntry(entry.value!.id, entry.value!.version), () => (postOpen.value = false));
const cancelEntry = () => run(() => accountingApi.cancelEntry(entry.value!.id, entry.value!.version), () => (cancelOpen.value = false));
function reverseEntry() {
  if (reverseReason.value.trim().length < 3) return;
  run(() => accountingApi.reverseEntry(entry.value!.id, entry.value!.version, reverseReason.value.trim(), reverseDate.value || undefined), () => {
    reverseOpen.value = false;
    reverseReason.value = '';
  });
}

const resetEntry = () => run(() => accountingApi.resetEntryToDraft(entry.value!.id, entry.value!.version), () => (resetOpen.value = false));

async function duplicateEntry() {
  busy.value = true;
  actionError.value = null;
  try {
    nav.editEntry(await accountingApi.duplicateEntry(entry.value!.id));
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'The journal entry could not be duplicated';
  } finally {
    busy.value = false;
  }
}

async function deleteEntry() {
  busy.value = true;
  actionError.value = null;
  try {
    await accountingApi.deleteEntry(entry.value!.id);
    deleteOpen.value = false;
    tabBack(() => router.push('/accounting/entries'));
  } catch (err) {
    deleteOpen.value = false;
    actionError.value = err instanceof Error ? err.message : 'The draft could not be deleted';
  } finally {
    busy.value = false;
  }
}

const isDraft = computed(() => entry.value?.status === 'DRAFT');

/** Draft: Post is the next step (only once balanced). Posted: reversal is the only correction. */
const actions = computed<RecordAction[]>(() => {
  const e = entry.value;
  if (!e) return [];
  const list: RecordAction[] = [];
  if (e.status === 'DRAFT') {
    if (auth.hasPermission('accounting.entries.post')) {
      list.push({ id: 'post', label: 'Post', icon: 'mdi-check-decagram-outline', primary: true, disabled: busy.value || !e.isBalanced, onClick: () => (postOpen.value = true) });
    }
    if (auth.hasPermission('accounting.entries.create')) {
      list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', disabled: busy.value, onClick: () => nav.editEntry(e) });
      list.push({ id: 'delete', label: 'Delete', icon: 'mdi-delete-outline', danger: true, disabled: busy.value, onClick: () => (deleteOpen.value = true) });
      list.push({ id: 'cancel', label: 'Cancel draft', icon: 'mdi-cancel', danger: true, disabled: busy.value, onClick: () => (cancelOpen.value = true) });
    }
  }
  if (e.status === 'CANCELLED' && auth.hasPermission('accounting.entries.create')) {
    list.push({ id: 'reset-draft', label: 'Reset to draft', icon: 'mdi-restore', primary: true, disabled: busy.value, onClick: () => (resetOpen.value = true) });
  }
  if (auth.hasPermission('accounting.entries.create')) {
    list.push({ id: 'duplicate', label: 'Duplicate', icon: 'mdi-content-copy', secondary: true, disabled: busy.value, onClick: duplicateEntry });
  }
  if (e.status === 'POSTED' && auth.hasPermission('accounting.entries.reverse')) {
    list.push({ id: 'reverse', label: 'Reverse', icon: 'mdi-undo-variant', danger: true, disabled: busy.value, onClick: () => (reverseOpen.value = true) });
  }
  return list;
});

// Cancelled drafts have no workflow; reversed entries stay posted and carry the Reversed chip
const status = computed(() => (entry.value && (entry.value.status === 'CANCELLED' || entry.value.status === 'REVERSED') ? ENTRY_STATUS_META[entry.value.status] : null));
const currentStep = computed(() => (entry.value?.status === 'REVERSED' ? 'POSTED' : entry.value?.status ?? null));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !entry" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !entry" icon="mdi-alert-circle-outline" title="The journal entry could not be loaded" :description="loadError" />

    <template v-else-if="entry">
      <RecordHeader
        :title="entry.entryNumber ?? 'Draft journal entry'"
        :subtitle="entry.reference"
        :status="status"
        :actions="actions"
        :steps="entry.status === 'CANCELLED' ? [] : steps"
        :current-step="currentStep"
      />

      <v-alert v-if="entry.status === 'CANCELLED'" type="error" variant="tonal" density="compact" class="mb-4">This draft was cancelled and was never posted.</v-alert>
      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="isDraft && !entry.isBalanced" type="warning" variant="tonal" density="compact" class="mb-4">
        Total debit {{ formatIdr(entry.totalDebit) }} and credit {{ formatIdr(entry.totalCredit) }} are not balanced. Edit the draft before posting.
      </v-alert>
      <v-alert v-if="entry.status === 'REVERSED'" type="info" variant="tonal" density="compact" class="mb-4">
        Reversed on {{ formatDate(entry.reversedAt) }}{{ entry.reversalReason ? `: ${entry.reversalReason}` : '' }}. The original and the reversing entry both stay in the General Ledger.
      </v-alert>

      <section class="wp-card mb-4">
        <dl class="wp-facts">
          <div><dt>Journal</dt><dd>{{ entry.journalCode }}</dd></div>
          <div><dt>Date</dt><dd>{{ formatDate(entry.date) }}</dd></div>
          <div><dt>Total</dt><dd>{{ formatIdr(entry.totalDebit) }}</dd></div>
          <div><dt>Created by</dt><dd>{{ entry.createdByName || 'System' }}</dd></div>
          <div v-if="entry.postedAt"><dt>Posted</dt><dd>{{ formatDate(entry.postedAt) }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Lines</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Account</th><th>Partner</th><th>Label</th><th class="wp-num">Debit</th><th class="wp-num">Credit</th></tr>
            </thead>
            <tbody>
              <tr v-for="l in entry.lines" :key="l.id">
                <td><span class="wp-code">{{ l.accountCode }}</span> {{ l.accountName }}</td>
                <td>{{ l.partnerName ?? '—' }}</td>
                <td class="wp-muted">{{ l.label }}</td>
                <td class="wp-num">{{ Number(l.debit) ? formatIdr(l.debit) : '' }}</td>
                <td class="wp-num">{{ Number(l.credit) ? formatIdr(l.credit) : '' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3">Total</td>
                <td class="wp-num">{{ formatIdr(entry.totalDebit) }}</td>
                <td class="wp-num">{{ formatIdr(entry.totalCredit) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <JournalEntriesPanel v-if="entry.status !== 'DRAFT' && entry.status !== 'CANCELLED'" :entries="entry.journalEntries" />

      <ConfirmDialog
        v-model="postOpen"
        title="Post this journal entry?"
        :message="`The balanced entry of ${formatIdr(entry.totalDebit)} goes to the General Ledger and can no longer be changed. Later corrections are made only by reversal.`"
        confirm-text="Post"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="postEntry"
      />
      <ConfirmDialog
        v-model="cancelOpen"
        title="Cancel this draft?"
        message="The draft is cancelled without affecting the General Ledger. A cancelled draft cannot be posted."
        confirm-text="Cancel draft"
        cancel-text="Back"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelEntry"
      />
      <ConfirmDialog
        v-model="reverseOpen"
        title="Reverse this journal entry?"
        message="A reversing entry with debit and credit swapped is posted on the date below. An entry reconciled with a bank statement line must be unmatched first."
        confirm-text="Reverse"
        cancel-text="Back"
        color="error"
        icon="mdi-undo-variant"
        :loading="busy"
        @confirm="reverseEntry"
      >
        <v-text-field v-model="reverseDate" type="date" label="Reversal date" density="compact" variant="outlined" class="mt-3" hint="Must be in an open period" persistent-hint />
        <v-textarea v-model="reverseReason" label="Reason for reversal *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reverseReason.trim().length < 3 ? 'At least 3 characters' : ''" persistent-hint />
      </ConfirmDialog>
      <ConfirmDialog
        v-model="deleteOpen"
        title="Delete this draft?"
        message="The draft is removed permanently. This cannot be undone."
        confirm-text="Delete"
        cancel-text="Back"
        color="error"
        icon="mdi-delete-outline"
        :loading="busy"
        @confirm="deleteEntry"
      />
      <ConfirmDialog
        v-model="resetOpen"
        title="Reset to draft?"
        message="The cancelled entry becomes an editable draft again."
        confirm-text="Reset to draft"
        cancel-text="Back"
        icon="mdi-restore"
        :loading="busy"
        @confirm="resetEntry"
      />
    </template>
  </div>
</template>
