<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { AccountDto, ContactListItemDto, JournalConfigDto, ManualEntryDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { formatIdr, todayIso } from '@/features/accounting/accounting.meta';

interface EditableLine {
  key: number;
  accountId: string | null;
  partnerId: string | null;
  label: string;
  debit: number | null;
  credit: number | null;
}

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useAccountingNavigation();

const id = computed(() => route.params.id as string | undefined);
const existing = ref<ManualEntryDetailDto | null>(null);
const journals = ref<JournalConfigDto[]>([]);
const accounts = ref<AccountDto[]>([]);
const partners = ref<ContactListItemDto[]>([]);

const journalId = ref<string | null>(null);
const date = ref(todayIso());
const reference = ref('');
let nextKey = 3;
const lines = ref<EditableLine[]>([
  { key: 1, accountId: null, partnerId: null, label: '', debit: null, credit: null },
  { key: 2, accountId: null, partnerId: null, label: '', debit: null, credit: null },
]);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const fieldErrors = ref<{ journal?: string; reference?: string }>({});
const lineErrors = ref<Record<number, string>>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  try {
    const [j, a, c] = await Promise.all([
      accountingApi.getJournals(),
      accountingApi.getAccounts(),
      // Partners are optional on manual lines; a missing Contacts permission must not block the form
      contactsApiService.getContacts({ isActive: true, limit: 100 }).catch(() => ({ data: [] as ContactListItemDto[] })),
    ]);
    journals.value = j;
    accounts.value = a;
    partners.value = c.data;
    if (id.value) {
      const e = await accountingApi.getEntry(id.value);
      existing.value = e;
      journalId.value = e.journalId;
      date.value = e.date.slice(0, 10);
      reference.value = e.reference;
      lines.value = e.lines.map((l, i) => ({ key: i + 1, accountId: l.accountId, partnerId: l.partnerId, label: l.label, debit: Number(l.debit) || null, credit: Number(l.credit) || null }));
      nextKey = lines.value.length + 1;
      if (e.status !== 'DRAFT') error.value = 'Hanya jurnal berstatus Draf yang dapat diubah. Koreksi jurnal yang diposting dengan pembalikan.';
    } else {
      journalId.value = j.find((x) => x.code === 'MISC' && x.isActive)?.id ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat data formulir';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([journalId, date, reference, lines], () => (isDirty.value = true), { deep: true });

// Sales/purchase journals belong to documents; control accounts (AR/AP/down payments) to Invoicing
const journalOptions = computed(() =>
  journals.value
    .filter((j) => j.isActive && (j.type === 'GENERAL' || j.type === 'CASH' || j.type === 'BANK'))
    .map((j) => ({ value: j.id, title: `${j.code}, ${j.name}` })),
);
const accountOptions = computed(() => {
  const options = accounts.value.filter((a) => a.isActive && !a.isControlAccount).map((a) => ({ value: a.id, title: `${a.code} ${a.name}` }));
  // A draft may reference an account archived since; keep it visible so the error is explicit on save
  for (const l of existing.value?.lines ?? []) {
    if (!options.some((o) => o.value === l.accountId)) options.push({ value: l.accountId, title: `${l.accountCode} ${l.accountName}` });
  }
  return options;
});
const partnerOptions = computed(() => {
  const options = partners.value.map((c) => ({ value: c.id, title: c.name }));
  for (const l of existing.value?.lines ?? []) {
    if (l.partnerId && !options.some((o) => o.value === l.partnerId)) options.push({ value: l.partnerId, title: l.partnerName ?? 'Mitra' });
  }
  return options;
});

const cents = (v: number | null) => Math.round((v ?? 0) * 100);
const totalDebit = computed(() => lines.value.reduce((s, l) => s + cents(l.debit), 0));
const totalCredit = computed(() => lines.value.reduce((s, l) => s + cents(l.credit), 0));
const difference = computed(() => totalDebit.value - totalCredit.value);

function addLine() {
  // Pre-fill the balancing amount on the new line
  const diff = difference.value;
  lines.value.push({
    key: nextKey++,
    accountId: null,
    partnerId: null,
    label: lines.value[lines.value.length - 1]?.label ?? '',
    debit: diff < 0 ? -diff / 100 : null,
    credit: diff > 0 ? diff / 100 : null,
  });
}

function removeLine(key: number) {
  if (lines.value.length <= 2) return;
  lines.value = lines.value.filter((l) => l.key !== key);
}

function validate(): boolean {
  fieldErrors.value = {};
  lineErrors.value = {};
  if (!journalId.value) fieldErrors.value.journal = 'Pilih jurnal';
  if (reference.value.trim().length < 3) fieldErrors.value.reference = 'Referensi minimal 3 karakter';
  for (const l of lines.value) {
    const d = cents(l.debit);
    const c = cents(l.credit);
    if (!l.accountId) lineErrors.value[l.key] = 'Pilih akun';
    else if (!l.label.trim()) lineErrors.value[l.key] = 'Isi keterangan baris';
    else if (d < 0 || c < 0) lineErrors.value[l.key] = 'Nominal tidak boleh negatif';
    else if ((d > 0) === (c > 0)) lineErrors.value[l.key] = 'Isi salah satu: debit atau kredit';
  }
  if (Object.keys(lineErrors.value).length) error.value = 'Periksa kembali baris jurnal yang ditandai.';
  return Object.keys(fieldErrors.value).length === 0 && Object.keys(lineErrors.value).length === 0;
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  const payload = {
    journalId: journalId.value!,
    date: date.value,
    reference: reference.value.trim(),
    lines: lines.value.map((l) => ({ accountId: l.accountId!, partnerId: l.partnerId, label: l.label.trim(), debit: l.debit ?? 0, credit: l.credit ?? 0 })),
  };
  try {
    const saved = existing.value
      ? await accountingApi.updateEntry(existing.value.id, { version: existing.value.version, ...payload })
      : await accountingApi.createEntry(payload);
    isDirty.value = false;
    nav.openEntry(saved);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan jurnal';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  if (existing.value) nav.openEntry(existing.value);
  else router.push('/accounting/entries');
}

const guardUnsaved = (to: RouteLocationNormalized) => {
  if (!isDirty.value) return true;
  pendingTarget = to.fullPath;
  discardOpen.value = true;
  return false;
};
onBeforeRouteLeave(guardUnsaved);
onBeforeRouteUpdate(guardUnsaved);

function confirmDiscard() {
  discardOpen.value = false;
  isDirty.value = false;
  const target = pendingTarget;
  pendingTarget = null;
  if (target) router.push(target);
}

function stayOnForm() {
  pendingTarget = null;
  const own = workspace.tabs.find((t) => t.path === route.fullPath);
  if (own) workspace.setActiveTab(own.id);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.entryNumber ?? 'Draf Jurnal'}` : 'Jurnal Manual Baru'" subtitle="Draf tidak berdampak ke buku besar. Nomor jurnal diberikan saat diposting; jurnal harus seimbang.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="cancel">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || (existing !== null && existing.status !== 'DRAFT')" @click="save">
          Simpan Draf
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="4" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

      <section class="wp-card mb-4" aria-label="Informasi jurnal">
        <div class="wp-form-grid">
          <v-select v-model="journalId" :items="journalOptions" label="Jurnal *" :error-messages="fieldErrors.journal" density="comfortable" variant="outlined" />
          <v-text-field v-model="date" type="date" label="Tanggal *" hint="Periode terkunci menolak posting" persistent-hint density="comfortable" variant="outlined" />
          <v-text-field v-model="reference" label="Referensi / keterangan *" :error-messages="fieldErrors.reference" density="comfortable" variant="outlined" maxlength="255" class="wide" />
        </div>
      </section>

      <section class="wp-card" aria-label="Baris jurnal">
        <h2 class="wp-section-title">Baris</h2>
        <div class="wp-table-scroll">
          <table class="wp-table editor">
            <thead>
              <tr>
                <th style="width: 26%">Akun *</th>
                <th style="width: 18%">Mitra</th>
                <th>Keterangan *</th>
                <th class="wp-num" style="width: 150px">Debit</th>
                <th class="wp-num" style="width: 150px">Kredit</th>
                <th style="width: 48px"><span class="sr-only">Hapus</span></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="l in lines" :key="l.key">
                <tr>
                  <td><v-autocomplete v-model="l.accountId" :items="accountOptions" density="compact" variant="outlined" hide-details aria-label="Akun" :error="Boolean(lineErrors[l.key]) && !l.accountId" /></td>
                  <td><v-autocomplete v-model="l.partnerId" :items="partnerOptions" density="compact" variant="outlined" hide-details clearable aria-label="Mitra" /></td>
                  <td><v-text-field v-model="l.label" density="compact" variant="outlined" hide-details aria-label="Keterangan" maxlength="255" /></td>
                  <td><v-text-field v-model.number="l.debit" type="number" min="0" step="0.01" density="compact" variant="outlined" hide-details aria-label="Debit" class="num-input" @update:model-value="(v: unknown) => Number(v) > 0 && (l.credit = null)" /></td>
                  <td><v-text-field v-model.number="l.credit" type="number" min="0" step="0.01" density="compact" variant="outlined" hide-details aria-label="Kredit" class="num-input" @update:model-value="(v: unknown) => Number(v) > 0 && (l.debit = null)" /></td>
                  <td><v-btn icon="mdi-close" size="small" variant="text" :disabled="lines.length <= 2" aria-label="Hapus baris" @click="removeLine(l.key)" /></td>
                </tr>
                <tr v-if="lineErrors[l.key]" class="error-row"><td colspan="6">{{ lineErrors[l.key] }}</td></tr>
              </template>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3">
                  <v-btn variant="text" color="primary" size="small" class="text-none" prepend-icon="mdi-plus" @click="addLine">Tambah baris</v-btn>
                </td>
                <td class="wp-num">{{ formatIdr(totalDebit / 100) }}</td>
                <td class="wp-num">{{ formatIdr(totalCredit / 100) }}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="balance mt-3" :class="difference === 0 && totalDebit > 0 ? 'wp-ok' : 'wp-negative'" role="status">
          {{ difference === 0 && totalDebit > 0 ? 'Seimbang' : difference === 0 ? 'Isi nominal debit dan kredit' : `Selisih ${formatIdr(Math.abs(difference) / 100)} di sisi ${difference > 0 ? 'debit' : 'kredit'}. Draf boleh disimpan, tetapi hanya jurnal seimbang yang dapat diposting.` }}
        </p>
      </section>
    </template>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada jurnal ini belum disimpan dan akan hilang."
      confirm-text="Buang perubahan"
      cancel-text="Tetap di sini"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
      @cancel="stayOnForm"
    />
  </div>
</template>

<style scoped>
.wide {
  grid-column: 1 / -1;
}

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

.error-row td {
  border-top: none;
  padding-top: 0;
  font-size: 12px;
  color: var(--erp-status-error);
}

.balance {
  font-size: 13px;
  margin-bottom: 0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
