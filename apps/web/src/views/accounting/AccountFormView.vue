<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AccountDto, FinancialAccountType, ReportGroup } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ACCOUNT_TYPE_LABELS, GROUP_LABELS, REPORT_GROUPS } from '@/features/accounting/accounting.meta';

const route = useRoute();
const router = useRouter();
const nav = useAccountingNavigation();

const id = computed(() => route.params.id as string | undefined);
const existing = ref<AccountDto | null>(null);
const accounts = ref<AccountDto[]>([]);

const code = ref('');
const name = ref('');
const type = ref<FinancialAccountType>('EXPENSE');
const reportGroup = ref<ReportGroup | null>(REPORT_GROUPS.EXPENSE[1]!);
const parentId = ref<string | null>(null);
const reconcilable = ref(false);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const fieldErrors = ref<{ code?: string; name?: string }>({});

onMounted(async () => {
  try {
    accounts.value = await accountingApi.getAccounts();
    if (id.value) {
      const a = await accountingApi.getAccount(id.value);
      existing.value = a;
      code.value = a.code;
      name.value = a.name;
      type.value = a.type;
      reportGroup.value = a.reportGroup;
      parentId.value = a.parentId;
      reconcilable.value = a.reconcilable;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat akun';
  } finally {
    loading.value = false;
  }
});

// Changing the type resets the group to one valid for it
watch(type, (t) => {
  if (!reportGroup.value || !REPORT_GROUPS[t].includes(reportGroup.value)) reportGroup.value = REPORT_GROUPS[t][0]!;
  if (t !== 'ASSET') reconcilable.value = false;
  const parent = accounts.value.find((a) => a.id === parentId.value);
  if (parent && parent.type !== t) parentId.value = null;
});

const frozen = computed(() => Boolean(existing.value?.hasPostings || existing.value?.role));
const typeOptions = (Object.keys(ACCOUNT_TYPE_LABELS) as FinancialAccountType[]).map((t) => ({ value: t, title: ACCOUNT_TYPE_LABELS[t] }));
const groupOptions = computed(() => REPORT_GROUPS[type.value].map((g) => ({ value: g, title: GROUP_LABELS[g] })));
const parentOptions = computed(() =>
  accounts.value
    .filter((a) => a.type === type.value && a.isActive && a.id !== existing.value?.id)
    .map((a) => ({ value: a.id, title: `${a.code} ${a.name}` })),
);

function validate(): boolean {
  fieldErrors.value = {};
  if (!/^\d{3,10}(\.\d{1,4})?$/.test(code.value.trim())) fieldErrors.value.code = 'Kode 3–10 digit, opsional sub-kode seperti 6100.01';
  if (name.value.trim().length < 2) fieldErrors.value.name = 'Nama akun minimal 2 karakter';
  return Object.keys(fieldErrors.value).length === 0;
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  const payload = {
    name: name.value.trim(),
    reportGroup: reportGroup.value,
    parentId: parentId.value,
    reconcilable: type.value === 'ASSET' ? reconcilable.value : false,
    ...(frozen.value ? {} : { code: code.value.trim(), type: type.value }),
  };
  try {
    const saved = existing.value
      ? await accountingApi.updateAccount(existing.value.id, payload)
      : await accountingApi.createAccount({ ...payload, code: code.value.trim(), type: type.value });
    nav.openAccount(saved);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan akun';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  if (existing.value) nav.openAccount(existing.value);
  else router.push('/accounting/accounts');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.code} ${existing.name}` : 'Akun Baru'" subtitle="Akun baru langsung tersedia untuk jurnal manual. Saldo awal dicatat lewat jurnal manual, bukan diisi di sini.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="cancel">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="frozen" type="info" variant="tonal" density="compact" class="mb-4">
        {{ existing?.role ? 'Akun sistem dipakai oleh modul Invoicing.' : 'Akun ini sudah memiliki jurnal yang diposting.' }} Kode dan tipe tidak dapat diubah agar laporan periode lalu tetap konsisten.
      </v-alert>

      <section class="wp-card" aria-label="Data akun">
        <div class="wp-form-grid">
          <v-text-field v-model="code" label="Kode akun *" :disabled="frozen" :error-messages="fieldErrors.code" hint="Contoh: 6150 atau 6100.01" persistent-hint density="comfortable" variant="outlined" maxlength="15" />
          <v-text-field v-model="name" label="Nama akun *" :error-messages="fieldErrors.name" density="comfortable" variant="outlined" maxlength="120" />
          <v-select v-model="type" :items="typeOptions" label="Tipe *" :disabled="frozen" density="comfortable" variant="outlined" />
          <v-select v-model="reportGroup" :items="groupOptions" label="Kelompok laporan" hint="Menentukan posisi di Laba Rugi atau Neraca" persistent-hint density="comfortable" variant="outlined" />
          <v-autocomplete v-model="parentId" :items="parentOptions" label="Akun induk" clearable hint="Hanya untuk pengelompokan; jurnal tetap ke akun ini" persistent-hint density="comfortable" variant="outlined" />
        </div>
        <v-checkbox
          v-if="type === 'ASSET'"
          v-model="reconcilable"
          label="Dapat direkonsiliasi dengan mutasi bank"
          density="compact"
          hide-details
          color="primary"
          class="mt-2"
        />
      </section>
    </template>
  </div>
</template>
