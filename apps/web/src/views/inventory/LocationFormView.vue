<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import type { StockLocationDto, StockLocationType, WarehouseDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();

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
    if (isEdit.value) {
      const loc = await inventoryApi.getLocation(id.value!);
      existing.value = loc;
      name.value = loc.name;
      code.value = loc.code;
      type.value = loc.type;
      warehouseId.value = loc.warehouseId;
      parentId.value = loc.parentId;
      isActive.value = loc.isActive;
    } else {
      warehouseId.value = (route.query.warehouseId as string) || w[0]?.id || null;
      parentId.value = warehouses.value.find((x) => x.id === warehouseId.value)?.stockLocationId ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat data lokasi';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, code, type, warehouseId, parentId, isActive], () => (isDirty.value = true));
watch(warehouseId, (wid, old) => {
  if (!loading.value && !isEdit.value && wid !== old) {
    parentId.value = warehouses.value.find((x) => x.id === wid)?.stockLocationId ?? null;
  }
});

const parentOptions = computed(() => [
  { value: null, title: 'Tanpa induk' },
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
  if (!name.value.trim()) errors.value.name = 'Nama lokasi wajib diisi';
  if (!isEdit.value && !/^[A-Za-z0-9-]{1,20}$/.test(code.value.trim())) errors.value.code = '1–20 karakter: huruf, angka, atau tanda hubung';
  if (!isEdit.value && type.value === 'INTERNAL' && !warehouseId.value) errors.value.warehouse = 'Lokasi internal wajib terhubung ke gudang';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    if (isEdit.value) {
      await inventoryApi.updateLocation(id.value!, { name: name.value.trim(), parentId: parentId.value, isActive: isActive.value });
    } else {
      await inventoryApi.createLocation({
        name: name.value.trim(),
        code: code.value.trim(),
        type: type.value,
        warehouseId: warehouseId.value,
        parentId: parentId.value,
      });
    }
    isDirty.value = false;
    nav.open('/inventory/locations', 'Locations', 'mdi-map-marker-radius-outline', 'locations');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan lokasi';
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
    <PageHeader :title="isEdit ? `Ubah Lokasi ${existing?.code ?? ''}` : 'Lokasi Baru'" subtitle="Lokasi internal menyimpan stok milik perusahaan. Transit dipakai untuk barang dalam perjalanan.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.back()">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <section v-else class="form-card">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <div class="form-grid">
        <v-text-field v-model="name" label="Nama lokasi *" density="comfortable" variant="outlined" :error-messages="errors.name" maxlength="120" />
        <v-text-field
          v-if="!isEdit"
          v-model="code"
          label="Kode segmen *"
          :prefix="`${prefix}/`"
          density="comfortable"
          variant="outlined"
          :error-messages="errors.code"
          maxlength="20"
          @update:model-value="(v: string) => (code = v.toUpperCase())"
        />
        <v-text-field v-else :model-value="code" label="Kode" density="comfortable" variant="outlined" disabled hint="Kode tidak berubah saat lokasi dipindah" persistent-hint />
        <v-select
          v-model="type"
          :items="[{ value: 'INTERNAL', title: 'Internal' }, { value: 'TRANSIT', title: 'Transit' }]"
          label="Tipe"
          density="comfortable"
          variant="outlined"
          :disabled="isEdit"
        />
        <v-select
          v-model="warehouseId"
          :items="warehouseOptions"
          label="Gudang"
          density="comfortable"
          variant="outlined"
          :disabled="isEdit"
          :clearable="type === 'TRANSIT'"
          :error-messages="errors.warehouse"
        />
        <v-select v-model="parentId" :items="parentOptions" label="Lokasi induk" density="comfortable" variant="outlined" />
      </div>
      <v-switch
        v-if="isEdit"
        v-model="isActive"
        color="primary"
        label="Lokasi aktif"
        hint="Lokasi dengan stok, reservasi, sub-lokasi aktif, atau operasi terbuka tidak dapat diarsipkan."
        persistent-hint
        inset
      />
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada formulir lokasi belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Tetap di sini"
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
  max-width: 880px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}
</style>
