<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ReorderingRuleDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useAuthStore } from '@/stores/auth';
import { formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const openTab = useTabNavigation('inventory');
const { openProduct, openContact } = useMasterDataNavigation();
const lookups = useInventoryLookups();
const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));
const actionError = ref<string | null>(null);

const q = (key: string) => (route.query[key] as string) || null;
const search = ref('');
const productId = ref<string | null>(q('productId'));
const locationId = ref<string | null>(q('locationId'));
const page = ref(1);
const limit = ref(25);

// Add/Edit rule modal
const isModalOpen = ref(false);
const isEditing = ref(false);
const editingRuleId = ref<string | null>(null);
const modalLoading = ref(false);
const modalError = ref<string | null>(null);

const form = ref({
  productId: '',
  locationId: '',
  warehouseId: '',
  vendorId: '',
  minQuantity: 0,
  maxQuantity: 0,
  multipleQuantity: 1,
  leadTimeDays: 0,
});

// Delete confirm dialog
const isDeleteOpen = ref(false);
const deletingRule = ref<ReorderingRuleDto | null>(null);
const deleteLoading = ref(false);

const list = useRequest(() =>
  inventoryApi.getReorderingRules({
    productId: productId.value ?? undefined,
    locationId: locationId.value ?? undefined,
    search: search.value.trim() || undefined,
    page: page.value,
    limit: limit.value,
  }),
);

const suggestions = useRequest(() => inventoryApi.getReplenishmentSuggestions());

onMounted(async () => {
  await lookups.load();
  suggestions.run();
});

watch([productId, locationId, search], () => (page.value = 1));
watch([productId, locationId, search, page, limit], () => list.run(), { immediate: true });

const productItems = computed(() => [{ value: null, title: 'All products' }, ...lookups.productOptions.value]);
const locationItems = computed(() => [
  { value: null, title: 'All locations' },
  ...lookups.locations.value.filter((l) => l.type === 'INTERNAL').map((l) => ({ value: l.id, title: `${l.code} — ${l.name}` })),
]);

const internalLocations = computed(() =>
  lookups.locations.value.filter((l) => l.type === 'INTERNAL').map((l) => ({ value: l.id, title: `${l.code} — ${l.name}`, warehouseId: l.warehouseId })),
);

const columns = computed<DataTableColumn[]>(() => [
  { key: 'productName', label: 'Product' },
  { key: 'locationCode', label: 'Location', width: '150px' },
  { key: 'minQuantity', label: 'Min Qty', width: '110px' },
  { key: 'maxQuantity', label: 'Max Qty', width: '110px' },
  { key: 'multipleQuantity', label: 'Multiple', width: '100px' },
  { key: 'currentOnHand', label: 'On Hand', width: '120px' },
  { key: 'currentForecasted', label: 'Forecasted', width: '120px' },
  { key: 'vendorName', label: 'Preferred Vendor', width: '180px' },
]);

function openNewRuleDialog() {
  isEditing.value = false;
  editingRuleId.value = null;
  form.value = {
    productId: productId.value || '',
    locationId: locationId.value || (internalLocations.value[0]?.value ?? ''),
    warehouseId: '',
    vendorId: '',
    minQuantity: 10,
    maxQuantity: 50,
    multipleQuantity: 1,
    leadTimeDays: 0,
  };
  modalError.value = null;
  isModalOpen.value = true;
}

function openEditRuleDialog(rule: ReorderingRuleDto) {
  isEditing.value = true;
  editingRuleId.value = rule.id;
  form.value = {
    productId: rule.productId,
    locationId: rule.locationId,
    warehouseId: rule.warehouseId || '',
    vendorId: rule.vendorId || '',
    minQuantity: Number(rule.minQuantity),
    maxQuantity: Number(rule.maxQuantity),
    multipleQuantity: Number(rule.multipleQuantity),
    leadTimeDays: rule.leadTimeDays,
  };
  modalError.value = null;
  isModalOpen.value = true;
}

