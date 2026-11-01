<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import type {
  BackorderPolicy,
  OperationTypeConfigDto,
  ReservationMethod,
  StockLocationDto,
  StockOperationType,
  WarehouseDto,
} from '@nusa-erp/core-manifest';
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

const existing = ref<OperationTypeConfigDto | null>(null);
const warehouses = ref<WarehouseDto[]>([]);
const allLocations = ref<StockLocationDto[]>([]);

// Form fields
const name = ref('');
const type = ref<StockOperationType>('RECEIPT');
const warehouseId = ref<string | null>(null);
const sequencePrefix = ref('');
const defaultSourceLocationId = ref<string | null>(null);
const defaultDestinationLocationId = ref<string | null>(null);
const createBackorder = ref<BackorderPolicy>('ASK');
const reservationMethod = ref<ReservationMethod>('AT_CONFIRM');
const reservationDaysBefore = ref<number>(0);
const useCreateLots = ref(true);
const useExistingLots = ref(true);
const showOnDashboard = ref(true);
const sequence = ref(10);
const isActive = ref(true);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{
  name?: string;
  warehouseId?: string;
  sequencePrefix?: string;
  defaultSourceLocationId?: string;
  defaultDestinationLocationId?: string;
}>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

onMounted(async () => {
  try {
    const [wList, lList] = await Promise.all([
      inventoryApi.getWarehouses(true),
      inventoryApi.getLocations({ includeInactive: false }),
    ]);
    warehouses.value = wList;
    allLocations.value = lList;

    if (isEdit.value) {
      const cfg = await inventoryApi.getOperationType(id.value!);
      existing.value = cfg;
      name.value = cfg.name;
      type.value = cfg.type;
      warehouseId.value = cfg.warehouseId ?? null;
      sequencePrefix.value = cfg.sequencePrefix;
      defaultSourceLocationId.value = cfg.defaultSourceLocationId ?? null;
      defaultDestinationLocationId.value = cfg.defaultDestinationLocationId ?? null;
      createBackorder.value = cfg.createBackorder;
      reservationMethod.value = cfg.reservationMethod;
      reservationDaysBefore.value = cfg.reservationDaysBefore ?? 0;
      useCreateLots.value = cfg.useCreateLots;
      useExistingLots.value = cfg.useExistingLots;
      showOnDashboard.value = cfg.showOnDashboard;
      sequence.value = cfg.sequence;
      isActive.value = cfg.isActive;
    } else {
      const initialWh = (route.query.warehouseId as string) || warehouses.value[0]?.id || '';
      warehouseId.value = initialWh;
      const initialType = (route.query.type as StockOperationType) || 'RECEIPT';
      type.value = initialType;
      syncDefaultsForNew(initialType, initialWh);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load operation type configuration';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

function syncDefaultsForNew(currentType: StockOperationType, currentWhId: string | null) {
  const wh = warehouses.value.find((w) => w.id === currentWhId);
  const whCode = wh?.code || 'WH';
  switch (currentType) {
    case 'RECEIPT':
      name.value = 'Receipts';
      sequencePrefix.value = `${whCode}/IN`;
      defaultDestinationLocationId.value = wh?.stockLocationId ?? null;
      break;
    case 'DELIVERY':
      name.value = 'Delivery Orders';
      sequencePrefix.value = `${whCode}/OUT`;
      defaultSourceLocationId.value = wh?.stockLocationId ?? null;
      break;
    case 'INTERNAL_TRANSFER':
      name.value = 'Internal Transfers';
      sequencePrefix.value = `${whCode}/INT`;
      defaultSourceLocationId.value = wh?.stockLocationId ?? null;
      defaultDestinationLocationId.value = wh?.stockLocationId ?? null;
      break;
    case 'ADJUSTMENT':
      name.value = 'Inventory Adjustments';
      sequencePrefix.value = 'INV/ADJ';
      defaultSourceLocationId.value = wh?.stockLocationId ?? null;
      defaultDestinationLocationId.value = wh?.stockLocationId ?? null;
      break;
  }
}

watch(
  [
    name,
    type,
    warehouseId,
    sequencePrefix,
    defaultSourceLocationId,
    defaultDestinationLocationId,
    createBackorder,
    reservationMethod,
    reservationDaysBefore,
    useCreateLots,
    useExistingLots,
    showOnDashboard,
    sequence,
    isActive,
  ],
  () => {
    if (!loading.value) isDirty.value = true;
  },
);

watch(type, (newType) => {
  if (!loading.value && !isEdit.value) {
    syncDefaultsForNew(newType, warehouseId.value);
  }
});

watch(warehouseId, (newWhId) => {
  if (!loading.value && !isEdit.value) {
    syncDefaultsForNew(type.value, newWhId);
  }
});

const warehouseOptions = computed(() =>
  warehouses.value.map((w) => ({ value: w.id, title: `${w.code} — ${w.name}` })),
);

const typeOptions = [
  { value: 'RECEIPT', title: 'Receipt' },
  { value: 'DELIVERY', title: 'Delivery' },
  { value: 'INTERNAL_TRANSFER', title: 'Internal Transfer' },
  { value: 'ADJUSTMENT', title: 'Adjustment' },
];

const backorderOptions = [
  { value: 'ASK', title: 'Ask (User prompt)' },
  { value: 'ALWAYS', title: 'Always (Create backorder automatically)' },
  { value: 'NEVER', title: 'Never (Cancel remaining items)' },
];

const reservationOptions = [
  { value: 'AT_CONFIRM', title: 'At Confirmation' },
  { value: 'MANUAL', title: 'Manually' },
  { value: 'BY_DATE', title: 'Before Scheduled Date' },
];

const locationOptions = computed(() => [
  { value: null, title: '— Default warehouse location —' },
  ...allLocations.value.map((l) => ({
    value: l.id,
    title: `${l.code} (${l.name})`,
  })),
]);

async function save() {
  errors.value = {};
  error.value = null;

  if (!name.value.trim()) errors.value.name = 'Name is required';
  if (!warehouseId.value) errors.value.warehouseId = 'Warehouse is required';
  if (!sequencePrefix.value.trim()) {
    errors.value.sequencePrefix = 'Sequence prefix is required (e.g. WH/IN)';
  } else if (!/^[A-Za-z0-9/_-]{2,20}$/.test(sequencePrefix.value.trim())) {
    errors.value.sequencePrefix = 'Prefix must be 2–20 characters (letters, numbers, / _ -)';
  }

  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    if (isEdit.value) {
      await inventoryApi.updateOperationType(id.value!, {
        name: name.value.trim(),
        sequencePrefix: sequencePrefix.value.trim(),
        defaultSourceLocationId: defaultSourceLocationId.value,
        defaultDestinationLocationId: defaultDestinationLocationId.value,
        createBackorder: createBackorder.value,
        reservationMethod: reservationMethod.value,
        reservationDaysBefore: Number(reservationDaysBefore.value) || 0,
        useCreateLots: useCreateLots.value,
        useExistingLots: useExistingLots.value,
        showOnDashboard: showOnDashboard.value,
        sequence: Number(sequence.value) || 10,
        isActive: isActive.value,
      });
    } else {
      await inventoryApi.createOperationType({
        name: name.value.trim(),
        type: type.value,
        warehouseId: warehouseId.value ?? undefined,
        sequencePrefix: sequencePrefix.value.trim(),
        defaultSourceLocationId: defaultSourceLocationId.value ?? undefined,
        defaultDestinationLocationId: defaultDestinationLocationId.value ?? undefined,
        createBackorder: createBackorder.value,
        reservationMethod: reservationMethod.value,
        reservationDaysBefore: Number(reservationDaysBefore.value) || 0,
        useCreateLots: useCreateLots.value,
        useExistingLots: useExistingLots.value,
        showOnDashboard: showOnDashboard.value,
        sequence: Number(sequence.value) || 10,
        isActive: isActive.value,
      });
    }

    isDirty.value = false;
    nav.open('/inventory/operation-types', 'Operation Types', 'mdi-cog-outline', 'operation-types');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not save operation type configuration';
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
      :title="isEdit ? `Edit Operation Type: ${existing?.name ?? ''}` : 'New Operation Type'"
      subtitle="Configure sequence codes, default route locations, reservation rules, and kanban visibility."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.back())">
          Discard
        </v-btn>
        <v-btn
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="saving"
          :disabled="loading"
          @click="save"
        >
          Save
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <section v-else class="form-container">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
        {{ error }}
      </v-alert>

      <v-card variant="flat" border class="pa-6 mb-6">
        <h3 class="text-subtitle-1 font-weight-bold mb-4">General Configuration</h3>
        <v-row dense>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="name"
              label="Operation Type Name *"
              placeholder="e.g. Receipts, Delivery Orders"
              density="comfortable"
              variant="outlined"
              :error-messages="errors.name"
              maxlength="120"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="type"
              :items="typeOptions"
              label="Operation Type *"
              density="comfortable"
              variant="outlined"
              :disabled="isEdit"
              hint="Type cannot be changed after creation"
              persistent-hint
            />
          </v-col>

          <v-col cols="12" md="6">
            <v-select
              v-model="warehouseId"
              :items="warehouseOptions"
              label="Warehouse *"
              density="comfortable"
              variant="outlined"
              :disabled="isEdit"
              :error-messages="errors.warehouseId"
              hint="Warehouse to which operations belong"
              persistent-hint
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="sequencePrefix"
              label="Sequence Prefix *"
              placeholder="e.g. WH/IN, WH/OUT, RET/IN"
              density="comfortable"
              variant="outlined"
              :error-messages="errors.sequencePrefix"
              hint="Used as document number prefix: e.g. WH/IN/2026/0001"
              persistent-hint
              maxlength="20"
            />
          </v-col>
        </v-row>
      </v-card>

      <v-card variant="flat" border class="pa-6 mb-6">
        <h3 class="text-subtitle-1 font-weight-bold mb-4">Locations & Routing</h3>
        <v-row dense>
          <v-col cols="12" md="6">
            <v-select
              v-model="defaultSourceLocationId"
              :items="locationOptions"
              label="Default Source Location"
              density="comfortable"
              variant="outlined"
              hint="Pre-selected source location when creating a document of this type"
              persistent-hint
              clearable
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="defaultDestinationLocationId"
              :items="locationOptions"
              label="Default Destination Location"
              density="comfortable"
              variant="outlined"
              hint="Pre-selected destination location when creating a document of this type"
              persistent-hint
              clearable
            />
          </v-col>
        </v-row>
      </v-card>

      <v-card variant="flat" border class="pa-6 mb-6">
        <h3 class="text-subtitle-1 font-weight-bold mb-4">Fulfillment & Policies</h3>
        <v-row dense>
          <v-col cols="12" md="6">
            <v-select
              v-model="createBackorder"
              :items="backorderOptions"
              label="Backorder Creation Policy"
              density="comfortable"
              variant="outlined"
              hint="How partial validations handle remaining quantities"
              persistent-hint
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="reservationMethod"
              :items="reservationOptions"
              label="Reservation Method"
              density="comfortable"
              variant="outlined"
              hint="When available stock is reserved for lines"
              persistent-hint
            />
          </v-col>
          <v-col v-if="reservationMethod === 'BY_DATE'" cols="12" md="6">
            <v-text-field
              v-model.number="reservationDaysBefore"
              label="Reserve Days Before"
              type="number"
              min="0"
              density="comfortable"
              variant="outlined"
              hint="Number of days before scheduled date to automatically reserve"
              persistent-hint
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model.number="sequence"
              label="Kanban / Display Sequence"
              type="number"
              density="comfortable"
              variant="outlined"
              hint="Lower sequence numbers appear first on the overview kanban"
              persistent-hint
            />
          </v-col>
        </v-row>

        <v-divider class="my-4" />

        <v-row dense>
          <v-col cols="12" md="4">
            <v-switch
              v-model="showOnDashboard"
              color="primary"
              label="Show on Dashboard Kanban"
              hint="Display operation card on the inventory overview screen"
              persistent-hint
              inset
            />
          </v-col>
          <v-col cols="12" md="4">
            <v-switch
              v-model="useCreateLots"
              color="primary"
              label="Create New Lots / Serial Numbers"
              hint="Allow inputting new lot numbers during operations"
              persistent-hint
              inset
            />
          </v-col>
          <v-col cols="12" md="4">
            <v-switch
              v-model="useExistingLots"
              color="primary"
              label="Use Existing Lots / Serial Numbers"
              hint="Allow selecting pre-existing tracked lots"
              persistent-hint
              inset
            />
          </v-col>
          <v-col cols="12" md="4" v-if="isEdit">
            <v-switch
              v-model="isActive"
              color="primary"
              label="Active"
              hint="Archived operation types will not appear in new document creation"
              persistent-hint
              inset
            />
          </v-col>
        </v-row>
      </v-card>
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard unsaved changes?"
      message="You have unsaved changes in this operation type configuration. Leaving will discard them."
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
  max-width: 900px;
}
</style>
