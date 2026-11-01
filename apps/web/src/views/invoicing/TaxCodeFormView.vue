<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { computeTaxedLine, describeTaxRule, type TaxCodeDto, type TaxScope } from '@nusa-erp/core-manifest';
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
const scope = ref<TaxScope>('SALE');
const rate = ref<number | null>(12);
const dppNumerator = ref<number | null>(11);
const dppDenominator = ref<number | null>(12);
const priceIncluded = ref(false);
const isActive = ref(true);
const inUse = ref(false);

const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<Record<string, string>>({});
const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);
watch([code, name, scope, rate, dppNumerator, dppDenominator, priceIncluded, isActive], () => (isDirty.value = true));

const scopeItems = [
  { value: 'SALE', title: 'Sales (output VAT, PPN Keluaran)' },
  { value: 'PURCHASE', title: 'Purchases (input VAT, PPN Masukan)' },
];

const rule = computed(() => ({ rate: rate.value ?? 0, dppNumerator: dppNumerator.value || 1, dppDenominator: dppDenominator.value || 1, priceIncluded: priceIncluded.value }));
/** Worked example with the same calculation the documents use. */
const example = computed(() => {
  try {
    return computeTaxedLine({ quantity: 1, unitPrice: 1_000_000, tax: rule.value });
  } catch {
    return null;
  }
});

onMounted(async () => {
  if (!isEdit.value) return;
  loading.value = true;
  try {
    const found = (await taxesApi.list({ includeInactive: true })).find((c: TaxCodeDto) => c.id === id.value);
    if (!found) throw new Error('Tax code not found');
    code.value = found.code;
    name.value = found.name;
    scope.value = found.scope;
    rate.value = Number(found.rate);
    dppNumerator.value = found.dppNumerator;
    dppDenominator.value = found.dppDenominator;
    priceIncluded.value = found.priceIncluded;
    isActive.value = found.isActive;
    inUse.value = found.inUse;
    workspace.updateTabTitle(`invoicing:tax-edit:${found.id}`, `Edit ${found.code}`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The tax code could not be loaded';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

function validate(): boolean {
  errors.value = {};
  if (!isEdit.value && !/^[A-Za-z0-9-]{2,20}$/.test(code.value.trim())) errors.value.code = '2–20 characters: letters, digits or hyphens';
  if (name.value.trim().length < 2) errors.value.name = 'Name is required';
  if (rate.value === null || rate.value < 0 || rate.value > 100) errors.value.rate = 'Rate must be 0–100%';
  if (!dppNumerator.value || !dppDenominator.value || dppNumerator.value < 1 || dppDenominator.value < 1) errors.value.dpp = 'Numerator and denominator must be at least 1';
  else if (dppNumerator.value > dppDenominator.value) errors.value.dpp = 'The DPP factor cannot be greater than 1';
  return Object.keys(errors.value).length === 0;
}

async function backToSettings() {
  const own = isEdit.value ? `invoicing:tax-edit:${id.value}` : 'invoicing:tax-new';
  const failure = await router.push('/invoicing/configuration');
  if (!failure) workspace.closeTab(own);
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  try {
    const amounts = { scope: scope.value, rate: rate.value!, dppNumerator: dppNumerator.value!, dppDenominator: dppDenominator.value!, priceIncluded: priceIncluded.value };
    if (isEdit.value) {
      await taxesApi.update(id.value!, { name: name.value.trim(), isActive: isActive.value, ...(inUse.value ? {} : amounts) });
    } else {
      await taxesApi.create({ code: code.value.trim().toUpperCase(), name: name.value.trim(), ...amounts });
    }
    isDirty.value = false;
    await backToSettings();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The tax code could not be saved';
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
    <PageHeader :title="isEdit ? `Edit tax code ${code}` : 'New tax code'" subtitle="Rate and DPP are copied to every document line when it is created; later changes do not alter existing documents.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <form v-else class="wp-card tax-form" novalidate @submit.prevent="save">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="inUse" type="info" variant="tonal" density="compact" class="mb-4">
        This code is already used on documents. Its rate, DPP and type are locked; create a new code when the rule changes.
      </v-alert>

      <section class="wp-doc-section" aria-labelledby="tax-identity">
        <h2 id="tax-identity" class="wp-doc-section-title">Identity</h2>
        <div class="wp-form-grid">
          <v-text-field
            v-model="code"
            label="Code *"
            density="comfortable"
            variant="outlined"
            maxlength="20"
            :disabled="isEdit"
            :hint="isEdit ? 'The code cannot be changed' : 'For example PPN12-LUX'"
            persistent-hint
            :error-messages="errors.code"
            @update:model-value="(v: string) => (code = v.toUpperCase())"
          />
          <v-text-field v-model="name" label="Name *" density="comfortable" variant="outlined" maxlength="100" hint="Shown on document lines and the PDF" persistent-hint :error-messages="errors.name" />
          <v-select v-model="scope" :items="scopeItems" label="Type *" density="comfortable" variant="outlined" :disabled="inUse" />
        </div>
        <v-switch v-if="isEdit" v-model="isActive" color="primary" inset label="Active (can be selected on new documents)" hide-details class="mt-2" />
      </section>

      <section class="wp-doc-section" aria-labelledby="tax-rule">
        <h2 id="tax-rule" class="wp-doc-section-title">Calculation</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="rate" type="number" min="0" max="100" step="0.01" label="Rate (%) *" density="comfortable" variant="outlined" :disabled="inUse" :error-messages="errors.rate" />
          <v-text-field
            v-model.number="dppNumerator"
            type="number"
            min="1"
            label="DPP: numerator *"
            density="comfortable"
            variant="outlined"
            :disabled="inUse"
            hint="PMK 131/2024: 11/12 for non-luxury goods, 1/1 for luxury goods"
            persistent-hint
            :error-messages="errors.dpp"
          />
          <v-text-field v-model.number="dppDenominator" type="number" min="1" label="DPP: denominator *" density="comfortable" variant="outlined" :disabled="inUse" />
        </div>
        <v-checkbox v-model="priceIncluded" color="primary" density="compact" hide-details :disabled="inUse" label="Price includes tax (common at the register or in retail)" class="mt-2" />

        <dl v-if="example" class="wp-facts example" aria-label="Calculation example">
          <div><dt>Example price</dt><dd class="wp-num">{{ formatIdr(example.totalAmount) }}</dd></div>
          <div><dt>Untaxed amount</dt><dd class="wp-num">{{ formatIdr(example.untaxedAmount) }}</dd></div>
          <div><dt>DPP (other value)</dt><dd class="wp-num">{{ formatIdr(example.taxBase) }}</dd></div>
          <div><dt>Tax</dt><dd class="wp-num">{{ formatIdr(example.taxAmount) }}</dd></div>
        </dl>
        <p class="wp-hint mt-2">Rule: {{ describeTaxRule(rule) }}. Tax per line is rounded to whole rupiah.</p>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes to this tax code are not saved."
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
  margin-top: 16px;
}
</style>
