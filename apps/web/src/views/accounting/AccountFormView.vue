<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AccountDto, CashFlowActivity, FinancialAccountType, ReportGroup } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack } from '@/composables/useTabNavigation';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { useAccountingNavigation } from '@/features/accounting/composables/useAccountingNavigation';
import { ACCOUNT_TYPE_LABELS, GROUP_LABELS, REPORT_GROUPS } from '@/features/accounting/accounting.meta';

const route = useRoute();
const router = useRouter();
const nav = useAccountingNavigation();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const existing = ref<AccountDto | null>(null);
const accounts = ref<AccountDto[]>([]);

const code = ref('');
const name = ref('');
const type = ref<FinancialAccountType>('EXPENSE');
const reportGroup = ref<ReportGroup | null>(REPORT_GROUPS.EXPENSE[1]!);
const parentId = ref<string | null>(null);
const reconcilable = ref(false);
const cashFlowActivity = ref<CashFlowActivity | null>(null);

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
      cashFlowActivity.value = a.cashFlowActivity;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The account could not be loaded';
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

const activityOptions = [
  { value: null, title: 'Default (follows the report group)' },
  { value: 'OPERATING', title: 'Operating activities' },
  { value: 'INVESTING', title: 'Investing activities' },
  { value: 'FINANCING', title: 'Financing activities' },
];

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
  if (!/^\d{3,10}(\.\d{1,4})?$/.test(code.value.trim())) fieldErrors.value.code = '3–10 digits, with an optional sub-code such as 6100.01';
  if (name.value.trim().length < 2) fieldErrors.value.name = 'The account name needs at least 2 characters';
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
    cashFlowActivity: cashFlowActivity.value,
    ...(frozen.value ? {} : { code: code.value.trim(), type: type.value }),
  };
  try {
    const saved = existing.value
      ? await accountingApi.updateAccount(existing.value.id, payload)
      : await accountingApi.createAccount({ ...payload, code: code.value.trim(), type: type.value });
    nav.openAccount(saved);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The account could not be saved';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  tabBack(() => {
    if (existing.value) nav.openAccount(existing.value);
    else router.push('/accounting/accounts');
  });
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.code} ${existing.name}` : 'New account'" subtitle="A new account is available for journal entries right away. Opening balances are recorded with a journal entry, not here.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="cancel">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="frozen" type="info" variant="tonal" density="compact" class="mb-4">
        {{ existing?.role ? 'This system account is used by Invoicing.' : 'This account already has posted journal entries.' }} The code and type cannot be changed so that past reports stay consistent.
      </v-alert>

      <section class="wp-card" aria-label="Account details">
        <div class="wp-form-grid">
          <v-text-field v-model="code" label="Account code *" :disabled="frozen" :error-messages="fieldErrors.code" hint="For example 6150 or 6100.01" persistent-hint density="comfortable" variant="outlined" maxlength="15" />
          <v-text-field v-model="name" label="Account name *" :error-messages="fieldErrors.name" density="comfortable" variant="outlined" maxlength="120" />
          <v-select v-model="type" :items="typeOptions" label="Type *" :disabled="frozen" density="comfortable" variant="outlined" />
          <v-select v-model="reportGroup" :items="groupOptions" label="Report group" hint="Sets the position in the Profit and Loss or the Balance Sheet" persistent-hint density="comfortable" variant="outlined" />
          <v-select
            v-model="cashFlowActivity"
            :items="activityOptions"
            label="Cash flow activity"
            hint="Where cash moved through this account appears in the Cash Flow Statement"
            persistent-hint
            density="comfortable"
            variant="outlined"
          />
          <v-autocomplete v-model="parentId" :items="parentOptions" label="Parent account" clearable hint="For grouping only; entries still post to this account" persistent-hint density="comfortable" variant="outlined" />
        </div>
        <v-checkbox
          v-if="type === 'ASSET'"
          v-model="reconcilable"
          label="Can be reconciled with bank statement lines"
          density="compact"
          hide-details
          color="primary"
          class="mt-2"
        />
      </section>
    </template>
  </div>
</template>
