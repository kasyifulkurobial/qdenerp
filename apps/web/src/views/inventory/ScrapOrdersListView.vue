<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ScrapOrderDto, ScrapStatus, LotSerialDto, ProductStockSummaryDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useAuthStore } from '@/stores/auth';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { formatDate, formatQty } from '@/features/inventory/inventory.meta';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const { openProduct } = useMasterDataNavigation();
const lookups = useInventoryLookups();

const canManage = computed(() => auth.hasPermission('inventory.adjustments.manage'));

const q = (key: string) => (route.query[key] as string) || null;
const search = ref('');
const statusFilter = ref<'ALL' | ScrapStatus>('ALL');
const productId = ref<string | null>(q('productId'));
const locationId = ref<string | null>(q('locationId'));
const page = ref(1);
const limit = ref(25);
const actionError = ref<string | null>(null);

// New Scrap Dialog
const isNewModalOpen = ref(false);
const modalLoading = ref(false);
const modalError = ref<string | null>(null);

const form = ref({
  productId: '',
  lotId: null as string | null,
  sourceLocationId: '',
  quantity: 1,
  uomId: '',
  reason: 'Damaged during handling / transit',
  origin: '',
  autoValidate: true,
});

const availableLots = ref<LotSerialDto[]>([]);
const lotsLoading = ref(false);
const selectedProductStock = ref<ProductStockSummaryDto | null>(null);

// Detail Modal
const isDetailOpen = ref(false);
const detailOrder = ref<ScrapOrderDto | null>(null);

// Action Confirm Dialogs
const isValidateConfirmOpen = ref(false);
const isValidating = ref(false);
const orderToValidate = ref<ScrapOrderDto | null>(null);

const isCancelConfirmOpen = ref(false);
const isCancelling = ref(false);
const orderToCancel = ref<ScrapOrderDto | null>(null);

const isDeleteConfirmOpen = ref(false);
const isDeleting = ref(false);
const orderToDelete = ref<ScrapOrderDto | null>(null);

const list = useRequest(() =>
  inventoryApi.getScraps({
    search: search.value.trim() || undefined,
    status: statusFilter.value === 'ALL' ? undefined : statusFilter.value,
    productId: productId.value ?? undefined,
    locationId: locationId.value ?? undefined,
    page: page.value,
    limit: limit.value,
  }),
);

const items = computed(() => list.data.value?.items ?? []);
const total = computed(() => list.data.value?.total ?? 0);

const selectedProduct = computed(() =>
  lookups.products.value.find((p) => p.id === form.value.productId),
);

const isTracked = computed(() =>
  Boolean(selectedProduct.value && selectedProduct.value.trackingMethod && selectedProduct.value.trackingMethod !== 'NONE'),
);

