<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import type {
  ContactListItemDto,
  StockAdjustmentReason,
  StockOperationDetailDto,
  StockOperationType,
} from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { contactsApiService } from '@/features/contacts/contacts.service';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import OperationLinesEditor, { type EditableOperationLine } from '@/features/inventory/components/OperationLinesEditor.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { ADJUSTMENT_REASON_LABELS, OPERATION_TYPES, OPERATION_TYPE_META } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const registry = useModuleRegistryStore();
const nav = useInventoryNavigation();
const lookups = useInventoryLookups();
const tabBack = useTabBack();
const { openContact } = useMasterDataNavigation();

const operationId = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(operationId.value));

const type = ref<StockOperationType>(
  OPERATION_TYPES.includes(route.query.type as StockOperationType) ? (route.query.type as StockOperationType) : 'RECEIPT',
);
const meta = computed(() => OPERATION_TYPE_META[type.value]);

// Form state
const sourceLocationId = ref<string | null>(null);
const destinationLocationId = ref<string | null>(null);
const partnerId = ref<string | null>(null);
const scheduledDate = ref(new Date().toISOString().slice(0, 10));
const adjustmentReason = ref<StockAdjustmentReason | null>(null);
const notes = ref('');
const lines = ref<EditableOperationLine[]>([{ key: 1, productId: null, uomId: null, quantity: null }]);
const existing = ref<StockOperationDetailDto | null>(null);

const partners = ref<ContactListItemDto[]>([]);
const systemQuantity = ref<Record<string, { quantity: string; uom: string }>>({});

const loading = ref(true);
const saving = ref(false);
const submitError = ref<string | null>(null);
const fieldErrors = ref<Record<string, string>>({});
const lineErrors = ref<Record<number, string>>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

const isLinkedToOrder = computed(() => Boolean(existing.value?.salesOrderId || existing.value?.purchaseOrderId));
const needsSource = computed(() => type.value === 'DELIVERY' || type.value === 'INTERNAL_TRANSFER');
const needsDestination = computed(() => type.value !== 'DELIVERY');
const showPartner = computed(
  () => (type.value === 'RECEIPT' || type.value === 'DELIVERY') && registry.isModuleInstalled('contacts') && auth.hasPermission('contacts.read'),
);
const reasonOptions = (Object.keys(ADJUSTMENT_REASON_LABELS) as StockAdjustmentReason[]).map((r) => ({ value: r, title: ADJUSTMENT_REASON_LABELS[r] }));
const partnerOptions = computed(() => partners.value.map((c) => ({ value: c.id, title: c.name })));
const getPartnerName = (id: string | null) => partnerOptions.value.find((c) => c.value === id)?.title || existing.value?.partnerName;

onMounted(async () => {
  await lookups.load();
  if (isEdit.value) {
    try {
      const op = await inventoryApi.getOperation(operationId.value!);
      existing.value = op;
      type.value = op.type;
      sourceLocationId.value = op.sourceLocationId;
      destinationLocationId.value = op.destinationLocationId;
      partnerId.value = op.partnerId;
      scheduledDate.value = op.scheduledDate.slice(0, 10);
      adjustmentReason.value = op.adjustmentReason;
      notes.value = op.notes ?? '';
      lines.value = op.lines.map((l, i) => ({
        key: i + 1,
        productId: l.productId,
        uomId: l.uomId,
        quantity: Number(op.type === 'ADJUSTMENT' ? l.countedQuantity ?? 0 : l.plannedQuantity),
      }));
      if (op.status !== 'DRAFT') submitError.value = 'Only draft operations can be edited.';
    } catch (err) {
      submitError.value = err instanceof Error ? err.message : 'Could not load the operation';
    }
  } else {
    // Prefer the warehouse/location/product passed from Overview Kanban or Stock Report Quick Adjust
    const requestedWarehouseId = route.query.warehouseId as string | undefined;
    const requestedLocationId = route.query.locationId as string | undefined;
    const requestedProductId = route.query.productId as string | undefined;
    const requestedWarehouse = requestedWarehouseId
      ? lookups.warehouses.value.find((w) => w.id === requestedWarehouseId)
      : undefined;
    const defaultLocation = requestedLocationId ?? (requestedWarehouse ?? lookups.warehouses.value[0])?.stockLocationId ?? null;
    if (needsSource.value && type.value !== 'INTERNAL_TRANSFER') sourceLocationId.value = defaultLocation;
    if (type.value !== 'DELIVERY' && type.value !== 'INTERNAL_TRANSFER') destinationLocationId.value = defaultLocation;
    if (requestedProductId) {
      const prod = lookups.products.value.find((p) => p.id === requestedProductId);
      if (prod) {
        lines.value = [{ key: 1, productId: prod.id, uomId: prod.baseUomId, quantity: type.value === 'ADJUSTMENT' ? 0 : 1 }];
      }
    }
    if (type.value === 'ADJUSTMENT' && requestedLocationId) {
      adjustmentReason.value = 'COUNT_CORRECTION';
    }
  }
  await loadPartners();
  await loadSystemQuantity();
  loading.value = false;
  isDirty.value = false;
});

