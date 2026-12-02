<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { StorageAllowNewProduct } from '@nusa-erp/core-manifest';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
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
const name = ref('');
const allowNewProduct = ref<StorageAllowNewProduct>('MIXED');
const isActive = ref(true);
const capacities = ref<Array<{ productId: string | null; quantity: number | null }>>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const nameError = ref<string | undefined>();
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  try {
    await lookups.load();
    if (isEdit.value) {
      const c = await inventoryApi.getStorageCategory(id.value!);
      name.value = c.name;
      allowNewProduct.value = c.allowNewProduct;
      isActive.value = c.isActive;
      capacities.value = c.capacities.map((x) => ({ productId: x.productId, quantity: Number(x.quantity) }));
      for (const x of c.capacities) await lookups.searchProducts(x.productSku ?? x.productName);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the storage category';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});
watch([name, allowNewProduct, isActive, capacities], () => { if (!loading.value) isDirty.value = true; }, { deep: true });

const allowOptions = [
  { value: 'MIXED', title: 'Always (mixed products)' },
  { value: 'SAME', title: 'Only if the location holds the same product' },
  { value: 'EMPTY', title: 'Only if the location is empty' },
];
const addLine = () => capacities.value.push({ productId: null, quantity: null });
const removeLine = (i: number) => capacities.value.splice(i, 1);

async function save() {
  error.value = null;
  nameError.value = name.value.trim() ? undefined : 'The name is required';
  if (nameError.value) return;
  if (capacities.value.some((c) => !c.productId || !(Number(c.quantity) > 0))) {
    error.value = 'Every capacity needs a product and a quantity above 0';
    return;
  }
  saving.value = true;
  try {
    const payload = {
      name: name.value.trim(),
      allowNewProduct: allowNewProduct.value,
      isActive: isActive.value,
      capacities: capacities.value.map((c) => ({ productId: c.productId!, quantity: Number(c.quantity) })),
    };
    if (isEdit.value) await inventoryApi.updateStorageCategory(id.value!, payload);
    else await inventoryApi.createStorageCategory(payload);
    isDirty.value = false;
    nav.open('/inventory/storage-categories', 'Storage Categories', 'mdi-archive-outline', 'storage-categories');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not save the storage category';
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
    <PageHeader :title="isEdit ? 'Edit Storage Category' : 'New Storage Category'" subtitle="Capacity per product (in its base unit) and whether another product may be stored where something already is.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.back())">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <section v-else class="form-container">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-card variant="flat" border class="pa-6 mb-6">
        <v-row dense>
          <v-col cols="12" md="6"><v-text-field v-model="name" label="Name *" density="comfortable" variant="outlined" :error-messages="nameError" maxlength="120" /></v-col>
          <v-col cols="12" md="6"><v-select v-model="allowNewProduct" :items="allowOptions" label="Allow new product" density="comfortable" variant="outlined" /></v-col>
          <v-col cols="12"><v-switch v-model="isActive" label="Active" color="primary" hide-details density="comfortable" /></v-col>
        </v-row>
      </v-card>
      <v-card variant="flat" border class="pa-6">
        <div class="d-flex align-center mb-3">
          <h3 class="text-subtitle-1 font-weight-bold">Capacity per product</h3>
          <v-spacer />
          <v-btn variant="text" class="text-none" prepend-icon="mdi-plus" @click="addLine">Add a product</v-btn>
        </div>
        <p v-if="capacities.length === 0" class="text-medium-emphasis">A product without a line has no limit.</p>
        <v-row v-for="(c, i) in capacities" :key="i" dense align="center">
          <v-col cols="12" md="7"><v-autocomplete v-model="c.productId" :items="lookups.productOptions.value" label="Product" density="comfortable" variant="outlined" hide-details @update:search="lookups.searchProducts" /></v-col>
          <v-col cols="9" md="4"><v-text-field v-model.number="c.quantity" type="number" min="0" step="any" label="Capacity (base unit)" density="comfortable" variant="outlined" hide-details /></v-col>
          <v-col cols="3" md="1"><v-btn icon="mdi-close" variant="text" size="small" :aria-label="`Remove line ${i + 1}`" @click="removeLine(i)" /></v-col>
        </v-row>
      </v-card>
    </section>
    <ConfirmDialog v-model="discardOpen" title="Discard unsaved changes?" message="You have unsaved changes on this storage category." confirm-label="Discard changes" confirm-color="error" cancel-label="Keep editing" @confirm="confirmDiscard" @cancel="stayOnForm" />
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