const statusOptions: FilterOption[] = [
  { id: 'ALL', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'VALIDATED', label: 'Validated' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const columns: DataTableColumn[] = [
  { key: 'scrapNumber', label: 'Scrap Number', width: '160px' },
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Quantity', width: '130px' },
  { key: 'lotNumber', label: 'Lot / Serial', width: '150px' },
  { key: 'sourceLocationName', label: 'Source → Scrap', width: '210px' },
  { key: 'totalCost', label: 'Total Cost', width: '150px' },
  { key: 'status', label: 'Status', width: '120px' },
  { key: 'createdAt', label: 'Date', width: '150px' },
];

function statusColor(status: ScrapStatus): string {
  switch (status) {
    case 'VALIDATED':
      return 'success';
    case 'DRAFT':
      return 'warning';
    case 'CANCELLED':
      return 'secondary';
  }
}

function statusLabel(status: ScrapStatus): string {
  switch (status) {
    case 'VALIDATED':
      return 'Validated';
    case 'DRAFT':
      return 'Draft';
    case 'CANCELLED':
      return 'Cancelled';
  }
}

async function onProductSelected(prodId: string) {
  form.value.lotId = null;
  availableLots.value = [];
  selectedProductStock.value = null;

  if (!prodId) return;

  const prod = lookups.products.value.find((p) => p.id === prodId);
  if (prod) {
    form.value.uomId = prod.baseUomId;
  }

  lotsLoading.value = true;
  try {
    const [lotsRes, stockRes] = await Promise.all([
      prod?.trackingMethod && prod.trackingMethod !== 'NONE'
        ? inventoryApi.getLots({ productId: prodId, limit: 100 })
        : Promise.resolve({ items: [] as LotSerialDto[] }),
      inventoryApi.getProductStockSummary(prodId).catch(() => null),
    ]);
    availableLots.value = lotsRes.items;
    selectedProductStock.value = stockRes;
  } catch {
    availableLots.value = [];
  } finally {
    lotsLoading.value = false;
  }
}

function openCreateDialog() {
  modalError.value = null;
  form.value = {
    productId: '',
    lotId: null,
    sourceLocationId: lookups.ownedLocations.value[0]?.id || '',
    quantity: 1,
    uomId: '',
    reason: 'Damaged during handling / transit',
    origin: '',
    autoValidate: true,
  };
  availableLots.value = [];
  selectedProductStock.value = null;
  isNewModalOpen.value = true;
}

async function submitCreate() {
  if (!form.value.productId) {
    modalError.value = 'Please select a product.';
    return;
  }
  if (!form.value.sourceLocationId) {
    modalError.value = 'Please select a source location.';
    return;
  }
  if (!form.value.quantity || form.value.quantity <= 0) {
    modalError.value = 'Quantity must be greater than zero.';
    return;
  }
  if (isTracked.value && !form.value.lotId) {
    modalError.value = 'Select a lot or serial number for this tracked product.';
    return;
  }

  modalLoading.value = true;
  modalError.value = null;

  try {
    await inventoryApi.createScrap({
      productId: form.value.productId,
      lotId: form.value.lotId || undefined,
      sourceLocationId: form.value.sourceLocationId,
      quantity: form.value.quantity,
      uomId: form.value.uomId || undefined,
      reason: form.value.reason?.trim() || undefined,
      origin: form.value.origin?.trim() || undefined,
      autoValidate: form.value.autoValidate,
    });
    isNewModalOpen.value = false;
    list.run();
  } catch (err: any) {
    modalError.value = err?.message || 'Could not create scrap order.';
  } finally {
    modalLoading.value = false;
  }
}

function openDetail(row: ScrapOrderDto) {
  detailOrder.value = row;
  isDetailOpen.value = true;
}

function promptValidate(row: ScrapOrderDto) {
  orderToValidate.value = row;
  isValidateConfirmOpen.value = true;
}

async function confirmValidate() {
  if (!orderToValidate.value) return;
  isValidating.value = true;
  actionError.value = null;
  try {
    await inventoryApi.validateScrap(orderToValidate.value.id);
    isValidateConfirmOpen.value = false;
    if (detailOrder.value?.id === orderToValidate.value.id) {
      isDetailOpen.value = false;
    }
    list.run();
  } catch (err: any) {
    actionError.value = err?.message || 'Could not validate scrap order.';
    isValidateConfirmOpen.value = false;
  } finally {
    isValidating.value = false;
  }
}

function promptCancel(row: ScrapOrderDto) {
  orderToCancel.value = row;
  isCancelConfirmOpen.value = true;
}

async function confirmCancel() {
  if (!orderToCancel.value) return;
  isCancelling.value = true;
  actionError.value = null;
  try {
    await inventoryApi.cancelScrap(orderToCancel.value.id);
    isCancelConfirmOpen.value = false;
    if (detailOrder.value?.id === orderToCancel.value.id) {
      isDetailOpen.value = false;
    }
    list.run();
  } catch (err: any) {
    actionError.value = err?.message || 'Could not cancel scrap order.';
    isCancelConfirmOpen.value = false;
  } finally {
    isCancelling.value = false;
  }
}

function promptDelete(row: ScrapOrderDto) {
  orderToDelete.value = row;
  isDeleteConfirmOpen.value = true;
}

async function confirmDelete() {
  if (!orderToDelete.value) return;
  isDeleting.value = true;
  actionError.value = null;
  try {
    await inventoryApi.deleteScrap(orderToDelete.value.id);
    isDeleteConfirmOpen.value = false;
    if (detailOrder.value?.id === orderToDelete.value.id) {
      isDetailOpen.value = false;
    }
    list.run();
  } catch (err: any) {
    actionError.value = err?.message || 'Could not delete scrap order.';
    isDeleteConfirmOpen.value = false;
  } finally {
    isDeleting.value = false;
  }
}

onMounted(() => {
  lookups.load();
  list.run();
});

watch([statusFilter, productId, locationId, search], () => {
  page.value = 1;
});

watch([statusFilter, productId, locationId, search, page, limit], () => {
  list.run();
});
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Scrap Orders"
      subtitle="Record damaged, expired, or lost goods and automatically write off inventory valuation."
    >
      <template #actions>
        <v-btn
          v-if="canManage"
          color="primary"
          prepend-icon="mdi-delete-alert-outline"
          class="text-none"
          elevation="0"
          @click="openCreateDialog"
        >
          New Scrap Order
        </v-btn>
      </template>
    </PageHeader>

    <FilterToolbar v-model="statusFilter" :options="statusOptions" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Search scrap number, product, lot or reason…" />
      </template>
    </FilterToolbar>

    <v-alert v-if="list.error.value || actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ list.error.value || actionError }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="items"
      :loading="list.loading.value"
      :total="total"
      :page="page"
      :limit="limit"
      empty-icon="mdi-delete-alert-outline"
      empty-title="No scrap orders yet"
      empty-description="Record damaged, expired, or lost inventory here."
      :empty-action-label="canManage ? 'New Scrap Order' : undefined"
      @empty-action="openCreateDialog"
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="openDetail"
    >
      <template #cell:scrapNumber="{ item }">
        <span class="font-weight-semibold">{{ item.scrapNumber }}</span>
        <div v-if="item.origin" class="text-caption text-medium-emphasis">Ref: {{ item.origin }}</div>
      </template>

      <template #cell:productName="{ item }">
        <button type="button" class="link-btn font-weight-medium" @click.stop="openProduct(item.productId, item.productName)">
          {{ item.productName }}
        </button>
        <div v-if="item.productSku" class="text-caption text-medium-emphasis">{{ item.productSku }}</div>
      </template>

      <template #cell:quantity="{ item }">
        <span class="num font-weight-semibold text-error">-{{ formatQty(item.quantity) }}</span>
        <span class="text-caption text-medium-emphasis ml-1">{{ item.uomSymbol }}</span>
      </template>

      <template #cell:lotNumber="{ item }">
        <v-chip v-if="item.lotNumber" size="x-small" variant="tonal" color="primary">
          {{ item.lotNumber }}
        </v-chip>
        <span v-else class="text-medium-emphasis">—</span>
      </template>

      <template #cell:sourceLocationName="{ item }">
        <div>{{ item.sourceLocationCode }} → {{ item.scrapLocationCode }}</div>
        <div class="text-caption text-medium-emphasis">{{ item.sourceLocationName }}</div>
      </template>

      <template #cell:totalCost="{ item }">
        <span class="num font-weight-medium">{{ item.totalCost === null ? '—' : formatIdr(item.totalCost) }}</span>
        <div v-if="item.unitCost !== null" class="text-caption text-medium-emphasis">@ {{ formatIdr(item.unitCost) }}</div>
      </template>

      <template #cell:status="{ item }">
        <v-chip :color="statusColor(item.status)" size="small" variant="tonal" class="font-weight-medium">
          {{ statusLabel(item.status) }}
        </v-chip>
      </template>

      <template #cell:createdAt="{ item }">
        <span class="num">{{ formatDate(item.createdAt, true) }}</span>
      </template>

      <template #actions="{ item }">
        <div class="d-flex align-center gap-1">
          <v-btn
            v-if="canManage && item.status === 'DRAFT'"
            size="small"
            variant="text"
            color="success"
            icon="mdi-check-circle-outline"
            aria-label="Validate scrap order"
            title="Validate"
            @click.stop="promptValidate(item)"
          />
          <v-btn
            v-if="canManage && item.status === 'DRAFT'"
            size="small"
            variant="text"
            color="warning"
            icon="mdi-cancel"
            aria-label="Cancel scrap order"
            title="Cancel"
            @click.stop="promptCancel(item)"
          />
          <v-btn
            v-if="canManage && (item.status === 'DRAFT' || item.status === 'CANCELLED')"
            size="small"
            variant="text"
            color="error"
            icon="mdi-delete-outline"
            aria-label="Delete scrap order"
            title="Delete"
            @click.stop="promptDelete(item)"
          />
        </div>
      </template>
    </DataTable>

    <!-- Create Scrap Dialog -->
    <v-dialog v-model="isNewModalOpen" max-width="620" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <div class="d-flex align-center">
            <v-icon icon="mdi-delete-alert-outline" color="error" class="mr-2" />
            <span class="text-h6">New Scrap Order</span>
          </div>
          <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="isNewModalOpen = false" />
        </v-card-title>

        <v-card-text class="px-4 py-2">
          <v-alert v-if="modalError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="modalError = null">
            {{ modalError }}
          </v-alert>

          <v-row dense>
            <v-col cols="12">
              <v-autocomplete
                v-model="form.productId"
                :items="lookups.products.value"
                item-title="name"
                item-value="id"
                label="Product *"
                variant="outlined"
                density="comfortable"
                placeholder="Search product…"
                @update:model-value="onProductSelected"
              >
                <template #item="{ props, item }">
                  <v-list-item v-bind="props" :subtitle="item.raw.internalReference ? 'SKU: ' + item.raw.internalReference : undefined" />
                </template>
              </v-autocomplete>
            </v-col>

            <v-col v-if="selectedProductStock" cols="12" class="mb-2">
              <v-alert density="compact" variant="tonal" color="info" icon="mdi-information-outline">
                On hand: <strong>{{ formatQty(selectedProductStock.onHand) }} {{ selectedProductStock.baseUomSymbol }}</strong>
                (Available: {{ formatQty(selectedProductStock.available) }})
              </v-alert>
            </v-col>

            <v-col v-if="isTracked" cols="12">
              <v-autocomplete
                v-model="form.lotId"
                :items="availableLots"
                item-title="lotNumber"
                item-value="id"
                label="Lot / Serial Number *"
                variant="outlined"
                density="comfortable"
                :loading="lotsLoading"
                placeholder="Select lot / serial…"
              >
                <template #item="{ props, item }">
                  <v-list-item
                    v-bind="props"
                    :subtitle="item.raw.expirationDate ? 'Expires: ' + formatDate(item.raw.expirationDate) : undefined"
                  />
                </template>
              </v-autocomplete>
            </v-col>

            <v-col cols="12" sm="6">
              <v-select
                v-model="form.sourceLocationId"
                :items="lookups.locationOptions.value"
                item-title="title"
                item-value="value"
                label="Source Location *"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="form.quantity"
                label="Quantity *"
                type="number"
                min="0.0001"
                step="any"
                variant="outlined"
                density="comfortable"
                :suffix="selectedProduct?.baseUomSymbol || 'pcs'"
              />
            </v-col>

            <v-col cols="12">
              <v-select
                v-model="form.reason"
                :items="[
                  'Damaged during handling / transit',
                  'Expired / past shelf life',
                  'Quality control reject',
                  'Physical loss / shrinkage',
                  'Testing / sample consumption',
                  'Other',
                ]"
                label="Reason *"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                v-model="form.origin"
                label="Source Document (Optional)"
                placeholder="e.g. Delivery or Receipt number"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12">
              <v-checkbox
                v-model="form.autoValidate"
                label="Validate and post stock write-off immediately"
                color="primary"
                density="compact"
                hide-details
              />
            </v-col>
          </v-row>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" :disabled="modalLoading" @click="isNewModalOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" class="text-none" :loading="modalLoading" @click="submitCreate">
            {{ form.autoValidate ? 'Validate Scrap' : 'Save Draft' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Detail Modal -->
    <v-dialog v-model="isDetailOpen" max-width="580">
      <v-card v-if="detailOrder" class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <div>
            <div class="text-h6 font-weight-bold">{{ detailOrder.scrapNumber }}</div>
            <div class="text-caption text-medium-emphasis">Scrap Order Detail</div>
          </div>
          <v-chip :color="statusColor(detailOrder.status)" size="small" variant="tonal">
            {{ statusLabel(detailOrder.status) }}
          </v-chip>
        </v-card-title>

        <v-divider class="my-2" />

        <v-card-text class="px-4 py-2">
          <dl class="detail-grid">
            <div><dt>Product</dt><dd>{{ detailOrder.productName }} <span v-if="detailOrder.productSku" class="text-medium-emphasis">({{ detailOrder.productSku }})</span></dd></div>
            <div v-if="detailOrder.lotNumber"><dt>Lot / Serial</dt><dd>{{ detailOrder.lotNumber }}</dd></div>
            <div><dt>Quantity</dt><dd class="text-error font-weight-semibold">{{ formatQty(detailOrder.quantity) }} {{ detailOrder.uomSymbol }}</dd></div>
            <div>
              <dt>Cost Write-Off</dt>
              <dd>
                {{ detailOrder.totalCost === null ? '—' : formatIdr(detailOrder.totalCost) }}
                <span v-if="detailOrder.unitCost !== null" class="text-caption text-medium-emphasis">(@ {{ formatIdr(detailOrder.unitCost) }})</span>
              </dd>
            </div>
            <div><dt>Route</dt><dd>{{ detailOrder.sourceLocationCode }} → {{ detailOrder.scrapLocationCode }}</dd></div>
            <div v-if="detailOrder.reason"><dt>Reason</dt><dd>{{ detailOrder.reason }}</dd></div>
            <div v-if="detailOrder.origin"><dt>Origin</dt><dd>{{ detailOrder.origin }}</dd></div>
            <div><dt>Created</dt><dd>{{ formatDate(detailOrder.createdAt, true) }}</dd></div>
            <div v-if="detailOrder.validatedAt"><dt>Validated</dt><dd>{{ formatDate(detailOrder.validatedAt, true) }}</dd></div>
          </dl>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-btn v-if="canManage && detailOrder.status === 'DRAFT'" color="error" variant="outlined" class="text-none" @click="promptCancel(detailOrder)">
            Cancel Scrap
          </v-btn>
          <v-btn v-if="canManage && (detailOrder.status === 'DRAFT' || detailOrder.status === 'CANCELLED')" color="error" variant="text" class="text-none" @click="promptDelete(detailOrder)">
            Delete
          </v-btn>
          <v-spacer />
          <v-btn variant="text" class="text-none" @click="isDetailOpen = false">Close</v-btn>
          <v-btn v-if="canManage && detailOrder.status === 'DRAFT'" color="primary" variant="flat" class="text-none" @click="promptValidate(detailOrder)">
            Validate Scrap
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="isValidateConfirmOpen"
      title="Validate scrap order?"
      :message="`Validate ${orderToValidate?.scrapNumber}? ${orderToValidate?.quantity} ${orderToValidate?.uomSymbol} will be removed from stock and posted to inventory valuation.`"
      confirm-text="Validate Scrap"
      color="primary"
      icon="mdi-check-circle-outline"
      :loading="isValidating"
      @confirm="confirmValidate"
    />

    <ConfirmDialog
      v-model="isCancelConfirmOpen"
      title="Cancel scrap order?"
      :message="`Cancel draft scrap order ${orderToCancel?.scrapNumber}? No stock will be moved.`"
      confirm-text="Cancel Scrap"
      color="error"
      icon="mdi-cancel"
      :loading="isCancelling"
      @confirm="confirmCancel"
    />

    <ConfirmDialog
      v-model="isDeleteConfirmOpen"
      title="Delete scrap order?"
      :message="`Permanently delete ${orderToDelete?.scrapNumber}?`"
      confirm-text="Delete"
      color="error"
      icon="mdi-delete-outline"
      :loading="isDeleting"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.num {
  font-variant-numeric: tabular-nums;
}

.gap-1 {
  gap: 4px;
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px 16px;
  margin: 0;
}

.detail-grid dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
  margin-bottom: 2px;
}

.detail-grid dd {
  font-size: 14px;
  color: var(--erp-text-primary);
  margin: 0;
}

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
