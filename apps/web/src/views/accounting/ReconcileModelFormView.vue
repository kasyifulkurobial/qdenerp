<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AccountDto, JournalConfigDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack } from '@/composables/useTabNavigation';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { formatIdr } from '@/features/accounting/accounting.meta';

/**
 * A reconciliation model: the recipe of the entry that settles a bank statement line nothing else explains (Odoo: "Button to
 * generate counterpart entry"). Percentages are taken of what is left on the line; a model of percentages makes 100%.
 */
const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const id = computed(() => (route.params.id as string | undefined) ?? null);

interface EditLine {
  accountId: string | null;
  label: string;
  amountType: 'PERCENTAGE' | 'FIXED';
  amount: number | null;
}

const name = ref('');
const journalId = ref<string | null>(null);
const isActive = ref(true);
const lines = ref<EditLine[]>([{ accountId: null, label: '', amountType: 'PERCENTAGE', amount: 100 }]);
const accounts = ref<AccountDto[]>([]);
const journals = ref<JournalConfigDto[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

const accountOptions = computed(() =>
  accounts.value.filter((a) => a.isActive && !a.isControlAccount).map((a) => ({ value: a.id, title: `${a.code} ${a.name}` })),
);
const journalOptions = computed(() => [
  { value: null, title: 'All bank and cash journals' },
  ...journals.value.filter((j) => (j.type === 'BANK' || j.type === 'CASH') && j.isActive).map((j) => ({ value: j.id, title: `${j.code}, ${j.name}` })),
]);
const percentTotal = computed(() => (lines.value.every((l) => l.amountType === 'PERCENTAGE') ? lines.value.reduce((s, l) => s + (l.amount ?? 0), 0) : null));

onMounted(async () => {
  try {
    [accounts.value, journals.value] = await Promise.all([accountingApi.getAccounts({}), accountingApi.getJournals()]);
    if (id.value) {
      const m = await accountingApi.getReconcileModel(id.value);
      name.value = m.name;
      journalId.value = m.journalId;
      isActive.value = m.isActive;
      lines.value = m.lines.map((l) => ({ accountId: l.accountId, label: l.label ?? '', amountType: l.amountType, amount: Number(l.amount) }));
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The model could not be loaded';
  } finally {
    loading.value = false;
  }
});

function addLine() {
  lines.value.push({ accountId: null, label: '', amountType: 'FIXED', amount: null });
}

async function save() {
  error.value = null;
  if (name.value.trim().length < 2) return void (error.value = 'Give the model a name');
  if (lines.value.some((l) => !l.accountId || !l.amount || l.amount <= 0)) return void (error.value = 'Every line needs an account and an amount');
  if (percentTotal.value !== null && Math.abs(percentTotal.value - 100) > 0.001) return void (error.value = `The percentages add up to ${percentTotal.value}%, they must add up to 100%`);
  saving.value = true;
  const payload = {
    name: name.value.trim(),
    journalId: journalId.value,
    lines: lines.value.map((l) => ({ accountId: l.accountId!, label: l.label.trim() || null, amountType: l.amountType, amount: l.amount! })),
  };
  try {
    if (id.value) await accountingApi.updateReconcileModel(id.value, { ...payload, isActive: isActive.value });
    else await accountingApi.createReconcileModel(payload);
    tabBack(() => router.push('/accounting/configuration'));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The model could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="id ? 'Edit reconciliation model' : 'New reconciliation model'" subtitle="The entry that settles a bank statement line nothing else explains: bank charges, interest, rounding.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/accounting/configuration'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <section class="wp-card mb-4">
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Name *" density="comfortable" variant="outlined" maxlength="120" />
        <v-select v-model="journalId" :items="journalOptions" label="Bank or cash journal" hint="The model is only offered on the statement lines of this journal" persistent-hint density="comfortable" variant="outlined" />
      </div>
      <v-checkbox v-if="id" v-model="isActive" label="Active" density="compact" hide-details color="primary" class="mt-2" />
    </section>

    <section class="wp-card">
      <h2 class="wp-section-title">Counterpart lines</h2>
      <p class="wp-hint mb-3">
        The bank account is debited or credited for what is left on the statement line, and these lines take the other side. A percentage is
        taken of what is left on the line; a fixed amount has to make the whole line when the model is applied.
      </p>
      <div class="table-scroll">
        <table class="lines">
          <thead>
            <tr><th>Account *</th><th>Label</th><th>Amount type</th><th>Amount *</th><th /></tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in lines" :key="i">
              <td class="acc"><v-select v-model="l.accountId" :items="accountOptions" density="compact" variant="outlined" hide-details aria-label="Account" /></td>
              <td><v-text-field v-model="l.label" density="compact" variant="outlined" hide-details maxlength="120" aria-label="Label" /></td>
              <td class="typ">
                <v-select v-model="l.amountType" :items="[{ value: 'PERCENTAGE', title: 'Percentage' }, { value: 'FIXED', title: 'Fixed amount' }]" density="compact" variant="outlined" hide-details aria-label="Amount type" />
              </td>
              <td class="amt">
                <v-text-field v-model.number="l.amount" type="number" min="0" step="any" :suffix="l.amountType === 'PERCENTAGE' ? '%' : undefined" :prefix="l.amountType === 'FIXED' ? 'Rp' : undefined" density="compact" variant="outlined" hide-details aria-label="Amount" />
              </td>
              <td class="act">
                <v-btn v-if="lines.length > 1" icon="mdi-delete-outline" size="small" variant="text" aria-label="Remove line" @click="lines.splice(i, 1)" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="wp-toolbar mt-3">
        <v-btn variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-plus" @click="addLine">Add a line</v-btn>
        <v-spacer />
        <span v-if="percentTotal !== null" class="wp-muted">Total {{ percentTotal }}%</span>
        <span v-else class="wp-muted">Fixed amounts: {{ formatIdr(lines.filter((l) => l.amountType === 'FIXED').reduce((s, l) => s + (l.amount ?? 0), 0)) }} plus the percentages</span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines {
  width: 100%;
  min-width: 720px;
  border-collapse: collapse;
  font-size: 13px;
}

.lines th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines td {
  padding: 8px 12px;
  border-top: 1px solid var(--erp-divider);
}

.acc {
  width: 300px;
}

.typ {
  width: 180px;
}

.amt {
  width: 180px;
}

.act {
  width: 56px;
}
</style>
