<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CostingMethod, ValuationMode } from '@nusa-erp/core-manifest';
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

const categoryId = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(categoryId.value));

const name = ref('');
const code = ref('');
const parentId = ref<string | null>(null);
const costingMethod = ref<CostingMethod>('AVCO');
const valuationMode = ref<ValuationMode>('AUTOMATED');

const costingMethodOptions = [
  { value: 'AVCO', title: 'Average Cost (AVCO) — Weighted average recalculated on goods receipt' },
  { value: 'FIFO', title: 'First-In, First-Out (FIFO) — Consumes earliest cost layers first' },
  { value: 'STANDARD', title: 'Standard Price — Fixed cost based on product cost price' },
];

const valuationModeOptions = [
  { value: 'AUTOMATED', title: 'Automated (Perpetual) — Posts STK journal entries automatically' },
  { value: 'MANUAL', title: 'Manual (Periodic) — Tracks cost layers without automatic GL entries' },
];
const loadedName = ref('');
const loading = ref(false);
const notFound = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

// A category cannot be its own parent
const parentOptions = computed(() =>
  productsStore.categories
    .filter((c) => c.id !== categoryId.value)
    .map((c) => ({ id: c.id, title: c.code ? `${c.completeName || c.name} (${c.code})` : c.completeName || c.name })),
);

onMounted(async () => {
  loading.value = true;
  await productsStore.fetchCategories();
  if (isEdit.value) {
    const cat = productsStore.categories.find((c) => c.id === categoryId.value);
    if (cat) {
      name.value = cat.name;
      code.value = cat.code || '';
      parentId.value = cat.parentId || null;
      costingMethod.value = cat.costingMethod || 'AVCO';
      valuationMode.value = cat.valuationMode || 'AUTOMATED';
      loadedName.value = cat.name;
      workspace.updateTabTitle(`products:category-edit:${cat.id}`, `Edit ${cat.name}`);
    } else {
      notFound.value = true;
    }
  }
  loading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch([name, code, parentId, costingMethod, valuationMode], () => (isDirty.value = true));

function back() {
  open('/products/categories', 'Product Categories', 'mdi-shape-outline', 'categories');
}

// Discard returns where the form was opened from; otherwise to the category list
const tabBack = useTabBack();
function leave() {
  tabBack(back);
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Enter the category name';
  if (Object.keys(errors.value).length) return;

  const saved = isEdit.value
    ? await productsStore.updateCategory(categoryId.value!, {
        name: name.value.trim(),
        code: code.value.trim() || null,
        parentId: parentId.value || null,
        costingMethod: costingMethod.value,
        valuationMode: valuationMode.value,
      })
    : await productsStore.createCategory({
        name: name.value.trim(),
        code: code.value.trim() || undefined,
        parentId: parentId.value || undefined,
        costingMethod: costingMethod.value,
        valuationMode: valuationMode.value,
      });

  if (!saved) {
    error.value = productsStore.error || 'Could not save the category';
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
  <div class="wp-page category-form">
    <PageHeader :title="isEdit ? `Edit category ${loadedName}`.trim() : 'New category'" subtitle="A category can have a parent to build a nested structure.">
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

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This category was not found or was deleted.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Category name *" :error-messages="errors.name" maxlength="120" />
        <v-text-field v-model="code" label="Code" hint="Optional, for example FURN or ELEC" persistent-hint />
      </div>
      <v-select
        v-model="parentId"
        :items="parentOptions"
        item-title="title"
        item-value="id"
        label="Parent category"
        hint="Leave empty for a top-level category"
        persistent-hint
        clearable
        class="mt-2"
      />
      <div class="wp-form-grid mt-4">
        <v-select
          v-model="costingMethod"
          :items="costingMethodOptions"
          item-title="title"
          item-value="value"
          label="Costing method"
          hint="Determines how unit cost and COGS are calculated when stock moves"
          persistent-hint
        />
        <v-select
          v-model="valuationMode"
          :items="valuationModeOptions"
          item-title="title"
          item-value="value"
          label="Inventory valuation"
          hint="Automated mode posts perpetual inventory & COGS entries to journal STK"
          persistent-hint
        />
      </div>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Changes to this category are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.category-form {
  padding: 20px var(--erp-page-pad);
}

.category-form > * {
  width: 100%;
}
</style>
