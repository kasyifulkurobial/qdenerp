<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import type { StockLocationDto, StockLocationType, StorageCategoryDto, WarehouseDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

const existing = ref<StockLocationDto | null>(null);
const warehouses = ref<WarehouseDto[]>([]);
const allLocations = ref<StockLocationDto[]>([]);
const name = ref('');
const code = ref('');
const type = ref<StockLocationType>('INTERNAL');
const warehouseId = ref<string | null>(null);
const parentId = ref<string | null>(null);
const storageCategoryId = ref<string | null>(null);
const storageCategories = ref<StorageCategoryDto[]>([]);
const isActive = ref(true);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string; code?: string; warehouse?: string }>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  try {
    const [w, l] = await Promise.all([inventoryApi.getWarehouses(), inventoryApi.getLocations({ includeInactive: true })]);
    warehouses.value = w;
    allLocations.value = l;
    storageCategories.value = await inventoryApi.getStorageCategories(true);
    if (isEdit.value) {
      const loc = await inventoryApi.getLocation(id.value!);
      existing.value = loc;
      name.value = loc.name;
      code.value = loc.code;
      type.value = loc.type;
      warehouseId.value = loc.warehouseId;
      parentId.value = loc.parentId;
      storageCategoryId.value = loc.storageCategoryId ?? null;
      isActive.value = loc.isActive;
    } else {
      warehouseId.value = (route.query.warehouseId as string) || w[0]?.id || null;
      parentId.value = warehouses.value.find((x) => x.id === warehouseId.value)?.stockLocationId ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the location data';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, code, type, warehouseId, parentId, storageCategoryId, isActive], () => (isDirty.value = true));
watch(warehouseId, (wid, old) => {
  if (!loading.value && !isEdit.value && wid !== old) {
    parentId.value = warehouses.value.find((x) => x.id === wid)?.stockLocationId ?? null;
  }
});

const parentOptions = computed(() => [
  { value: null, title: 'No parent' },
  ...allLocations.value
    .filter((l) => !l.isSystem && l.isActive && l.id !== id.value && l.warehouseId === warehouseId.value)
    .map((l) => ({ value: l.id, title: `${l.code} — ${l.name}` })),
]);
const warehouseOptions = computed(() => warehouses.value.map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })));
const prefix = computed(() => {
  const parent = allLocations.value.find((l) => l.id === parentId.value);
  return parent?.code ?? warehouses.value.find((w) => w.id === warehouseId.value)?.code ?? 'TRANSIT';
});

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Location name is required';
  if (!isEdit.value && !/^[A-Za-z0-9-]{1,20}$/.test(code.value.trim())) errors.value.code = '1–20 characters: letters, digits or hyphens';
  if (!isEdit.value && type.value === 'INTERNAL' && !warehouseId.value) errors.value.warehouse = 'An internal location must belong to a warehouse';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    if (isEdit.value) {
      await inventoryApi.updateLocation(id.value!, { name: name.value.trim(), parentId: parentId.value, storageCategoryId: storageCategoryId.value, isActive: isActive.value });
    } else {
      await inventoryApi.createLocation({
        name: name.value.trim(),
        code: code.value.trim(),
        type: type.value,
        warehouseId: warehouseId.value,
        parentId: parentId.value,
        storageCategoryId: storageCategoryId.value,
      });
    }
    isDirty.value = false;
    nav.open('/inventory/locations', 'Locations', 'mdi-map-marker-radius-outline', 'locations');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not save the location';
  } finally {
    saving.value = false;
  }
}

// Leaving the route, or switching to another tab that reuses this route (different query/params)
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

/** Keep the workspace tab of this form active when the user decides to stay. */
function stayOnForm() {
  pendingTarget = null;
  const own = workspace.tabs.find((t) => t.path === route.fullPath);
  if (own) workspace.setActiveTab(own.id);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader :title="isEdit ? `Edit location ${existing?.code ?? ''}` : 'New location'" subtitle="Internal locations hold the company's stock. Transit is used for goods on the way.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.back())">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">
          Save
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <section v-else class="form-card">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <div class="form-grid">
        <v-text-field v-model="name" label="Location name *" density="comfortable" variant="outlined" :error-messages="errors.name" maxlength="120" />
        <v-text-field
          v-if="!isEdit"
          v-model="code"
          label="Code segment *"
          :prefix="`${prefix}/`"
          density="comfortable"
          variant="outlined"
          :error-messages="errors.code"
          maxlength="20"
          @update:model-value="(v: string) => (code = v.toUpperCase())"
        />
        <v-text-field v-else :model-value="code" label="Code" density="comfortable" variant="outlined" disabled hint="The code does not change when the location is moved" persistent-hint />
        <v-select
          v-model="type"
          :items="[{ value: 'INTERNAL', title: 'Internal' }, { value: 'TRANSIT', title: 'Transit' }]"
          label="Type"
          density="comfortable"
          variant="outlined"
          :disabled="isEdit"
        />
        <v-select
          v-model="warehouseId"
          :items="warehouseOptions"
          label="Warehouse"
          density="comfortable"
          variant="outlined"
          :disabled="isEdit"
          :clearable="type === 'TRANSIT'"
          :error-messages="errors.warehouse"
        />
        <v-select v-model="parentId" :items="parentOptions" label="Parent location" density="comfortable" variant="outlined" />
        <v-select
          v-if="type === 'INTERNAL'"
          v-model="storageCategoryId"
          :items="[{ value: null, title: '— None —' }, ...storageCategories.filter((c) => c.isActive).map((c) => ({ value: c.id, title: c.name }))]"
          label="Storage category"
          density="comfortable"
          variant="outlined"
          hint="Limits what putaway rules may store here: capacity per product, one product or several"
          persistent-hint
        />
      </div>
      <v-switch
        v-if="isEdit"
        v-model="isActive"
        color="primary"
        label="Active location"
        hint="A location with stock, reservations, active sub-locations or open operations cannot be archived."
        persistent-hint
        inset
      />
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes on this location form are not saved."
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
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

.form-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
  width: 100%;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}
</style>