async function handleSaveRule() {
  if (!form.value.productId) {
    modalError.value = 'Please select a product.';
    return;
  }
  if (!form.value.locationId) {
    modalError.value = 'Please select a location.';
    return;
  }
  if (form.value.minQuantity > form.value.maxQuantity) {
    modalError.value = 'Min quantity cannot be greater than max quantity.';
    return;
  }

  modalLoading.value = true;
  modalError.value = null;
  try {
    if (isEditing.value && editingRuleId.value) {
      await inventoryApi.updateReorderingRule(editingRuleId.value, {
        vendorId: form.value.vendorId || null,
        minQuantity: form.value.minQuantity,
        maxQuantity: form.value.maxQuantity,
        multipleQuantity: form.value.multipleQuantity,
        leadTimeDays: form.value.leadTimeDays,
      });
    } else {
      await inventoryApi.createReorderingRule({
        productId: form.value.productId,
        locationId: form.value.locationId,
        warehouseId: form.value.warehouseId || undefined,
        vendorId: form.value.vendorId || undefined,
        minQuantity: form.value.minQuantity,
        maxQuantity: form.value.maxQuantity,
        multipleQuantity: form.value.multipleQuantity,
        leadTimeDays: form.value.leadTimeDays,
      });
    }
    isModalOpen.value = false;
    list.run();
    suggestions.run();
  } catch (err: any) {
    modalError.value = err.message || 'Could not save reordering rule.';
  } finally {
    modalLoading.value = false;
  }
}

function promptDelete(rule: ReorderingRuleDto) {
  deletingRule.value = rule;
  isDeleteOpen.value = true;
}

async function confirmDelete() {
  if (!deletingRule.value) return;
  deleteLoading.value = true;
  actionError.value = null;
  try {
    await inventoryApi.deleteReorderingRule(deletingRule.value.id);
    isDeleteOpen.value = false;
    deletingRule.value = null;
    list.run();
    suggestions.run();
  } catch (err: any) {
    actionError.value = err?.message || 'Could not delete reordering rule.';
    isDeleteOpen.value = false;
  } finally {
    deleteLoading.value = false;
  }
}

