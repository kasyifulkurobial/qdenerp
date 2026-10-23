<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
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
      loadedName.value = u.name;
      workspace.updateTabTitle(`products:uom-edit:${u.id}`, `Ubah ${u.name}`);
    } else {
      notFound.value = true;
    }
  } else {
    categoryId.value = productsStore.uomCategories[0]?.id || '';
  }
  loading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch([categoryId, name, symbol, factor, precision, isBaseUnit], () => (isDirty.value = true));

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
  open('/products/uom', 'Satuan Ukuran (UoM)', 'mdi-scale-balance', 'uom');
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!categoryId.value) errors.value.categoryId = 'Kategori satuan wajib dipilih';
  if (!name.value.trim()) errors.value.name = 'Nama satuan wajib diisi';
  if (!symbol.value.trim()) errors.value.symbol = 'Simbol satuan wajib diisi';
  const factorNum = parseFloat(factor.value);
  if (isNaN(factorNum) || factorNum <= 0) errors.value.factor = 'Faktor konversi harus berupa angka positif lebih dari nol';
  if (Object.keys(errors.value).length) return;

  const saved = isEdit.value
    ? await productsStore.updateUom(uomId.value!, {
        name: name.value.trim(),
        symbol: symbol.value.trim(),
        conversionFactor: factor.value,
        roundingPrecision: precision.value,
      })
    : await productsStore.createUom({
        categoryId: categoryId.value,
        name: name.value.trim(),
        symbol: symbol.value.trim(),
        conversionFactor: factor.value,
        roundingPrecision: precision.value,
        isBaseUnit: isBaseUnit.value,
      });

  if (!saved) {
    error.value = productsStore.error || 'Gagal menyimpan satuan';
    return;
  }
  isDirty.value = false;
  back();
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else back();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  back();
}
</script>

<template>
  <div class="wp-page uom-form">
    <PageHeader :title="isEdit ? `Ubah satuan ${loadedName}`.trim() : 'Satuan baru'" subtitle="Faktor konversi menyatakan berapa satuan dasar dalam satu satuan ini.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="productsStore.isSaving" @click="discard">Batal</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="productsStore.isSaving"
          :disabled="loading || notFound"
          @click="save"
        >
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">Satuan ini tidak ditemukan.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Satuan</h2>
        <div class="wp-form-grid">
          <v-select
            v-model="categoryId"
            :items="categoryOptions"
            item-title="title"
            item-value="id"
            label="Kategori satuan *"
            :disabled="isEdit"
            :hint="isEdit ? 'Kategori tidak dapat diubah setelah satuan dibuat' : undefined"
            :persistent-hint="isEdit"
            :error-messages="errors.categoryId"
          />
          <v-text-field v-model="name" label="Nama satuan *" :error-messages="errors.name" />
          <v-text-field v-model="symbol" label="Simbol *" hint="Contoh: dozen, rim" persistent-hint :error-messages="errors.symbol" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Konversi</h2>
        <div class="wp-form-grid">
          <v-text-field
            :model-value="factor"
            label="Faktor terhadap satuan dasar *"
            inputmode="decimal"
            :hint="`1 ${symbol || 'satuan'} = ${factor || 'X'} satuan dasar`"
            persistent-hint
            :error-messages="errors.factor"
            @keydown="onPositiveDecimalKeydown"
            @update:model-value="(v: string) => (factor = decimalOnly(v))"
          />
          <v-text-field
            :model-value="precision"
            label="Presisi pembulatan"
            inputmode="decimal"
            @keydown="onPositiveDecimalKeydown"
            @update:model-value="(v: string) => (precision = decimalOnly(v))"
          />
        </div>
        <v-checkbox
          v-if="!isEdit"
          v-model="isBaseUnit"
          label="Jadikan satuan dasar untuk kategori ini"
          hint="Setiap kategori hanya memiliki satu satuan dasar, dengan faktor tepat 1.0."
          persistent-hint
          color="primary"
          class="mt-2"
        />
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada satuan ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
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
