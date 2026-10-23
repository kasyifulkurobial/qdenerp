<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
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
import OperationLinesEditor, { type EditableOperationLine } from '@/features/inventory/components/OperationLinesEditor.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { ADJUSTMENT_REASON_LABELS, OPERATION_TYPES, OPERATION_TYPE_META } from '@/features/inventory/inventory.meta';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const registry = useModuleRegistryStore();
const nav = useInventoryNavigation();
const lookups = useInventoryLookups();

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
      if (op.status !== 'DRAFT') submitError.value = 'Hanya operasi berstatus Draf yang dapat diubah.';
    } catch (err) {
      submitError.value = err instanceof Error ? err.message : 'Gagal memuat operasi';
    }
  } else {
    const defaultLocation = lookups.warehouses.value[0]?.stockLocationId ?? null;
    if (needsSource.value && type.value !== 'INTERNAL_TRANSFER') sourceLocationId.value = defaultLocation;
    if (type.value !== 'DELIVERY' && type.value !== 'INTERNAL_TRANSFER') destinationLocationId.value = defaultLocation;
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
  if (needsSource.value && !sourceLocationId.value) fieldErrors.value.source = 'Pilih lokasi asal';
  if (needsDestination.value && !destinationLocationId.value) {
    fieldErrors.value.destination = type.value === 'ADJUSTMENT' ? 'Pilih lokasi yang dihitung' : 'Pilih lokasi tujuan';
  }
  if (type.value === 'INTERNAL_TRANSFER' && sourceLocationId.value && sourceLocationId.value === destinationLocationId.value) {
    fieldErrors.value.destination = 'Lokasi tujuan harus berbeda dari lokasi asal';
  }
  if (type.value === 'ADJUSTMENT' && !adjustmentReason.value) fieldErrors.value.reason = 'Pilih alasan penyesuaian';
  if (!isLinkedToOrder.value) {
    const seen = new Set<string>();
    for (const l of lines.value) {
      if (!l.productId || !l.uomId) lineErrors.value[l.key] = 'Pilih produk dan satuan';
      else if (l.quantity === null || (type.value === 'ADJUSTMENT' ? l.quantity < 0 : l.quantity <= 0)) {
        lineErrors.value[l.key] = type.value === 'ADJUSTMENT' ? 'Isi hasil hitung (≥ 0)' : 'Kuantitas harus lebih dari 0';
      } else if (type.value === 'ADJUSTMENT' && seen.has(l.productId)) {
        lineErrors.value[l.key] = 'Produk sudah tercantum di baris lain';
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
    submitError.value = err instanceof Error ? err.message : 'Gagal menyimpan operasi';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  if (existing.value) nav.openOperation(existing.value);
  else router.push(meta.value.listPath);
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
      :title="isEdit ? `Edit ${existing?.documentNumber ?? ''}` : `${meta.singular} Baru`"
      :subtitle="type === 'ADJUSTMENT'
        ? 'Masukkan hasil hitung fisik. Stok berubah hanya setelah penyesuaian divalidasi.'
        : 'Draf tidak mengubah stok. Stok diposting saat dokumen divalidasi.'"
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="cancel">Batal</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="saving"
          :disabled="loading || (isEdit && existing?.status !== 'DRAFT')"
          @click="save"
        >
          Simpan Draf
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <template v-else>
      <v-alert v-if="submitError" type="error" variant="tonal" density="compact" class="mb-4">{{ submitError }}</v-alert>
      <v-alert v-if="lookups.warehouses.value.length === 0" type="warning" variant="tonal" density="compact" class="mb-4">
        Belum ada gudang aktif. Buat gudang di Inventory › Warehouses sebelum memproses stok.
      </v-alert>
      <v-alert v-if="isLinkedToOrder" type="info" variant="tonal" density="compact" class="mb-4">
        Baris dokumen ini berasal dari pesanan {{ existing?.originDocumentNumber }} dan tidak dapat diubah. Kuantitas yang diproses diisi saat validasi.
      </v-alert>

      <section class="form-card mb-4" aria-label="Informasi operasi">
        <div class="form-grid">
          <v-autocomplete
            v-if="needsSource"
            v-model="sourceLocationId"
            :items="lookups.locationOptions.value"
            label="Lokasi asal *"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.source"
          />
          <v-autocomplete
            v-if="needsDestination"
            v-model="destinationLocationId"
            :items="lookups.locationOptions.value"
            :label="type === 'ADJUSTMENT' ? 'Lokasi yang dihitung *' : 'Lokasi tujuan *'"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.destination"
          />
          <v-autocomplete
            v-if="showPartner"
            v-model="partnerId"
            :items="partnerOptions"
            :label="type === 'RECEIPT' ? 'Pemasok' : 'Pelanggan'"
            density="comfortable"
            variant="outlined"
            clearable
          />
          <v-select
            v-if="type === 'ADJUSTMENT'"
            v-model="adjustmentReason"
            :items="reasonOptions"
            label="Alasan penyesuaian *"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.reason"
          />
          <v-text-field v-model="scheduledDate" type="date" label="Tanggal jadwal" density="comfortable" variant="outlined" />
        </div>
        <v-textarea v-model="notes" label="Catatan" rows="2" auto-grow density="comfortable" variant="outlined" hide-details class="mt-2" />
      </section>

      <section class="form-card" aria-label="Baris produk">
        <h2 class="section-title">Produk</h2>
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
      title="Buang perubahan?"
      message="Perubahan pada formulir ini belum disimpan dan akan hilang."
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
