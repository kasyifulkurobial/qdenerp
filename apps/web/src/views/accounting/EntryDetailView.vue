<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ManualEntryDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordStatusBar, { type WorkflowStep } from '@/components/common/RecordStatusBar.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { formatDate, formatIdr } from '@/features/accounting/accounting.meta';

const route = useRoute();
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

const steps: WorkflowStep[] = [
  { key: 'DRAFT', label: 'Draf', icon: 'mdi-file-edit-outline' },
  { key: 'POSTED', label: 'Diposting', icon: 'mdi-check-decagram-outline' },
  { key: 'REVERSED', label: 'Dibalik', icon: 'mdi-undo-variant' },
];

function set(e: ManualEntryDetailDto) {
  entry.value = e;
  workspace.updateTabTitle(`accounting:entry:${e.id}`, e.entryNumber ?? 'Draf jurnal');
}

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    set(await accountingApi.getEntry(route.params.id as string));
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat jurnal';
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
    actionError.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
    close();
  } finally {
    busy.value = false;
  }
}

const postEntry = () => run(() => accountingApi.postEntry(entry.value!.id, entry.value!.version), () => (postOpen.value = false));
const cancelEntry = () => run(() => accountingApi.cancelEntry(entry.value!.id, entry.value!.version), () => (cancelOpen.value = false));
function reverseEntry() {
  if (reverseReason.value.trim().length < 3) return;
  run(() => accountingApi.reverseEntry(entry.value!.id, entry.value!.version, reverseReason.value.trim()), () => {
    reverseOpen.value = false;
    reverseReason.value = '';
  });
}

const isDraft = computed(() => entry.value?.status === 'DRAFT');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !entry" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !entry" icon="mdi-alert-circle-outline" title="Jurnal tidak dapat dimuat" :description="loadError" />

    <template v-else-if="entry">
      <PageHeader :title="entry.entryNumber ?? 'Draf Jurnal Manual'" :subtitle="entry.reference">
        <template #actions>
          <template v-if="isDraft">
            <v-btn v-if="auth.hasPermission('accounting.entries.create')" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" :disabled="busy" @click="nav.editEntry(entry)">Ubah</v-btn>
            <v-btn
              v-if="auth.hasPermission('accounting.entries.post')"
              color="primary"
              elevation="0"
              class="text-none"
              prepend-icon="mdi-check-decagram-outline"
              :disabled="busy || !entry.isBalanced"
              :title="entry.isBalanced ? undefined : 'Jurnal belum seimbang'"
              @click="postOpen = true"
            >
              Posting
            </v-btn>
            <v-btn v-if="auth.hasPermission('accounting.entries.create')" variant="text" color="error" class="text-none" prepend-icon="mdi-cancel" :disabled="busy" @click="cancelOpen = true">Batalkan Draf</v-btn>
          </template>
          <v-btn v-if="entry.status === 'POSTED' && auth.hasPermission('accounting.entries.reverse')" variant="outlined" color="error" class="text-none" prepend-icon="mdi-undo-variant" :disabled="busy" @click="reverseOpen = true">
            Balik Jurnal
          </v-btn>
        </template>
      </PageHeader>

      <div class="mb-4">
        <RecordStatusBar :status="entry.status" :steps="steps" cancelled-title="DRAF DIBATALKAN (TIDAK PERNAH DIPOSTING)" />
      </div>

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="isDraft && !entry.isBalanced" type="warning" variant="tonal" density="compact" class="mb-4">
        Total debit {{ formatIdr(entry.totalDebit) }} dan kredit {{ formatIdr(entry.totalCredit) }} belum seimbang. Edit draf sebelum posting.
      </v-alert>
      <v-alert v-if="entry.status === 'REVERSED'" type="info" variant="tonal" density="compact" class="mb-4">
        Dibalik pada {{ formatDate(entry.reversedAt) }}{{ entry.reversalReason ? `: ${entry.reversalReason}` : '' }}. Jurnal asli dan jurnal pembalik tetap tercatat di buku besar.
      </v-alert>

      <section class="wp-card mb-4">
        <dl class="wp-facts">
          <div><dt>Jurnal</dt><dd>{{ entry.journalCode }}</dd></div>
          <div><dt>Tanggal</dt><dd>{{ formatDate(entry.date) }}</dd></div>
          <div><dt>Total</dt><dd>{{ formatIdr(entry.totalDebit) }}</dd></div>
          <div><dt>Dibuat oleh</dt><dd>{{ entry.createdByName || 'Sistem' }}</dd></div>
          <div v-if="entry.postedAt"><dt>Diposting</dt><dd>{{ formatDate(entry.postedAt) }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4">
        <h2 class="wp-section-title">Baris</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Akun</th><th>Mitra</th><th>Keterangan</th><th class="wp-num">Debit</th><th class="wp-num">Kredit</th></tr>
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
        title="Posting jurnal manual?"
        :message="`Jurnal seimbang sebesar ${formatIdr(entry.totalDebit)} akan masuk ke buku besar dan tidak dapat diubah. Koreksi selanjutnya hanya dengan jurnal pembalik.`"
        confirm-text="Ya, posting"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="postEntry"
      />
      <ConfirmDialog
        v-model="cancelOpen"
        title="Batalkan draf?"
        message="Draf dibatalkan tanpa dampak ke buku besar. Draf yang dibatalkan tidak dapat diposting."
        confirm-text="Batalkan draf"
        cancel-text="Kembali"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelEntry"
      />
      <ConfirmDialog
        v-model="reverseOpen"
        title="Balik jurnal?"
        message="Jurnal pembalik dengan debit dan kredit tertukar akan diposting pada hari ini. Jurnal yang sudah direkonsiliasi dengan mutasi bank harus dilepas pencocokannya lebih dulu."
        confirm-text="Balik jurnal"
        cancel-text="Kembali"
        color="error"
        icon="mdi-undo-variant"
        :loading="busy"
        @confirm="reverseEntry"
      >
        <v-textarea v-model="reverseReason" label="Alasan pembalikan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reverseReason.trim().length < 3 ? 'Minimal 3 karakter' : ''" persistent-hint />
      </ConfirmDialog>
    </template>
  </div>
</template>
