<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import type { AccountDto, JournalConfigDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';

const openInvoicing = useTabNavigation('invoicing');
const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('accounting.journals.manage'));

const journals = useRequest(() => accountingApi.getJournals());
const accounts = ref<AccountDto[]>([]);
const policy = useRequest(() => accountingApi.getMatchPolicy());
onMounted(async () => {
  await Promise.all([journals.run(), policy.run()]);
  accounts.value = await accountingApi.getAccounts({ type: 'ASSET' });
});

const error = ref<string | null>(null);
const notice = ref<string | null>(null);

const TYPE_LABELS: Record<JournalConfigDto['type'], string> = { SALES: 'Sales', PURCHASE: 'Purchase', CASH: 'Cash', BANK: 'Bank', GENERAL: 'General' };
const SYSTEM = ['INV', 'BILL', 'MISC'];
const journalColumns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '90px' },
  { key: 'name', label: 'Journal name' },
  { key: 'type', label: 'Type', width: '110px' },
  { key: 'defaultAccountCode', label: 'Bank/cash account', width: '260px' },
  { key: 'entryCount', label: 'Entries', width: '90px' },
  { key: 'isActive', label: 'Active', width: '90px' },
];
const cashAccountOptions = computed(() => accounts.value.filter((a) => a.isActive && !a.isControlAccount).map((a) => ({ value: a.id, title: `${a.code} ${a.name}` })));

const savingJournal = ref<string | null>(null);
async function updateJournal(j: JournalConfigDto, payload: { name?: string; defaultAccountId?: string; isActive?: boolean }) {
  error.value = notice.value = null;
  savingJournal.value = j.id;
  try {
    journals.data.value = await accountingApi.updateJournal(j.id, payload);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The journal could not be updated';
    await journals.run();
  } finally {
    savingJournal.value = null;
  }
}

// Inline rename
const editing = ref<string | null>(null);
const editName = ref('');
function startRename(j: JournalConfigDto) {
  if (!canManage.value) return;
  editing.value = j.id;
  editName.value = j.name;
}
async function saveRename(j: JournalConfigDto) {
  if (editName.value.trim().length < 2) return;
  await updateJournal(j, { name: editName.value.trim() });
  editing.value = null;
}

// Three-way matching policy
const qtyTolerance = ref(0);
const priceTolerance = ref(0);
const blockPosting = ref(true);
const requirePurchaseOrder = ref(false);
watch(
  () => policy.data.value,
  (p) => {
    if (!p) return;
    qtyTolerance.value = Number(p.quantityTolerancePercent);
    priceTolerance.value = Number(p.priceTolerancePercent);
    blockPosting.value = p.blockPosting;
    requirePurchaseOrder.value = p.requirePurchaseOrder;
  },
);
const savingPolicy = ref(false);
async function savePolicy() {
  error.value = notice.value = null;
  const valid = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100;
  if (!valid(qtyTolerance.value) || !valid(priceTolerance.value)) {
    error.value = 'Tolerances must be between 0 and 100 percent.';
    return;
  }
  savingPolicy.value = true;
  try {
    policy.data.value = await accountingApi.updateMatchPolicy({
      quantityTolerancePercent: qtyTolerance.value,
      priceTolerancePercent: priceTolerance.value,
      blockPosting: blockPosting.value,
      requirePurchaseOrder: requirePurchaseOrder.value,
    });
    notice.value = 'The matching policy is saved. It applies to bills posted from now on.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The policy could not be saved';
  } finally {
    savingPolicy.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Configuration" subtitle="Journals, bank and cash accounts and the three-way matching policy of the active company." />

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>

    <h2 class="wp-section-title">Journals</h2>
    <DataTable :columns="journalColumns" :rows="journals.data.value ?? []" :loading="journals.loading.value" hide-pagination :clickable-rows="false" class="mb-2">
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }">
        <div v-if="editing === item.id" class="inline-edit">
          <v-text-field v-model="editName" density="compact" variant="outlined" hide-details autofocus aria-label="Journal name" maxlength="60" @keydown.enter="saveRename(item)" @keydown.esc="editing = null" />
          <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="savingJournal === item.id" @click="saveRename(item)">Save</v-btn>
          <v-btn size="small" variant="text" class="text-none" @click="editing = null">Discard</v-btn>
        </div>
        <button v-else type="button" class="rename" :disabled="!canManage" @click="startRename(item)">
          {{ item.name }}<v-icon v-if="canManage" icon="mdi-pencil-outline" size="14" class="ml-1" />
        </button>
      </template>
      <template #cell:type="{ item }">{{ TYPE_LABELS[item.type as JournalConfigDto['type']] }}</template>
      <template #cell:defaultAccountCode="{ item }">
        <v-select
          v-if="item.type === 'CASH' || item.type === 'BANK'"
          :model-value="item.defaultAccountId"
          :items="cashAccountOptions"
          :disabled="!canManage || savingJournal === item.id"
          density="compact"
          variant="outlined"
          hide-details
          aria-label="Bank/cash account"
          @update:model-value="(v: string) => v && updateJournal(item, { defaultAccountId: v })"
        />
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:entryCount="{ item }"><span class="wp-num">{{ item.entryCount }}</span></template>
      <template #cell:isActive="{ item }">
        <v-switch
          :model-value="item.isActive"
          :disabled="!canManage || SYSTEM.includes(item.code) || savingJournal === item.id"
          color="primary"
          density="compact"
          hide-details
          inset
          :aria-label="`Journal ${item.code} active`"
          :title="SYSTEM.includes(item.code) ? 'System journals are always active' : undefined"
          @update:model-value="(v: boolean | null) => updateJournal(item, { isActive: Boolean(v) })"
        />
      </template>
    </DataTable>
    <p class="wp-hint mb-6">
      New bank and cash journals are created in
      <a href="#" class="link" @click.prevent="openInvoicing('/invoicing/configuration', 'Configuration', 'mdi-cog-outline', 'configuration')">Invoicing configuration</a>.
      The bank/cash account cannot be changed once the journal has active reconciliations.
    </p>

    <h2 class="wp-section-title">Three-way matching</h2>
    <section class="wp-card" aria-label="Matching policy">
      <div class="wp-form-grid">
        <v-text-field v-model.number="qtyTolerance" type="number" min="0" max="100" step="0.01" suffix="%" label="Quantity tolerance" hint="Accepted difference between the billed and the received quantity" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
        <v-text-field v-model.number="priceTolerance" type="number" min="0" max="100" step="0.01" suffix="%" label="Price tolerance" hint="Accepted difference between the bill price and the PO price" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
      </div>
      <v-checkbox v-model="blockPosting" label="Block posting of mismatching bills until approved" density="compact" hide-details color="primary" class="mt-3" :disabled="!canManage" />
      <v-checkbox v-model="requirePurchaseOrder" label="Require a PO for vendor bills with products" density="compact" hide-details color="primary" :disabled="!canManage" />
      <div v-if="canManage" class="wp-toolbar mt-3">
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="savingPolicy" @click="savePolicy">Save policy</v-btn>
      </div>
      <p v-else class="wp-hint mt-3">Only users with the accounting.journals.manage permission can change the configuration.</p>
    </section>
  </div>
</template>

<style scoped>
.inline-edit {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rename {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.rename:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.rename:disabled {
  cursor: default;
}
</style>
