<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  computeTaxedLine,
  describeWithholdingTax,
  type TaxScope,
  type WithholdingTaxCodeDto,
  type WithholdingTaxType,
} from '@nusa-erp/core-manifest';
import { taxesApi } from '@/features/taxes/taxes.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

const code = ref('');
const name = ref('');
const taxType = ref<WithholdingTaxType>('PPH_23');
const taxObjectCode = ref('24-104-01');
const scope = ref<TaxScope>('PURCHASE');
const rate = ref<number | null>(2);
const isActive = ref(true);
const inUse = ref(false);

const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<Record<string, string>>({});
const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);
watch([code, name, taxType, taxObjectCode, scope, rate, isActive], () => (isDirty.value = true));

const taxTypeItems = [
  { value: 'PPH_23', title: 'PPh Pasal 23 (Jasa, Sewa Alat, Royalti)' },
  { value: 'PPH_4_2', title: 'PPh Final Pasal 4(2) (Sewa Tanah/Bangunan, Konstruksi)' },
  { value: 'PPH_21', title: 'PPh Pasal 21 (Bukan Pegawai / Tenaga Ahli)' },
  { value: 'PPH_22', title: 'PPh Pasal 22 (Pemungut / Impor / Bendahara)' },
];

const scopeItems = [
  { value: 'PURCHASE', title: 'Purchases (withheld from Vendor Bill → Utang PPh)' },
  { value: 'SALE', title: 'Sales (withheld by Customer on Invoice → Prepaid PPh)' },
];

const rule = computed(() => ({ rate: String(rate.value ?? 0), taxType: taxType.value, taxObjectCode: taxObjectCode.value }));
const example = computed(() => {
  try {
    return computeTaxedLine({
      quantity: 1,
      unitPrice: 10_000_000,
      tax: { rate: 12, dppNumerator: 11, dppDenominator: 12, priceIncluded: false },
      withholdingTax: rule.value,
    });
  } catch {
    return null;
  }
});