watch([sourceLocationId, destinationLocationId, partnerId, scheduledDate, adjustmentReason, notes, lines], () => {
  if (!loading.value) isDirty.value = true;
}, { deep: true });

watch(destinationLocationId, () => loadSystemQuantity());

async function loadPartners() {
  if (!showPartner.value) return;
  try {
    const res = await contactsApiService.getContacts({
      isActive: true,
      limit: 100,
      ...(type.value === 'RECEIPT' ? { isVendor: true } : { isCustomer: true }),
    });
    partners.value = res.data;
  } catch {
    partners.value = [];
  }
}

/** Informational on-hand per product at the counted location (adjustments only). */
async function loadSystemQuantity() {
  if (type.value !== 'ADJUSTMENT' || !destinationLocationId.value) return;
  try {
    const res = await inventoryApi.getStock({ groupBy: 'location', locationId: destinationLocationId.value, limit: 200 });
    systemQuantity.value = Object.fromEntries(
      res.items.filter((r) => r.productId).map((r) => [r.productId!, { quantity: r.onHand, uom: r.baseUomSymbol ?? '' }]),
    );
  } catch {
    systemQuantity.value = {};
  }
}

function onProductSelected(productId: string, key: number) {
  const product = lookups.products.value.find((p) => p.id === productId);
  if (!product) return;
  lines.value = lines.value.map((l) => (l.key === key ? { ...l, uomId: product.baseUomId } : l));
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
function onSearchProducts(term: string) {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => lookups.searchProducts(term), 300);
}

function validateForm(): boolean {
  fieldErrors.value = {};
  lineErrors.value = {};
  if (needsSource.value && !sourceLocationId.value) fieldErrors.value.source = 'Select the source location';
  if (needsDestination.value && !destinationLocationId.value) {
    fieldErrors.value.destination = type.value === 'ADJUSTMENT' ? 'Select the counted location' : 'Select the destination location';
  }
  if (type.value === 'INTERNAL_TRANSFER' && sourceLocationId.value && sourceLocationId.value === destinationLocationId.value) {
    fieldErrors.value.destination = 'The destination must differ from the source location';
  }
  if (type.value === 'ADJUSTMENT' && !adjustmentReason.value) fieldErrors.value.reason = 'Select an adjustment reason';
  if (!isLinkedToOrder.value) {
    const seen = new Set<string>();
    for (const l of lines.value) {
      if (!l.productId || !l.uomId) lineErrors.value[l.key] = 'Select a product and unit';
      else if (l.quantity === null || (type.value === 'ADJUSTMENT' ? l.quantity < 0 : l.quantity <= 0)) {
        lineErrors.value[l.key] = type.value === 'ADJUSTMENT' ? 'Enter the counted quantity (0 or more)' : 'Quantity must be greater than 0';
      } else if (type.value === 'ADJUSTMENT' && seen.has(l.productId)) {
        lineErrors.value[l.key] = 'This product is already on another line';
      }
      if (l.productId) seen.add(l.productId);
    }
  }
  return Object.keys(fieldErrors.value).length === 0 && Object.keys(lineErrors.value).length === 0;
}

