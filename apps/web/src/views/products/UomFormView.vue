<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { CORETAX_UNIT_CODES } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const route = useRoute();
const productsStore = useProductsStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('products');

const uomId = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(uomId.value));

const categoryId = ref('');
const name = ref('');
const symbol = ref('');
const factor = ref('1.0');
const precision = ref('0.001');
const isBaseUnit = ref(false);
const isActive = ref(true);
/** DJP unit code for e-Faktur (Phase 17.3) */
const coretaxUnitCode = ref<string | null>(null);
const coretaxOptions = CORETAX_UNIT_CODES.map((u) => ({ code: u.code, title: `${u.code} — ${u.name}` }));
const loadedName = ref('');
const loading = ref(false);
const notFound = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ categoryId?: string; name?: string; symbol?: string; factor?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

const categoryOptions = computed(() => productsStore.uomCategories.map((c) => ({ id: c.id, title: c.name })));

onMounted(async () => {
  loading.value = true;
  await Promise.all([productsStore.fetchUomCategories(), productsStore.fetchUoms()]);
  if (isEdit.value) {
    const u = productsStore.uoms.find((x) => x.id === uomId.value);
    if (u) {
      categoryId.value = u.categoryId;
      name.value = u.name;
      symbol.value = u.symbol;
      factor.value = u.conversionFactor;
      precision.value = u.roundingPrecision;
      isBaseUnit.value = u.isBaseUnit;
      isActive.value = u.isActive;
      coretaxUnitCode.value = u.coretaxUnitCode;
      loadedName.value = u.name;
      workspace.updateTabTitle(`products:uom-edit:${u.id}`, `Edit ${u.name}`);
    } else {
      notFound.value = true;
    }
  } else {
    categoryId.value = productsStore.uomCategories[0]?.id || '';
  }
  loading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch([categoryId, name, symbol, factor, precision, isBaseUnit, isActive, coretaxUnitCode], () => (isDirty.value = true));

// A base unit always has factor 1.0
watch(isBaseUnit, (base) => {
  if (base && !isEdit.value) factor.value = '1.0';
});

function onPositiveDecimalKeydown(e: KeyboardEvent) {
  if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', 'Enter'].includes(e.key)) return;
  if (e.ctrlKey || e.metaKey) return;
  if (!/^[0-9.]$/.test(e.key)) e.preventDefault();
}

const decimalOnly = (v: string) => (v ?? '').replace(/[^0-9.]/g, '');

function back() {
  open('/products/uom', 'Units of Measure', 'mdi-scale-balance', 'uom');
}

// Discard returns where the form was opened from; otherwise to the unit list
const tabBack = useTabBack();
function leave() {
  tabBack(back);
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!categoryId.value) errors.value.categoryId = 'Select the unit category';
  if (!name.value.trim()) errors.value.name = 'Enter the unit name';
  if (!symbol.value.trim()) errors.value.symbol = 'Enter the unit symbol';
  const factorNum = parseFloat(factor.value);
  if (isNaN(factorNum) || factorNum <= 0) errors.value.factor = 'The conversion factor must be a number greater than zero';
  if (Object.keys(errors.value).length) return;

  const saved = isEdit.value
    ? await productsStore.updateUom(uomId.value!, {
        name: name.value.trim(),
        symbol: symbol.value.trim(),
        conversionFactor: isBaseUnit.value ? '1.0' : factor.value,
        roundingPrecision: precision.value,
        isActive: isBaseUnit.value ? true : isActive.value,
        coretaxUnitCode: coretaxUnitCode.value,
      })
    : await productsStore.createUom({
        categoryId: categoryId.value,
        name: name.value.trim(),
        symbol: symbol.value.trim(),
        conversionFactor: factor.value,
        roundingPrecision: precision.value,
        isBaseUnit: isBaseUnit.value,
        coretaxUnitCode: coretaxUnitCode.value,
      });

  if (!saved) {
    error.value = productsStore.error || 'Could not save the unit';
    return;
  }
  isDirty.value = false;
  back();
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else leave();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  leave();
}
</script>

<template>
  <div class="wp-page uom-form">
    <PageHeader :title="isEdit ? `Edit unit ${loadedName}`.trim() : 'New unit'" subtitle="The conversion factor says how many base units one of this unit holds.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="productsStore.isSaving" @click="discard">Discard</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="productsStore.isSaving"
          :disabled="loading || notFound"
          @click="save"
        >
          Save
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This unit was not found.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Unit</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="categoryId"
            :items="categoryOptions"
            item-title="title"
            item-value="id"
            label="Unit category *"
            :disabled="isEdit"
            :hint="isEdit ? 'The category cannot be changed after the unit is created' : undefined"
            :persistent-hint="isEdit"
            :error-messages="errors.categoryId"
          />
          <v-text-field v-model="name" label="Unit name *" :error-messages="errors.name" />
          <v-text-field v-model="symbol" label="Symbol *" hint="For example: dozen, ream" persistent-hint :error-messages="errors.symbol" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Conversion</h2>
        <div class="wp-form-grid">
          <v-text-field
            :model-value="factor"
            label="Factor to the base unit *"
            inputmode="decimal"
            :disabled="isEdit && isBaseUnit"
            :hint="isEdit && isBaseUnit ? 'Base unit factor is always 1.0' : `1 ${symbol || 'unit'} = ${factor || 'X'} base units`"
            persistent-hint
            :error-messages="errors.factor"
            @keydown="onPositiveDecimalKeydown"
            @update:model-value="(v: string) => (factor = decimalOnly(v))"
          />
          <v-text-field
            :model-value="precision"
            label="Rounding precision"
            inputmode="decimal"
            @keydown="onPositiveDecimalKeydown"
            @update:model-value="(v: string) => (precision = decimalOnly(v))"
          />
        </div>
        <v-checkbox
          v-if="!isEdit"
          v-model="isBaseUnit"
          label="Make this the base unit of the category"
          hint="Each category has exactly one base unit, with a factor of 1.0."
          persistent-hint
          color="primary"
          class="mt-2"
        />
        <v-switch
          v-else-if="!isBaseUnit"
          v-model="isActive"
          label="Active unit of measure"
          hint="Inactive units are hidden when creating new products"
          persistent-hint
          color="primary"
          class="mt-2"
        />
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">e-Faktur</h2>
        <div class="wp-form-grid">
          <v-autocomplete
            v-model="coretaxUnitCode"
            :items="coretaxOptions"
            item-title="title"
            item-value="code"
            label="Coretax unit code"
            clearable
            hint="Unit on the e-Faktur; without a code the invoice uses UM.0033 (Lainnya)"
            persistent-hint
          />
        </div>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Changes to this unit are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.uom-form {
  padding: 20px var(--erp-page-pad);
}

.uom-form > * {
  max-width: 880px;
}
</style>
