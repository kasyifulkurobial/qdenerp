<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { ProductCategoryDto, PutawayRuleDto } from '@nusa-erp/core-manifest';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { productsApiService } from '@/features/products/products.service';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();
const tabBack = useTabBack();
const lookups = useInventoryLookups();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

const existing = ref<PutawayRuleDto | null>(null);
const categories = ref<ProductCategoryDto[]>([]);

type AppliesTo = 'any' | 'category' | 'product';
const appliesTo = ref<AppliesTo>('any');
const locationInId = ref<string | null>(null);
const locationOutId = ref<string | null>(null);
const productId = ref<string | null>(null);
const categoryId = ref<string | null>(null);
const sequence = ref(10);
const isActive = ref(true);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ locationInId?: string; locationOutId?: string; productId?: string; categoryId?: string }>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  try {
    const [, cats] = await Promise.all([lookups.load(), productsApiService.getCategories()]);
    categories.value = cats;
    if (isEdit.value) {
      const rule = await inventoryApi.getPutawayRule(id.value!);
      existing.value = rule;
      locationInId.value = rule.locationInId;
      locationOutId.value = rule.locationOutId;
      productId.value = rule.productId;
      categoryId.value = rule.categoryId;
      appliesTo.value = rule.productId ? 'product' : rule.categoryId ? 'category' : 'any';
      sequence.value = rule.sequence;
      isActive.value = rule.isActive;
      if (rule.productId) await lookups.searchProducts(rule.productSku ?? rule.productName ?? '');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the putaway rule';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([appliesTo, locationInId, locationOutId, productId, categoryId, sequence, isActive], () => {
  if (!loading.value) isDirty.value = true;
});

const internalLocations = computed(() => lookups.locations.value.filter((l) => l.type === 'INTERNAL').map((l) => ({ value: l.id, title: `${l.code} — ${l.name}` })));
// The goods stay inside the location they arrive at: the options are that location and the ones below it
const storeAtOptions = computed(() => {
  if (!locationInId.value) return internalLocations.value;
  const below = new Set<string>();
  const walk = (parent: string) => {
    for (const l of lookups.locations.value) if (l.parentId === parent && l.type === 'INTERNAL' && !below.has(l.id)) { below.add(l.id); walk(l.id); }
  };
  walk(locationInId.value);
  return internalLocations.value.filter((o) => below.has(o.value));
});
const categoryOptions = computed(() => categories.value.filter((c) => c.isActive).map((c) => ({ value: c.id, title: c.name })));
const appliesOptions = [
  { value: 'any', title: 'Any product' },
  { value: 'category', title: 'A product category' },
  { value: 'product', title: 'One product' },
];

watch(locationInId, () => {
  if (locationOutId.value && !storeAtOptions.value.some((o) => o.value === locationOutId.value)) locationOutId.value = null;
});

async function save() {
  errors.value = {};
  error.value = null;
  if (!locationInId.value) errors.value.locationInId = 'Choose the location the goods arrive at';
  if (!locationOutId.value) errors.value.locationOutId = 'Choose where to store them';
  if (appliesTo.value === 'product' && !productId.value) errors.value.productId = 'Choose the product';
  if (appliesTo.value === 'category' && !categoryId.value) errors.value.categoryId = 'Choose the category';
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const payload = {
      locationInId: locationInId.value!,
      locationOutId: locationOutId.value!,
      productId: appliesTo.value === 'product' ? productId.value : null,
      categoryId: appliesTo.value === 'category' ? categoryId.value : null,
      sequence: Number(sequence.value) || 10,
      isActive: isActive.value,
    };
    if (isEdit.value) await inventoryApi.updatePutawayRule(id.value!, payload);
    else await inventoryApi.createPutawayRule(payload);
    isDirty.value = false;
    nav.open('/inventory/putaway-rules', 'Putaway Rules', 'mdi-arrow-down-box', 'putaway-rules');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not save the putaway rule';
  } finally {
    saving.value = false;
  }
}

const guardUnsaved = (to: RouteLocationNormalized) => {
  if (!isDirty.value) return true;
  pendingTarget = to.fullPath;
  discardOpen.value = true;
  return false;
};
onBeforeRouteLeave(guardUnsaved);
onBeforeRouteUpdate(guardUnsaved);

function confirmDiscard() {
  discardOpen.value = false;
  isDirty.value = false;
  const target = pendingTarget;
  pendingTarget = null;
  if (target) router.push(target);
}
function stayOnForm() {
  pendingTarget = null;
  const own = workspace.tabs.find((t) => t.path === route.fullPath);
  if (own) workspace.setActiveTab(own.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      :title="isEdit ? 'Edit Putaway Rule' : 'New Putaway Rule'"
      subtitle="Goods that arrive at the location, or below it, are stored at the location you choose."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.back())">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <section v-else class="form-container">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-card variant="flat" border class="pa-6">
        <v-row dense>
          <v-col cols="12" md="6">
            <v-select v-model="locationInId" :items="internalLocations" label="When goods arrive at *" density="comfortable" variant="outlined" :error-messages="errors.locationInId" />
          </v-col>
          <v-col cols="12" md="6">
            <v-select v-model="locationOutId" :items="storeAtOptions" label="Store them at *" density="comfortable" variant="outlined" :error-messages="errors.locationOutId" :hint="locationInId ? 'Only the locations below the one they arrive at' : 'Choose the arrival location first'" persistent-hint />
          </v-col>
          <v-col cols="12" md="4">
            <v-select v-model="appliesTo" :items="appliesOptions" label="Applies to" density="comfortable" variant="outlined" />
          </v-col>
          <v-col v-if="appliesTo === 'product'" cols="12" md="8">
            <v-autocomplete v-model="productId" :items="lookups.productOptions.value" label="Product *" density="comfortable" variant="outlined" :error-messages="errors.productId" @update:search="lookups.searchProducts" />
          </v-col>
          <v-col v-else-if="appliesTo === 'category'" cols="12" md="8">
            <v-select v-model="categoryId" :items="categoryOptions" label="Product category *" density="comfortable" variant="outlined" :error-messages="errors.categoryId" />
          </v-col>
          <v-col cols="12" md="4">
            <v-text-field v-model.number="sequence" type="number" min="0" label="Sequence" density="comfortable" variant="outlined" hint="Lower first" persistent-hint />
          </v-col>
          <v-col cols="12" md="4" class="d-flex align-center">
            <v-switch v-model="isActive" label="Active" color="primary" hide-details density="comfortable" />
          </v-col>
        </v-row>
      </v-card>
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard unsaved changes?"
      message="You have unsaved changes on this rule."
      confirm-label="Discard changes"
      confirm-color="error"
      cancel-label="Keep editing"
      @confirm="confirmDiscard"
      @cancel="stayOnForm"
    />
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}
.form-container {
  max-width: 960px;
}
</style>