async function save() {
  submitError.value = null;
  if (!validateForm()) return;
  saving.value = true;
  const payloadLines = lines.value.map((l) => ({
    productId: l.productId!,
    uomId: l.uomId!,
    plannedQuantity: type.value === 'ADJUSTMENT' ? 0 : l.quantity!,
    ...(type.value === 'ADJUSTMENT' ? { countedQuantity: l.quantity! } : {}),
  }));
  const header = {
    sourceLocationId: needsSource.value ? sourceLocationId.value ?? undefined : undefined,
    destinationLocationId: needsDestination.value ? destinationLocationId.value ?? undefined : undefined,
    partnerId: showPartner.value ? partnerId.value : undefined,
    scheduledDate: new Date(scheduledDate.value).toISOString(),
    adjustmentReason: type.value === 'ADJUSTMENT' ? adjustmentReason.value ?? undefined : undefined,
    notes: notes.value.trim() || null,
  };
  try {
    const saved = isEdit.value
      ? await inventoryApi.updateOperation(operationId.value!, {
          version: existing.value!.version,
          ...header,
          ...(isLinkedToOrder.value ? {} : { lines: payloadLines }),
        })
      : await inventoryApi.createOperation({ type: type.value, ...header, lines: payloadLines });
    isDirty.value = false;
    nav.openOperation(saved);
  } catch (err) {
    submitError.value = err instanceof Error ? err.message : 'Could not save the operation';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  tabBack(() => {
    if (existing.value) nav.openOperation(existing.value);
    else router.push(meta.value.listPath);
  });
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
    <PageHeader
      :title="isEdit ? `Edit ${existing?.documentNumber ?? ''}` : `New ${meta.singular.toLowerCase()}`"
      :subtitle="type === 'ADJUSTMENT'
        ? 'Enter the physical count. Stock changes only once the adjustment is validated.'
        : 'A draft does not change stock. Stock is posted when the document is validated.'"
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="cancel">Discard</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="saving"
          :disabled="loading || (isEdit && existing?.status !== 'DRAFT')"
          @click="save"
        >
          Save draft
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <template v-else>
      <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4">{{ submitError }}</v-alert>
      <v-alert v-if="lookups.warehouses.value.length === 0" type="warning" variant="tonal" density="compact" class="mb-4">
        There is no active warehouse. Create one in Inventory › Warehouses before processing stock.
      </v-alert>
      <v-alert v-if="isLinkedToOrder" type="info" variant="tonal" density="compact" class="mb-4">
        The lines of this document come from order {{ existing?.originDocumentNumber }} and cannot be changed. Done quantities are entered on validation.
      </v-alert>

      <section class="form-card mb-4" aria-label="Operation details">
        <div class="form-grid">
          <v-autocomplete
            v-if="needsSource"
            v-model="sourceLocationId"
            :items="lookups.locationOptions.value"
            label="Source location *"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.source"
          />
          <v-autocomplete
            v-if="needsDestination"
            v-model="destinationLocationId"
            :items="lookups.locationOptions.value"
            :label="type === 'ADJUSTMENT' ? 'Counted location *' : 'Destination location *'"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.destination"
          />
          <v-autocomplete
            v-if="showPartner"
            v-model="partnerId"
            :items="partnerOptions"
            :label="type === 'RECEIPT' ? 'Vendor' : 'Customer'"
            density="comfortable"
            variant="outlined"
            clearable
          >
            <template v-if="partnerId" #append-inner>
              <v-tooltip :text="type === 'RECEIPT' ? 'Open master vendor' : 'Open master customer'" location="top">
                <template #activator="{ props: tip }">
                  <v-btn
                    v-bind="tip"
                    icon="mdi-arrow-top-right"
                    variant="text"
                    size="x-small"
                    density="comfortable"
                    color="primary"
                    class="field-arrow-btn"
                    :aria-label="type === 'RECEIPT' ? 'Open master vendor' : 'Open master customer'"
                    @click.stop="openContact(partnerId, getPartnerName(partnerId))"
                  />
                </template>
              </v-tooltip>
            </template>
          </v-autocomplete>
          <v-select
            v-if="type === 'ADJUSTMENT'"
            v-model="adjustmentReason"
            :items="reasonOptions"
            label="Adjustment reason *"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.reason"
          />
          <AppDatePicker v-model="scheduledDate" label="Scheduled date" />
        </div>
        <v-textarea v-model="notes" label="Notes" rows="2" auto-grow density="comfortable" variant="outlined" hide-details class="mt-2" />
      </section>

      <section class="form-card" aria-label="Product lines">
        <h2 class="section-title">Products</h2>
        <OperationLinesEditor
          v-model="lines"
          :mode="type === 'ADJUSTMENT' ? 'counted' : 'planned'"
          :product-options="lookups.productOptions.value"
          :uom-options-for="lookups.uomOptionsFor"
          :system-quantity="systemQuantity"
          :locked="isLinkedToOrder"
          :errors="lineErrors"
          @search-products="onSearchProducts"
          @product-selected="onProductSelected"
        />
      </section>
    </template>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes on this form are not saved and will be lost."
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
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}
</style>