function openReplenishment() {
  openTab('/inventory/replenishment', 'Replenishment', 'mdi-cart-arrow-down', 'replenishment');
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Reordering Rules"
      subtitle="Define minimum and maximum stock levels per product and location to automate procurement."
    >
      <template #actions>
        <v-btn
          v-if="suggestions.data.value && suggestions.data.value.length > 0"
          color="warning"
          variant="tonal"
          prepend-icon="mdi-alert-circle-outline"
          class="text-none mr-2"
          @click="openReplenishment"
        >
          Replenishment Needed ({{ suggestions.data.value.length }})
        </v-btn>
        <v-btn
          v-if="canManage"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none"
          @click="openNewRuleDialog"
        >
          New Reordering Rule
        </v-btn>
      </template>
    </PageHeader>

    <section class="filters mb-4" aria-label="Reordering rule filters">
      <v-text-field
        v-model="search"
        prepend-inner-icon="mdi-magnify"
        label="Search product or vendor"
        density="compact"
        variant="outlined"
        hide-details
        clearable
      />
      <v-autocomplete
        v-model="productId"
        :items="productItems"
        label="Product"
        density="compact"
        variant="outlined"
        hide-details
        clearable
        @update:search="lookups.searchProducts"
      />
      <v-select
        v-model="locationId"
        :items="locationItems"
        label="Location"
        density="compact"
        variant="outlined"
        hide-details
        clearable
      />
    </section>

    <v-alert v-if="list.error.value || actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ list.error.value || actionError }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      @update:page="(p) => (page = p)"
      @update:limit="(l) => (limit = l)"
      @row-click="(r) => canManage && openEditRuleDialog(r)"
    >
      <template #cell:productName="{ item }">
        <div class="d-flex align-center gap-1">
          <button type="button" class="link-btn font-weight-medium" @click.stop="openProduct(item.productId, item.productName)">
            {{ item.productName }}
          </button>
          <span v-if="item.productSku" class="sku-chip ml-1">({{ item.productSku }})</span>
        </div>
      </template>

      <template #cell:locationCode="{ item }">
        <span>{{ item.locationCode }}</span>
      </template>

      <template #cell:minQuantity="{ item }">
        <span>{{ formatQty(item.minQuantity) }} {{ item.baseUomSymbol }}</span>
      </template>

      <template #cell:maxQuantity="{ item }">
        <span>{{ formatQty(item.maxQuantity) }} {{ item.baseUomSymbol }}</span>
      </template>

      <template #cell:multipleQuantity="{ item }">
        <span>{{ formatQty(item.multipleQuantity) }}</span>
      </template>

      <template #cell:currentOnHand="{ item }">
        <span class="font-weight-medium">{{ formatQty(item.currentOnHand) }} {{ item.baseUomSymbol }}</span>
      </template>

      <template #cell:currentForecasted="{ item }">
        <span
          class="font-weight-bold"
          :class="{ 'text-error': Number(item.currentForecasted) < Number(item.minQuantity), 'text-success': Number(item.currentForecasted) >= Number(item.minQuantity) }"
        >
          {{ formatQty(item.currentForecasted) }} {{ item.baseUomSymbol }}
        </span>
      </template>

      <template #cell:vendorName="{ item }">
        <button v-if="item.vendorId && item.vendorName" type="button" class="link-btn" @click.stop="openContact(item.vendorId, item.vendorName)">
          {{ item.vendorName }}
        </button>
        <span v-else class="text-medium-emphasis">—</span>
      </template>

      <template v-if="canManage" #actions="{ item }">
        <div class="d-flex gap-1">
          <v-btn icon="mdi-pencil-outline" variant="text" size="small" aria-label="Edit reordering rule" @click.stop="openEditRuleDialog(item)" />
          <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" aria-label="Delete reordering rule" @click.stop="promptDelete(item)" />
        </div>
      </template>
    </DataTable>

    <!-- Modal Form -->
    <v-dialog v-model="isModalOpen" max-width="500" persistent>
      <v-card class="pa-4">
        <v-card-title class="text-h6 font-weight-bold px-0 pt-0">
          {{ isEditing ? 'Edit Reordering Rule' : 'New Reordering Rule' }}
        </v-card-title>
        <v-card-text class="px-0 py-2">
          <v-alert v-if="modalError" type="error" variant="tonal" density="compact" class="mb-3" closable @click:close="modalError = null">
            {{ modalError }}
          </v-alert>

          <v-autocomplete
            v-if="!isEditing"
            v-model="form.productId"
            :items="lookups.productOptions.value"
            label="Product *"
            density="compact"
            variant="outlined"
            class="mb-3"
            @update:search="lookups.searchProducts"
          />

          <v-select
            v-if="!isEditing"
            v-model="form.locationId"
            :items="internalLocations"
            label="Internal Stock Location *"
            density="compact"
            variant="outlined"
            class="mb-3"
          />

          <div class="d-flex gap-3 mb-3">
            <v-text-field
              v-model.number="form.minQuantity"
              type="number"
              min="0"
              label="Minimum Quantity *"
              hint="Trigger replenishment when forecasted stock falls below this level"
              persistent-hint
              density="compact"
              variant="outlined"
              class="flex-1"
            />
            <v-text-field
              v-model.number="form.maxQuantity"
              type="number"
              min="0"
              label="Maximum Quantity *"
              hint="Target stock level to replenish up to"
              persistent-hint
              density="compact"
              variant="outlined"
              class="flex-1"
            />
          </div>

          <div class="d-flex gap-3 mb-3">
            <v-text-field
              v-model.number="form.multipleQuantity"
              type="number"
              min="0.0001"
              label="Multiple Quantity"
              hint="Order in batches/multiples of this amount"
              persistent-hint
              density="compact"
              variant="outlined"
              class="flex-1"
            />
            <v-text-field
              v-model.number="form.leadTimeDays"
              type="number"
              min="0"
              label="Lead Time (Days)"
              density="compact"
              variant="outlined"
              class="flex-1"
            />
          </div>
        </v-card-text>
        <v-card-actions class="px-0 pb-0 justify-end">
          <v-btn variant="outlined" class="text-none" :disabled="modalLoading" @click="isModalOpen = false">
            Cancel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-none ml-2"
            :loading="modalLoading"
            @click="handleSaveRule"
          >
            {{ isEditing ? 'Save Changes' : 'Create Rule' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Delete Reordering Rule?"
      :message="`Are you sure you want to delete the rule for ${deletingRule?.productName} at ${deletingRule?.locationCode}?`"
      confirm-text="Delete Rule"
      color="error"
      icon="mdi-delete-alert-outline"
      :loading="deleteLoading"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}

.sku-chip {
  color: var(--erp-text-secondary);
  font-size: 0.85em;
}

.link-btn {
  background: none;
  border: none;
  color: var(--erp-primary);
  cursor: pointer;
  padding: 0;
  text-align: left;
}

.link-btn:hover {
  text-decoration: underline;
}

.link-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.flex-1 {
  flex: 1;
}

.gap-1 {
  gap: 4px;
}

.gap-3 {
  gap: 12px;
}
</style>

