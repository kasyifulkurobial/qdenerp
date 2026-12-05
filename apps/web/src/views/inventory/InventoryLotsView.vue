<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { LotExpirationStatus, LotSerialDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { useAuthStore } from '@/stores/auth';
import { formatDate, formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const openTab = useTabNavigation('inventory');
const { openProduct } = useMasterDataNavigation();
const lookups = useInventoryLookups();
const canManage = computed(() => auth.hasPermission('inventory.warehouses.manage'));

const q = (key: string) => (route.query[key] as string) || null;
const search = ref('');
const productId = ref<string | null>(q('productId'));
const expirationStatus = ref<LotExpirationStatus | ''>('');
const page = ref(1);
const limit = ref(25);

// New lot modal
const isCreateOpen = ref(false);
const createLoading = ref(false);
const createError = ref<string | null>(null);
const newLot = ref({
  productId: '',
  lotNumber: '',
  expirationDate: '',
  useDate: '',
  removalDate: '',
  alertDate: '',
  notes: '',
});

const list = useRequest(() =>
  inventoryApi.getLots({
    productId: productId.value ?? undefined,
    search: search.value.trim() || undefined,
    expirationStatus: expirationStatus.value || undefined,
    page: page.value,
    limit: limit.value,
  }),
);

onMounted(() => lookups.load());
watch([productId, search, expirationStatus], () => (page.value = 1));
watch([productId, search, expirationStatus, page, limit], () => list.run(), { immediate: true });

const productItems = computed(() => [{ value: null, title: 'All products' }, ...lookups.productOptions.value]);

const columns: DataTableColumn[] = [
  { key: 'lotNumber', label: 'Lot / Serial Number', width: '220px' },
  { key: 'productName', label: 'Product' },
  { key: 'onHandQuantity', label: 'On Hand', width: '150px' },
  { key: 'expirationDate', label: 'Expiration Date', width: '160px' },
  { key: 'expirationStatus', label: 'Status', width: '150px' },
  { key: 'createdAt', label: 'Created At', width: '150px' },
];

function openLot(row: LotSerialDto) {
  openTab(`/inventory/lots/${row.id}`, `Lot ${row.lotNumber}`, 'mdi-barcode-scan', 'lot-detail', row.id);
}

function openCreateDialog() {
  newLot.value = {
    productId: productId.value || '',
    lotNumber: '',
    expirationDate: '',
    useDate: '',
    removalDate: '',
    alertDate: '',
    notes: '',
  };
  createError.value = null;
  isCreateOpen.value = true;
}

async function handleCreateLot() {
  if (!newLot.value.productId) {
    createError.value = 'Please select a product.';
    return;
  }
  if (!newLot.value.lotNumber.trim()) {
    createError.value = 'Please enter a lot / serial number.';
    return;
  }

  createLoading.value = true;
  createError.value = null;
  try {
    const created = await inventoryApi.createLot({
      productId: newLot.value.productId,
      lotNumber: newLot.value.lotNumber.trim(),
      expirationDate: newLot.value.expirationDate || null,
      useDate: newLot.value.useDate || null,
      removalDate: newLot.value.removalDate || null,
      alertDate: newLot.value.alertDate || null,
      notes: newLot.value.notes.trim() || null,
    });
    isCreateOpen.value = false;
    list.run();
    openLot(created);
  } catch (err: any) {
    createError.value = err.message || 'Could not create lot / serial number.';
  } finally {
    createLoading.value = false;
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
    <PageHeader
      title="Lots & Serial Numbers"
      subtitle="Track batches, individual unit serial numbers, shelf life, and expiration dates."
    >
      <template #actions>
        <v-btn
          v-if="canManage"
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          class="text-none"
          @click="openCreateDialog"
        >
          New Lot / Serial
        </v-btn>
      </template>
    </PageHeader>

    <section class="filters mb-4" aria-label="Lot filters">
      <v-text-field
        v-model="search"
        prepend-inner-icon="mdi-magnify"
        label="Search lot number or product"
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
        v-model="expirationStatus"
        :items="[
          { value: '', title: 'All statuses' },
          { value: 'GOOD', title: 'Good' },
          { value: 'EXPIRING_SOON', title: 'Expiring Soon' },
          { value: 'EXPIRED', title: 'Expired' },
          { value: 'NO_EXPIRY', title: 'No Expiry' },
        ]"
        label="Expiration Status"
        density="compact"
        variant="outlined"
        hide-details
      />
    </section>

    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">
      {{ list.error.value }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      @update:page="(p) => (page = p)"
      @update:limit="(l) => (limit = l)"
      @row-click="openLot"
    >
      <template #cell:lotNumber="{ item }">
        <div class="d-flex align-center gap-1">
          <v-icon icon="mdi-barcode-scan" size="small" color="primary" class="mr-1" />
          <button type="button" class="link-btn font-weight-medium" @click.stop="openLot(item)">
            {{ item.lotNumber }}
          </button>
        </div>
      </template>

      <template #cell:productName="{ item }">
        <div class="d-flex align-center gap-1">
          <button type="button" class="link-btn" @click.stop="openProduct(item.productId, item.productName)">
            {{ item.productName }}
          </button>
          <span v-if="item.productSku" class="sku-chip ml-1">({{ item.productSku }})</span>
        </div>
      </template>

      <template #cell:onHandQuantity="{ item }">
        <span class="font-weight-medium">
          {{ formatQty(item.onHandQuantity) }} {{ item.baseUomSymbol }}
        </span>
      </template>

      <template #cell:expirationDate="{ item }">
        <span>{{ formatDate(item.expirationDate) }}</span>
      </template>

      <template #cell:expirationStatus="{ item }">
        <v-chip :color="getStatusColor(item.expirationStatus)" size="small" variant="tonal">
          {{ getStatusLabel(item.expirationStatus) }}
        </v-chip>
      </template>

      <template #cell:createdAt="{ item }">
        <span>{{ formatDate(item.createdAt) }}</span>
      </template>
    </DataTable>

    <!-- Create Lot Modal -->
    <v-dialog v-model="isCreateOpen" max-width="540" persistent>
      <v-card class="pa-4">
        <v-card-title class="text-h6 font-weight-bold px-0 pt-0">
          New Lot / Serial Number
        </v-card-title>
        <v-card-text class="px-0 py-2">
          <v-alert v-if="createError" type="error" variant="tonal" density="compact" class="mb-3" closable @click:close="createError = null">
            {{ createError }}
          </v-alert>
          <v-autocomplete
            v-model="newLot.productId"
            :items="lookups.productOptions.value"
            label="Product *"
            density="compact"
            variant="outlined"
            class="mb-3"
            @update:search="lookups.searchProducts"
          />
          <v-text-field
            v-model="newLot.lotNumber"
            label="Lot / Serial Number *"
            density="compact"
            variant="outlined"
            placeholder="e.g. LOT-2026-001 or SN-98124"
            class="mb-3"
          />
          <div class="d-flex gap-3 mb-3">
            <v-text-field
              v-model="newLot.expirationDate"
              type="date"
              label="Expiration Date"
              density="compact"
              variant="outlined"
              class="flex-1"
            />
            <v-text-field
              v-model="newLot.useDate"
              type="date"
              label="Best Before Date"
              density="compact"
              variant="outlined"
              class="flex-1"
            />
          </div>
          <div class="d-flex gap-3 mb-3">
            <v-text-field
              v-model="newLot.removalDate"
              type="date"
              label="Removal Date"
              density="compact"
              variant="outlined"
              class="flex-1"
            />
            <v-text-field
              v-model="newLot.alertDate"
              type="date"
              label="Alert Date"
              density="compact"
              variant="outlined"
              class="flex-1"
            />
          </div>
          <v-textarea
            v-model="newLot.notes"
            label="Internal Notes"
            density="compact"
            variant="outlined"
            rows="2"
            auto-grow
          />
        </v-card-text>
        <v-card-actions class="px-0 pb-0 justify-end">
          <v-btn variant="outlined" class="text-none" :disabled="createLoading" @click="isCreateOpen = false">
            Cancel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-none ml-2"
            :loading="createLoading"
            @click="handleCreateLot"
          >
            Create
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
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

