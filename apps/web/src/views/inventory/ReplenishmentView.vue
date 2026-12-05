<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ContactListItemDto, GeneratedRfqRef, ReplenishmentSuggestionDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { formatQty } from '@/features/inventory/inventory.meta';

const auth = useAuthStore();
const registry = useModuleRegistryStore();
const { openProduct, openContact } = useMasterDataNavigation();
const openTab = useTabNavigation('purchase');

const canOrder = computed(() => auth.hasPermission('inventory.warehouses.manage') && auth.hasPermission('purchase.create'));
const loading = ref(false);
const error = ref<string | null>(null);
const suggestions = ref<ReplenishmentSuggestionDto[]>([]);
const orderQuantities = ref<Record<string, number>>({});
const selectedVendors = ref<Record<string, string | null>>({});
const vendors = ref<ContactListItemDto[]>([]);
const selectedRuleIds = ref<string[]>([]);
const orderLoading = ref(false);
const generatedRfqs = ref<GeneratedRfqRef[]>([]);

const vendorOptions = computed(() => vendors.value.map((v) => ({ value: v.id, title: v.name })));

async function loadVendors() {
  if (!registry.isModuleInstalled('contacts') || !auth.hasPermission('contacts.read')) return;
  try {
    const res = await contactsApiService.getContacts({ isActive: true, isVendor: true, limit: 100 });
    vendors.value = res.data;
  } catch {
    vendors.value = [];
  }
}

async function loadSuggestions() {
  loading.value = true;
  error.value = null;
  try {
    const list = await inventoryApi.getReplenishmentSuggestions();
    suggestions.value = list;
    orderQuantities.value = Object.fromEntries(list.map((s) => [s.ruleId, Number(s.toOrderQuantity)]));
    selectedVendors.value = Object.fromEntries(list.map((s) => [s.ruleId, s.vendorId]));
    selectedRuleIds.value = list.map((s) => s.ruleId);
  } catch (err: any) {
    error.value = err.message || 'Could not load replenishment suggestions.';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadSuggestions();
  loadVendors();
});

const allSelected = computed(() => suggestions.value.length > 0 && selectedRuleIds.value.length === suggestions.value.length);

function toggleSelectAll() {
  if (allSelected.value) {
    selectedRuleIds.value = [];
  } else {
    selectedRuleIds.value = suggestions.value.map((s) => s.ruleId);
  }
}

function toggleSelect(ruleId: string) {
  const idx = selectedRuleIds.value.indexOf(ruleId);
  if (idx > -1) {
    selectedRuleIds.value.splice(idx, 1);
  } else {
    selectedRuleIds.value.push(ruleId);
  }
}

async function orderItems(ruleIds: string[]) {
  if (ruleIds.length === 0) return;
  orderLoading.value = true;
  error.value = null;
  try {
    const items = ruleIds.map((id) => ({
      ruleId: id,
      quantity: orderQuantities.value[id],
      vendorId: selectedVendors.value[id] || undefined,
    }));

    const res = await inventoryApi.runReplenishment({ items });
    generatedRfqs.value = res.generatedRfqs;
    await loadSuggestions();
  } catch (err: any) {
    error.value = err.message || 'Could not generate replenishment RFQ.';
  } finally {
    orderLoading.value = false;
  }
}

