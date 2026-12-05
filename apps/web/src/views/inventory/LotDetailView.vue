<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { LotExpirationStatus, LotSerialDto, LotTraceabilityReportDto, MrpLotGenealogyDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { formatDate, formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const openTab = useTabNavigation('inventory');
const { openProduct } = useMasterDataNavigation();
const nav = useInventoryNavigation();

const lotId = computed(() => route.params.id as string);
const loading = ref(false);
const error = ref<string | null>(null);
const lot = ref<LotSerialDto | null>(null);
const traceability = ref<LotTraceabilityReportDto | null>(null);
// Production genealogy (Manufacturing): the lots that made this one and the orders that used it
const genealogy = ref<MrpLotGenealogyDto | null>(null);
const auth = useAuthStore();
const registry = useModuleRegistryStore();
const genealogyVisible = computed(() => registry.isModuleInstalled('manufacturing') && auth.hasPermission('manufacturing.read'));
const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));

// Edit dates dialog
const isEditOpen = ref(false);
const editLoading = ref(false);
const editError = ref<string | null>(null);
const editForm = ref({
  expirationDate: '',
  useDate: '',
  removalDate: '',
  alertDate: '',
  notes: '',
});

async function loadData() {
  if (!lotId.value) return;
  loading.value = true;
  error.value = null;
  try {
    const [lotRes, traceRes] = await Promise.all([
      inventoryApi.getLot(lotId.value),
      inventoryApi.getLotTraceability(lotId.value),
    ]);
    lot.value = lotRes;
    traceability.value = traceRes;
    genealogy.value = null;
    if (genealogyVisible.value) genealogy.value = await manufacturingApi.getLotGenealogy(lotId.value).catch(() => null);
  } catch (err: any) {
    error.value = err.message || 'Could not load lot details.';
  } finally {
    loading.value = false;
  }
}

onMounted(() => loadData());
watch(lotId, () => loadData());

function openEditDialog() {
  if (!lot.value) return;
  editForm.value = {
    expirationDate: lot.value.expirationDate ? lot.value.expirationDate.split('T')[0]! : '',
    useDate: lot.value.useDate ? lot.value.useDate.split('T')[0]! : '',
    removalDate: lot.value.removalDate ? lot.value.removalDate.split('T')[0]! : '',
    alertDate: lot.value.alertDate ? lot.value.alertDate.split('T')[0]! : '',
    notes: lot.value.notes || '',
  };
  editError.value = null;
  isEditOpen.value = true;
}

async function handleSaveEdit() {
  if (!lot.value) return;
  editLoading.value = true;
  editError.value = null;
  try {
    const updated = await inventoryApi.updateLot(lot.value.id, {
      expirationDate: editForm.value.expirationDate || null,
      useDate: editForm.value.useDate || null,
      removalDate: editForm.value.removalDate || null,
      alertDate: editForm.value.alertDate || null,
      notes: editForm.value.notes.trim() || null,
    });
    lot.value = updated;
    isEditOpen.value = false;
  } catch (err: any) {
    editError.value = err.message || 'Could not update lot details.';
  } finally {
    editLoading.value = false;
  }
}

function getStatusColor(status: LotExpirationStatus) {
  switch (status) {
    case 'GOOD':
      return 'success';
    case 'EXPIRING_SOON':
      return 'warning';
    case 'EXPIRED':
      return 'error';
    default:
      return 'secondary';
  }
}

