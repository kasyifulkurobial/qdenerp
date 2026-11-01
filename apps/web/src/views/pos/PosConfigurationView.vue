<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { JournalConfigDto, PosPaymentMethodDto, PosPaymentType, PosRegisterDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { METHOD_TYPE_LABELS } from '@/features/pos/pos.meta';

const auth = useAuthStore();
const nav = usePosNavigation();
const canManage = computed(() => auth.hasPermission('pos.config.manage'));

const registers = useRequest(() => posApi.getRegisters());
const methods = useRequest(() => posApi.getPaymentMethods());
const journals = ref<JournalConfigDto[]>([]);
onMounted(async () => {
  await Promise.all([registers.run(), methods.run()]);
  if (canManage.value) journals.value = await accountingApi.getJournals().catch(() => []);
});

const registerColumns: DataTableColumn[] = [
  { key: 'code', label: 'Code', width: '100px' },
  { key: 'name', label: 'Register' },
  { key: 'warehouseName', label: 'Stock location', width: '240px' },
  { key: 'cashJournalCode', label: 'Cash journal', width: '110px' },
  { key: 'maxDiscountPercent', label: 'Max. discount', width: '120px' },
  { key: 'differenceAccountCode', label: 'Difference account', width: '130px' },
  { key: 'isActive', label: 'Status', width: '100px' },
];
const methodColumns: DataTableColumn[] = [
  { key: 'name', label: 'Method' },
  { key: 'type', label: 'Type', width: '260px' },
  { key: 'journalCode', label: 'Journal', width: '140px' },
  { key: 'isActive', label: 'Active', width: '90px' },
];

// Payment method editor (inline: a short form, not a CRUD modal)
const editing = ref<PosPaymentMethodDto | null>(null);
const formOpen = ref(false);
const mName = ref('');
const mType = ref<PosPaymentType>('BANK_TRANSFER');
const mJournal = ref<string | null>(null);
const mActive = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

const bankJournals = computed(() => journals.value.filter((j) => (j.type === 'BANK' || j.type === 'CASH') && j.isActive && j.defaultAccountId).map((j) => ({ value: j.id, title: `${j.code}, ${j.name}` })));
const typeOptions = (Object.keys(METHOD_TYPE_LABELS) as PosPaymentType[]).map((t) => ({ value: t, title: METHOD_TYPE_LABELS[t] }));

function startEdit(m: PosPaymentMethodDto | null) {
  if (!canManage.value) return;
  editing.value = m;
  mName.value = m?.name ?? '';
  mType.value = m?.type ?? 'BANK_TRANSFER';
  mJournal.value = m?.journalId ?? bankJournals.value[0]?.value ?? null;
  mActive.value = m?.isActive ?? true;
  error.value = null;
  formOpen.value = true;
}

async function saveMethod() {
  error.value = null;
  if (mName.value.trim().length < 2) {
    error.value = 'Enter the method name';
    return;
  }
  if (mType.value !== 'CASH' && !mJournal.value) {
    error.value = 'A bank transfer/QRIS method needs a bank journal';
    return;
  }
  saving.value = true;
  const payload = { name: mName.value.trim(), type: mType.value, journalId: mType.value === 'CASH' ? null : mJournal.value, isActive: mActive.value };
  try {
    methods.data.value = editing.value ? await posApi.updatePaymentMethod(editing.value.id, payload) : await posApi.createPaymentMethod(payload);
    formOpen.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The method could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Configuration" subtitle="Registers (drawer and stock location) and payment methods. There is no payment gateway connection: bank transfers and QRIS are confirmed manually." />

    <div class="head-row">
      <h2 class="wp-section-title mb-0">Registers</h2>
      <v-btn v-if="canManage" size="small" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="nav.openRegisterForm()">New register</v-btn>
    </div>
    <v-alert v-if="registers.error.value" type="error" variant="tonal" density="compact" class="my-3">{{ registers.error.value }}</v-alert>
    <DataTable
      :columns="registerColumns"
      :rows="registers.data.value ?? []"
      :loading="registers.loading.value"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-cash-register"
      empty-title="No registers yet"
      empty-description="Create the first register: choose the warehouse, stock location and drawer cash journal."
      class="mt-3 mb-6"
      @row-click="(r: PosRegisterDto) => nav.openRegisterForm(r)"
    >
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:warehouseName="{ item }">{{ item.warehouseName }} <span class="wp-muted">· {{ item.stockLocationCode }}</span></template>
      <template #cell:maxDiscountPercent="{ item }"><span class="wp-num">{{ Number(item.maxDiscountPercent) }}%</span></template>
      <template #cell:differenceAccountCode="{ item }"><span class="wp-muted">{{ item.differenceAccountCode ?? 'Not set' }}</span></template>
      <template #cell:isActive="{ item }"><span :class="item.isActive ? 'wp-ok' : 'wp-muted'">{{ item.isActive ? 'Active' : 'Inactive' }}</span></template>
    </DataTable>

    <div class="head-row">
      <h2 class="wp-section-title mb-0">Payment methods</h2>
      <v-btn v-if="canManage" size="small" variant="outlined" color="primary" class="text-none" prepend-icon="mdi-plus" @click="startEdit(null)">New method</v-btn>
    </div>

    <section v-if="formOpen" class="wp-card mt-3" aria-label="Payment method">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ error }}</v-alert>
      <div class="wp-form-grid">
        <v-text-field v-model="mName" label="Name *" density="comfortable" variant="outlined" maxlength="60" />
        <v-select v-model="mType" :items="typeOptions" label="Type *" density="comfortable" variant="outlined" />
        <v-select v-if="mType !== 'CASH'" v-model="mJournal" :items="bankJournals" label="Bank journal *" hint="Money received is debited to this journal's account" persistent-hint density="comfortable" variant="outlined" />
        <v-switch v-model="mActive" label="Active" color="primary" inset hide-details />
      </div>
      <p v-if="mType === 'QRIS'" class="wp-hint">Use your business's own registered static QRIS. The system does not generate QRIS codes and does not receive payment status automatically.</p>
      <div class="wp-toolbar mt-3">
        <v-spacer />
        <v-btn variant="text" class="text-none" :disabled="saving" @click="formOpen = false">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" :loading="saving" @click="saveMethod">Save</v-btn>
      </div>
    </section>

    <DataTable
      :columns="methodColumns"
      :rows="methods.data.value ?? []"
      :loading="methods.loading.value"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-cash-multiple"
      empty-title="No methods yet"
      empty-description="The default cash, bank transfer and QRIS methods are created automatically the first time this page is opened."
      class="mt-3"
      @row-click="startEdit"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:type="{ item }">{{ METHOD_TYPE_LABELS[item.type as PosPaymentType] }}</template>
      <template #cell:journalCode="{ item }"><span class="wp-muted">{{ item.type === 'CASH' ? 'Register cash journal' : item.journalCode ?? '—' }}</span></template>
      <template #cell:isActive="{ item }"><span :class="item.isActive ? 'wp-ok' : 'wp-muted'">{{ item.isActive ? 'Yes' : 'No' }}</span></template>
    </DataTable>
    <p v-if="!canManage" class="wp-hint mt-2">Only users with the pos.config.manage permission can change the configuration.</p>
  </div>
</template>

<style scoped>
.head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
</style>