function openPurchaseOrder(po: GeneratedRfqRef) {
  openTab(`/purchase/orders/${po.purchaseOrderId}`, po.documentNumber, 'mdi-file-document-outline', 'purchase-detail', po.purchaseOrderId);
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader
      title="Replenishment Workbench"
      subtitle="Deficiencies where forecasted stock falls below minimum threshold. Review and trigger draft Purchase RFQs."
    >
      <template #actions>
        <v-btn
          v-if="canOrder && suggestions.length > 0"
          color="primary"
          variant="flat"
          prepend-icon="mdi-cart-arrow-down"
          class="text-none"
          :disabled="selectedRuleIds.length === 0 || orderLoading"
          :loading="orderLoading"
          @click="orderItems(selectedRuleIds)"
        >
          Order Selected ({{ selectedRuleIds.length }})
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="generatedRfqs.length > 0" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="generatedRfqs = []">
      <strong>Replenishment RFQs generated successfully:</strong>
      <div class="d-flex flex-wrap gap-2 mt-2">
        <v-chip
          v-for="rfq in generatedRfqs"
          :key="rfq.purchaseOrderId"
          color="success"
          variant="flat"
          size="small"
          class="cursor-pointer font-weight-medium"
          @click="openPurchaseOrder(rfq)"
        >
          <v-icon icon="mdi-file-document-outline" size="x-small" class="mr-1" />
          {{ rfq.documentNumber }} ({{ rfq.vendorName }} — {{ rfq.itemCount }} items)
        </v-chip>
      </div>
    </v-alert>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">
      {{ error }}
    </v-alert>

    <LoadingState v-if="loading && suggestions.length === 0" :rows="4" :columns="6" />

    <div v-else-if="suggestions.length === 0" class="doc-card text-center py-8">
      <v-icon icon="mdi-check-decagram" size="48" color="success" class="mb-2" />
      <h3 class="text-h6 font-weight-bold">Inventory Levels are Healthy</h3>
      <p class="text-medium-emphasis mt-1">All products are currently at or above their minimum safety stock threshold.</p>
    </div>

    <div v-else class="doc-card">
      <div class="table-scroll">
        <table class="replenish-table">
          <thead>
            <tr>
              <th style="width: 40px;">
                <v-checkbox-btn :model-value="allSelected" @click.stop="toggleSelectAll" />
              </th>
              <th>Product</th>
              <th>Location</th>
              <th class="num">On Hand</th>
              <th class="num">Reserved</th>
              <th class="num">Incoming</th>
              <th class="num">Forecasted</th>
              <th class="num">Min / Max</th>
              <th class="num" style="min-width: 140px;">To Order</th>
              <th>Preferred Vendor</th>
              <th style="width: 90px;">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in suggestions" :key="s.ruleId" :class="{ 'row-selected': selectedRuleIds.includes(s.ruleId) }">
              <td>
                <v-checkbox-btn :model-value="selectedRuleIds.includes(s.ruleId)" @click.stop="toggleSelect(s.ruleId)" />
              </td>
              <td>
                <div class="d-flex align-center gap-1">
                  <button type="button" class="link-btn font-weight-medium" @click="openProduct(s.productId, s.productName)">
                    {{ s.productName }}
                  </button>
                  <span v-if="s.productSku" class="sku-chip ml-1">({{ s.productSku }})</span>
                </div>
              </td>
              <td>{{ s.locationCode }}</td>
              <td class="num">{{ formatQty(s.onHandQuantity) }} {{ s.baseUomSymbol }}</td>
              <td class="num text-medium-emphasis">{{ formatQty(s.reservedQuantity) }}</td>
              <td class="num text-primary">{{ formatQty(s.incomingQuantity) }}</td>
              <td class="num font-weight-bold text-error">
                {{ formatQty(s.forecastedQuantity) }} {{ s.baseUomSymbol }}
              </td>
              <td class="num text-medium-emphasis">
                {{ formatQty(s.minQuantity) }} / {{ formatQty(s.maxQuantity) }}
              </td>
              <td class="num">
                <v-text-field
                  v-model.number="orderQuantities[s.ruleId]"
                  type="number"
                  min="0.0001"
                  step="any"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="qty-field"
                  :suffix="s.baseUomSymbol"
                />
              </td>
              <td>
                <button v-if="s.vendorId && s.vendorName" type="button" class="link-btn" @click="openContact(s.vendorId, s.vendorName)">
                  {{ s.vendorName }}
                </button>
                <v-autocomplete
                  v-else-if="canOrder && vendorOptions.length > 0"
                  v-model="selectedVendors[s.ruleId]"
                  :items="vendorOptions"
                  placeholder="Select vendor…"
                  density="compact"
                  variant="outlined"
                  hide-details
                  clearable
                  style="min-width: 180px;"
                />
                <span v-else class="text-error font-italic">No vendor assigned</span>
              </td>
              <td>
                <v-btn
                  v-if="canOrder"
                  size="small"
                  variant="tonal"
                  color="primary"
                  class="text-none"
                  :disabled="orderLoading || (!s.vendorId && !selectedVendors[s.ruleId])"
                  @click="orderItems([s.ruleId])"
                >
                  Order
                </v-btn>
                <span v-else class="text-medium-emphasis">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.doc-card {
  background: var(--erp-card-bg, #ffffff);
  border: 1px solid var(--erp-border, #e0e0e0);
  border-radius: 8px;
  padding: 16px;
}

.table-scroll {
  overflow-x: auto;
}

.replenish-table {
  width: 100%;
  border-collapse: collapse;
}

.replenish-table th,
.replenish-table td {
  padding: 8px 12px;
  text-align: left;
  border-bottom: 1px solid var(--erp-border, #e0e0e0);
  font-size: 0.9rem;
}

.replenish-table th {
  background: var(--erp-table-header-bg, #f8f9fa);
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.replenish-table th.num,
.replenish-table td.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.row-selected {
  background-color: var(--erp-table-selected-bg, #f0f7ff);
}

.qty-field {
  max-width: 130px;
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

.cursor-pointer {
  cursor: pointer;
}

.gap-1 {
  gap: 4px;
}

.gap-2 {
  gap: 8px;
}
</style>

