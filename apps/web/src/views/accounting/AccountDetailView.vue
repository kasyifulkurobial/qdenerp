<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AccountDto, GeneralLedgerDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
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
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat akun';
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
    actionError.value = err instanceof Error ? err.message : 'Gagal mengubah status akun';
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
      label: 'Buku Besar tahun ini',
      count: recent.value?.lines.total ?? null,
      module: 'accounting',
      permission: 'accounting.read',
      onClick: () => nav.openLedger(a.id, a.code, range),
    },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !account" :rows="4" :columns="3" />
    <EmptyState v-else-if="loadError && !account" icon="mdi-alert-circle-outline" title="Akun tidak dapat dimuat" :description="loadError" />

    <template v-else-if="account">
      <PageHeader :title="`${account.code} ${account.name}`" :subtitle="`${ACCOUNT_TYPE_LABELS[account.type]}${account.reportGroup ? `, ${GROUP_LABELS[account.reportGroup]}` : ''}`">
        <template #actions>
          <v-btn v-if="canManage" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" @click="nav.editAccount(account)">Ubah</v-btn>
          <v-btn
            v-if="canManage && !account.role"
            variant="text"
            :color="account.isActive ? 'error' : 'primary'"
            class="text-none"
            :prepend-icon="account.isActive ? 'mdi-archive-outline' : 'mdi-archive-arrow-up-outline'"
            :disabled="busy"
            @click="account.isActive ? (archiveOpen = true) : toggleArchive()"
          >
            {{ account.isActive ? 'Arsipkan' : 'Aktifkan kembali' }}
          </v-btn>
        </template>
      </PageHeader>

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">{{ actionError }}</v-alert>
      <v-alert v-if="!account.isActive" type="warning" variant="tonal" density="compact" class="mb-4">Akun diarsipkan: tidak dapat dipilih pada jurnal baru. Riwayat jurnal tetap tersimpan.</v-alert>

      <section class="wp-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="wp-facts mt-4">
          <div><dt>Saldo (debit − kredit)</dt><dd>{{ formatIdr(account.balance) }}</dd></div>
          <div><dt>Peran sistem</dt><dd>{{ account.role ? ROLE_LABELS[account.role] ?? account.role : '—' }}</dd></div>
          <div><dt>Akun induk</dt><dd>{{ account.parentCode ?? '—' }}</dd></div>
          <div><dt>Rekonsiliasi bank</dt><dd>{{ account.reconcilable ? 'Ya' : 'Tidak' }}</dd></div>
          <div><dt>Jurnal manual</dt><dd>{{ account.isControlAccount ? 'Tidak boleh (akun kontrol dokumen)' : 'Boleh' }}</dd></div>
          <div><dt>Status</dt><dd>{{ account.isActive ? 'Aktif' : 'Diarsipkan' }}</dd></div>
        </dl>
      </section>

      <section class="wp-card">
        <h2 class="wp-section-title">Mutasi tahun berjalan</h2>
        <p v-if="!recent || recent.lines.items.length === 0" class="wp-hint">Belum ada jurnal yang diposting ke akun ini pada tahun berjalan.</p>
        <div v-else class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr><th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th class="wp-num">Debit</th><th class="wp-num">Kredit</th><th class="wp-num">Saldo berjalan</th></tr>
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
          Menampilkan {{ recent.lines.items.length }} dari {{ recent.lines.total }} baris.
          <a href="#" class="link" @click.prevent="nav.openLedger(account.id, account.code, range)">Buka buku besar lengkap</a>
        </p>
      </section>

      <ConfirmDialog
        v-model="archiveOpen"
        title="Arsipkan akun?"
        message="Akun yang diarsipkan tidak dapat dipilih pada jurnal baru. Jurnal yang sudah diposting tidak berubah dan tetap muncul di laporan."
        confirm-text="Arsipkan"
        color="error"
        icon="mdi-archive-outline"
        :loading="busy"
        @confirm="toggleArchive"
      />
    </template>
  </div>
</template>