onMounted(async () => {
  if (!isEdit.value) return;
  loading.value = true;
  try {
    const found = (await taxesApi.listWithholding({ includeInactive: true })).find(
      (c: WithholdingTaxCodeDto) => c.id === id.value,
    );
    if (!found) throw new Error('Withholding tax code not found');
    code.value = found.code;
    name.value = found.name;
    taxType.value = found.taxType;
    taxObjectCode.value = found.taxObjectCode;
    scope.value = found.scope;
    rate.value = Number(found.rate);
    isActive.value = found.isActive;
    inUse.value = found.inUse;
    workspace.updateTabTitle(`invoicing:wht-edit:${found.id}`, `Edit ${found.code}`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The withholding tax code could not be loaded';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

function validate(): boolean {
  errors.value = {};
  if (!isEdit.value && !/^[A-Za-z0-9-]{2,30}$/.test(code.value.trim())) {
    errors.value.code = '2–30 characters: letters, digits or hyphens';
  }
  if (name.value.trim().length < 2) errors.value.name = 'Name is required';
  if (taxObjectCode.value.trim().length < 2) errors.value.taxObjectCode = 'Kode Objek Pajak is required (e.g. 24-104-01)';
  if (rate.value === null || rate.value < 0 || rate.value > 100) errors.value.rate = 'Rate must be 0–100%';
  return Object.keys(errors.value).length === 0;
}

async function backToSettings() {
  const own = isEdit.value ? `invoicing:wht-edit:${id.value}` : 'invoicing:wht-new';
  const failure = await router.push('/invoicing/configuration');
  if (!failure) workspace.closeTab(own);
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  try {
    const payload = {
      taxType: taxType.value,
      taxObjectCode: taxObjectCode.value.trim(),
      scope: scope.value,
      rate: rate.value!,
    };
    if (isEdit.value) {
      await taxesApi.updateWithholding(id.value!, {
        name: name.value.trim(),
        isActive: isActive.value,
        ...(inUse.value ? {} : payload),
      });
    } else {
      await taxesApi.createWithholding({
        code: code.value.trim().toUpperCase(),
        name: name.value.trim(),
        ...payload,
      });
    }
    isDirty.value = false;
    await backToSettings();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The withholding tax code could not be saved';
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else tabBack(backToSettings);
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  tabBack(backToSettings);
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEdit ? `Edit withholding tax ${code}` : 'New withholding tax (PPh)'"
      subtitle="PPh withholding is calculated on the untaxed gross amount (before PPN) and deducted from the payable or receivable total."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <form v-else class="wp-card tax-form" novalidate @submit.prevent="save">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="inUse" type="info" variant="tonal" density="compact" class="mb-4">
        This code is already used on documents. Its rate, tax type and scope are locked; create a new code when the rule changes.
      </v-alert>

      <section class="wp-doc-section" aria-labelledby="wht-identity">
        <h2 id="wht-identity" class="wp-doc-section-title">Identity & DJP Classification</h2>
        <div class="wp-form-grid">
          <v-text-field
            v-model="code"
            label="Code *"
            density="comfortable"
            variant="outlined"
            maxlength="30"
            :disabled="isEdit"
            :hint="isEdit ? 'The code cannot be changed' : 'For example PPH23-JASA'"
            persistent-hint
            :error-messages="errors.code"
            @update:model-value="(v: string) => (code = v.toUpperCase())"
          />
          <v-text-field
            v-model="name"
            label="Name *"
            density="comfortable"
            variant="outlined"
            maxlength="120"
            hint="Shown on document lines and Bukti Potong"
            persistent-hint
            :error-messages="errors.name"
          />
          <v-select v-model="taxType" :items="taxTypeItems" label="Pasal PPh *" density="comfortable" variant="outlined" :disabled="inUse" />
          <v-text-field
            v-model="taxObjectCode"
            label="Kode Objek Pajak (e-Bupot Unifikasi) *"
            density="comfortable"
            variant="outlined"
            maxlength="30"
            :disabled="inUse"
            hint="e.g. 24-104-01 (Jasa Teknik/Manajemen), 28-403-01 (Sewa Bangunan)"
            persistent-hint
            :error-messages="errors.taxObjectCode"
          />
          <v-select v-model="scope" :items="scopeItems" label="Scope *" density="comfortable" variant="outlined" :disabled="inUse" />
          <v-text-field
            v-model.number="rate"
            type="number"
            min="0"
            max="100"
            step="0.01"
            label="Withholding Rate (%) *"
            density="comfortable"
            variant="outlined"
            :disabled="inUse"
            :error-messages="errors.rate"
          />
        </div>
        <v-switch v-if="isEdit" v-model="isActive" color="primary" inset label="Active (can be selected on new documents)" hide-details class="mt-2" />
      </section>

      <section class="wp-doc-section" aria-labelledby="wht-example">
        <h2 id="wht-example" class="wp-doc-section-title">Worked Example (with PPN 12% DPP 11/12)</h2>
        <dl v-if="example" class="wp-facts example" aria-label="Calculation example">
          <div><dt>Untaxed gross amount (DPP PPh)</dt><dd class="wp-num">{{ formatIdr(example.untaxedAmount) }}</dd></div>
          <div><dt>+ PPN (11/12 × 12%)</dt><dd class="wp-num">{{ formatIdr(example.taxAmount) }}</dd></div>
          <div><dt>− {{ describeWithholdingTax(rule) }}</dt><dd class="wp-num">− {{ formatIdr(example.withholdingTaxAmount) }}</dd></div>
          <div><dt>Net {{ scope === 'PURCHASE' ? 'Payable to Vendor' : 'Receivable from Customer' }}</dt><dd class="wp-num">{{ formatIdr(example.totalAmount) }}</dd></div>
        </dl>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes to this withholding tax code are not saved."
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.tax-form {
  max-width: 960px;
}

.example {
  margin-top: 8px;
}
</style>