function getStatusLabel(status: LotExpirationStatus) {
  switch (status) {
    case 'GOOD':
      return 'Good';
    case 'EXPIRING_SOON':
      return 'Expiring Soon';
    case 'EXPIRED':
      return 'Expired';
    default:
      return 'No Expiry';
  }
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !lot" :rows="4" :columns="3" />
    <EmptyState
      v-else-if="error && !lot"
      icon="mdi-alert-circle-outline"
      title="Lot / Serial number not found"
      :description="error"
    />

    <template v-else-if="lot">
      <PageHeader
        :title="`Lot: ${lot.lotNumber}`"
        :subtitle="`${lot.productName} ${lot.productSku ? `(${lot.productSku})` : ''}`"
      >
        <template #actions>
          <v-chip :color="getStatusColor(lot.expirationStatus)" size="small" variant="tonal" class="mr-2">
            {{ getStatusLabel(lot.expirationStatus) }}
          </v-chip>
          <v-btn
            v-if="canManage"
            variant="outlined"
            prepend-icon="mdi-pencil-outline"
            class="text-none"
            @click="openEditDialog"
          >
            Edit Dates & Notes
          </v-btn>
        </template>
      </PageHeader>

      <div class="doc-card mb-6">
        <h2 class="section-title">General Information</h2>
        <dl class="facts-grid">
          <div>
            <dt>Product</dt>
            <dd>
              <button type="button" class="link-btn font-weight-medium" @click="openProduct(lot.productId, lot.productName)">
                {{ lot.productName }}
              </button>
            </dd>
          </div>
          <div>
            <dt>On Hand Balance</dt>
            <dd class="font-weight-bold text-primary">
              {{ formatQty(lot.onHandQuantity) }} {{ lot.baseUomSymbol }}
            </dd>
          </div>
          <div>
            <dt>Expiration Date</dt>
            <dd>{{ formatDate(lot.expirationDate) }}</dd>
          </div>
          <div>
            <dt>Best Before Date</dt>
            <dd>{{ formatDate(lot.useDate) }}</dd>
          </div>
          <div>
            <dt>Removal Date</dt>
            <dd>{{ formatDate(lot.removalDate) }}</dd>
          </div>
          <div>
            <dt>Alert Date</dt>
            <dd>{{ formatDate(lot.alertDate) }}</dd>
          </div>
          <div class="span-2">
            <dt>Internal Notes</dt>
            <dd>{{ lot.notes || '—' }}</dd>
          </div>
        </dl>
      </div>

      <!-- Location breakdown -->
      <div class="doc-card mb-6">
        <h2 class="section-title">On-Hand Location Breakdown</h2>
        <div v-if="!lot.locations || lot.locations.length === 0" class="text-medium-emphasis py-2">
          No stock on hand at internal locations.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Location Code</th>
                <th>Location Name</th>
                <th class="num">On-Hand Quantity</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="loc in lot.locations" :key="loc.locationId">
                <td class="font-weight-medium">{{ loc.locationCode }}</td>
                <td>{{ loc.locationName }}</td>
                <td class="num font-weight-bold">{{ formatQty(loc.quantity) }} {{ loc.uomSymbol }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-if="genealogy && (genealogy.producedBy || genealogy.consumedIn.length)" class="doc-card mb-4">
        <h2 class="section-title">Production</h2>
        <section v-if="genealogy.producedBy" aria-label="Made from">
          <h3 class="chain-title">Made in {{ genealogy.producedBy.number }} from</h3>
          <ul class="chain-list">
            <li v-for="(c, i) in genealogy.producedBy.components" :key="i">
              <strong>{{ c.productName }}</strong>
              <div class="chain-sub">lot {{ c.lotNumber }}, {{ formatQty(c.quantity) }} {{ c.uomSymbol }}</div>
            </li>
          </ul>
        </section>
        <section v-if="genealogy.consumedIn.length" aria-label="Used in">
          <h3 class="chain-title">Used in</h3>
          <ul class="chain-list">
            <li v-for="u in genealogy.consumedIn" :key="u.productionId + u.quantity">
              <strong>{{ u.number }}</strong> <span class="text-medium-emphasis">· {{ u.productName }}{{ u.finishedLotNumber ? `, lot ${u.finishedLotNumber}` : '' }}</span>
              <div class="chain-sub">{{ formatQty(u.quantity) }} {{ u.uomSymbol }} consumed</div>
            </li>
          </ul>
        </section>
      </div>

      <!-- Upstream, stock now and downstream (Odoo traceability) -->
      <div class="doc-card chain">
        <h2 class="section-title">Where it came from and where it went</h2>
        <div class="chain-grid">
          <section aria-label="Received from">
            <h3 class="chain-title">Received from</h3>
            <p v-if="!traceability?.upstream?.length" class="text-medium-emphasis">No receipt from a supplier.</p>
            <ul v-else class="chain-list">
              <li v-for="e in traceability.upstream" :key="e.operationId + e.effectiveAt">
                <strong>{{ e.partnerName || 'Supplier' }}</strong>
                <span v-if="e.originDocumentNumber" class="text-medium-emphasis"> · {{ e.originDocumentNumber }}</span>
                <div class="chain-sub">{{ formatQty(e.quantity) }} {{ e.uomSymbol }} on {{ formatDate(e.effectiveAt) }}, put away in {{ e.locationCode }}</div>
                <button type="button" class="link-btn" @click="nav.open(`/inventory/operations/${e.operationId}`, e.operationNumber, 'mdi-tray-arrow-down', 'operation', e.operationId)">{{ e.operationNumber }}</button>
              </li>
            </ul>
          </section>
          <section aria-label="In stock now">
            <h3 class="chain-title">In stock now</h3>
            <p v-if="!lot?.locations?.length" class="text-medium-emphasis">Nothing on hand.</p>
            <ul v-else class="chain-list">
              <li v-for="loc in lot.locations" :key="loc.locationId">
                <strong>{{ loc.locationCode }}</strong>
                <div class="chain-sub">{{ formatQty(loc.quantity) }} {{ loc.uomSymbol }}</div>
              </li>
            </ul>
          </section>
          <section aria-label="Delivered to">
            <h3 class="chain-title">Delivered to</h3>
            <p v-if="!traceability?.downstream?.length" class="text-medium-emphasis">Not delivered to a customer yet.</p>
            <ul v-else class="chain-list">
              <li v-for="e in traceability.downstream" :key="e.operationId + e.effectiveAt">
                <strong>{{ e.partnerName || 'Customer' }}</strong>
                <span v-if="e.originDocumentNumber" class="text-medium-emphasis"> · {{ e.originDocumentNumber }}</span>
                <div class="chain-sub">{{ formatQty(e.quantity) }} {{ e.uomSymbol }} on {{ formatDate(e.effectiveAt) }}, from {{ e.locationCode }}</div>
                <button type="button" class="link-btn" @click="nav.open(`/inventory/operations/${e.operationId}`, e.operationNumber, 'mdi-truck-delivery-outline', 'operation', e.operationId)">{{ e.operationNumber }}</button>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <!-- Upstream & Downstream Traceability Ledger -->
      <div class="doc-card">
        <h2 class="section-title">Traceability Ledger (Audit Trail)</h2>
        <div v-if="!traceability?.movements || traceability.movements.length === 0" class="text-medium-emphasis py-2">
          No stock movements recorded for this lot yet.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Operation</th>
                <th>Type</th>
                <th>Direction</th>
                <th>From</th>
                <th>To</th>
                <th class="num">Quantity</th>
                <th>Partner / Order</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in traceability.movements" :key="m.movementId">
                <td>{{ formatDate(m.effectiveAt, true) }}</td>
                <td>
                  <button
                    type="button"
                    class="link-btn font-weight-medium"
                    @click="nav.openOperation({ id: m.operationId, documentNumber: m.operationNumber, type: m.operationType })"
                  >
                    {{ m.operationNumber }}
                  </button>
                </td>
                <td>
                  <v-chip size="x-small" variant="outlined">{{ m.operationType }}</v-chip>
                </td>
                <td>{{ m.direction === 'IN' ? 'Received' : m.direction === 'OUT' ? 'Delivered' : 'Internal' }}</td>
                <td>{{ m.sourceLocationCode }}</td>
                <td>{{ m.destinationLocationCode }}</td>
                <td class="num font-weight-bold">{{ formatQty(m.quantity) }} {{ m.uomSymbol }}</td>
                <td>
                  <span v-if="m.partnerName">{{ m.partnerName }}</span>
                  <span v-if="m.originDocumentNumber" class="text-medium-emphasis ml-1">({{ m.originDocumentNumber }})</span>
                  <span v-if="!m.partnerName && !m.originDocumentNumber">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Edit Modal -->
      <v-dialog v-model="isEditOpen" max-width="500" persistent>
        <v-card class="pa-4">
          <v-card-title class="text-h6 font-weight-bold px-0 pt-0">
            Edit Dates & Notes
          </v-card-title>
          <v-card-text class="px-0 py-2">
            <v-alert v-if="editError" type="error" variant="tonal" density="compact" class="mb-3" closable @click:close="editError = null">
              {{ editError }}
            </v-alert>
            <div class="d-flex gap-3 mb-3">
              <v-text-field
                v-model="editForm.expirationDate"
                type="date"
                label="Expiration Date"
                density="compact"
                variant="outlined"
                class="flex-1"
              />
              <v-text-field
                v-model="editForm.useDate"
                type="date"
                label="Best Before Date"
                density="compact"
                variant="outlined"
                class="flex-1"
              />
            </div>
            <div class="d-flex gap-3 mb-3">
              <v-text-field
                v-model="editForm.removalDate"
                type="date"
                label="Removal Date"
                density="compact"
                variant="outlined"
                class="flex-1"
              />
              <v-text-field
                v-model="editForm.alertDate"
                type="date"
                label="Alert Date"
                density="compact"
                variant="outlined"
                class="flex-1"
              />
            </div>
            <v-textarea
              v-model="editForm.notes"
              label="Internal Notes"
              density="compact"
              variant="outlined"
              rows="3"
              auto-grow
            />
          </v-card-text>
          <v-card-actions class="px-0 pb-0 justify-end">
            <v-btn variant="outlined" class="text-none" :disabled="editLoading" @click="isEditOpen = false">
              Cancel
            </v-btn>
            <v-btn
              color="primary"
              variant="flat"
              class="text-none ml-2"
              :loading="editLoading"
              @click="handleSaveEdit"
            >
              Save Changes
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
.chain-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 20px;
}

.chain-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.chain-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.chain-sub {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.doc-card {
  background: var(--erp-card-bg, #ffffff);
  border: 1px solid var(--erp-border, #e0e0e0);
  border-radius: 8px;
  padding: 20px;
}

.section-title {
  font-size: 1.1rem;
  font-weight: 600;
  margin-bottom: 16px;
}

.facts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px 24px;
}

.facts-grid dt {
  font-size: 0.85rem;
  color: var(--erp-text-secondary);
  margin-bottom: 4px;
}

.facts-grid dd {
  font-size: 0.95rem;
  margin: 0;
}

.span-2 {
  grid-column: span 2;
}

.table-scroll {
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
}

.data-table th,
.data-table td {
  padding: 10px 14px;
  text-align: left;
  border-bottom: 1px solid var(--erp-border, #e0e0e0);
  font-size: 0.9rem;
}

.data-table th {
  background: var(--erp-table-header-bg, #f8f9fa);
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.data-table th.num,
.data-table td.num {
  text-align: right;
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

.flex-1 {
  flex: 1;
}

.gap-3 {
  gap: 12px;
}
</style>

