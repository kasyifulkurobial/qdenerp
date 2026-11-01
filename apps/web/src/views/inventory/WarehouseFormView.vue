<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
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

const name = ref('');
const code = ref('');
const address = ref('');
const isActive = ref(true);
const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string; code?: string }>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  if (!isEdit.value) return;
  loading.value = true;
  try {
    const w = await inventoryApi.getWarehouse(id.value!);
    name.value = w.name;
    code.value = w.code;
    address.value = w.address ?? '';
    isActive.value = w.isActive;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the warehouse';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, code, address, isActive], () => (isDirty.value = true));

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Warehouse name is required';
  if (!isEdit.value && !/^[A-Za-z0-9-]{1,10}$/.test(code.value.trim())) errors.value.code = '1–10 characters: letters, digits or hyphens';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    const saved = isEdit.value
      ? await inventoryApi.updateWarehouse(id.value!, { name: name.value.trim(), address: address.value.trim() || null, isActive: isActive.value })
      : await inventoryApi.createWarehouse({ name: name.value.trim(), code: code.value.trim(), address: address.value.trim() || null });
    isDirty.value = false;
    nav.openWarehouse(saved);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not save the warehouse';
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
    <PageHeader :title="isEdit ? `Edit warehouse ${code}` : 'New warehouse'" subtitle="The main stock location is created automatically with the code <CODE>/STOCK.">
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
        <v-text-field v-model="name" label="Warehouse name *" density="comfortable" variant="outlined" :error-messages="errors.name" maxlength="120" />
        <v-text-field
          v-model="code"
          label="Code *"
          density="comfortable"
          variant="outlined"
          :disabled="isEdit"
          :hint="isEdit ? 'The code cannot be changed because locations and documents use it' : 'For example: WH, JKT, SBY-1'"
          persistent-hint
          :error-messages="errors.code"
          maxlength="10"
          @update:model-value="(v: string) => (code = v.toUpperCase())"
        />
      </div>
      <v-textarea v-model="address" label="Address" rows="2" auto-grow density="comfortable" variant="outlined" class="mt-2" />
      <v-switch
        v-if="isEdit"
        v-model="isActive"
        color="primary"
        label="Active warehouse"
        hint="A warehouse can be archived only when it has no stock, reservations or open operations."
        persistent-hint
        inset
      />
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes on this warehouse form are not saved."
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
