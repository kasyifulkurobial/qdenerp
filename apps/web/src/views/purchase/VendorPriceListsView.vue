<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import type { VendorProductPriceDto } from '@nusa-erp/core-manifest';

const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('purchase');

const route = useRoute();
const searchQuery = ref('');
// Smart buttons elsewhere may open this list filtered: /purchase/pricelists?vendorId=…&productId=…
const queryParam = (key: string) => (typeof route.query[key] === 'string' && (route.query[key] as string)) || null;
const selectedVendorFilter = ref<string | null>(queryParam('vendorId'));
const selectedProductFilter = ref<string | null>(queryParam('productId'));
const isDeleteDialogOpen = ref(false);
const deletingPrice = ref<VendorProductPriceDto | null>(null);

const canManage = computed(() => authStore.hasPermission('purchase.pricelists.manage') || authStore.hasPermission('purchase.manage'));

const columns: DataTableColumn[] = [
  { key: 'vendorName', label: 'Vendor', sortable: true },
  { key: 'productName', label: 'Product', sortable: true },
  { key: 'minQuantity', label: 'Min. quantity', sortable: true, width: '140px' },
  { key: 'unitPrice', label: 'Unit price', sortable: true, width: '150px' },
  { key: 'leadTimeDays', label: 'Lead time', width: '110px' },
  { key: 'validity', label: 'Validity', width: '220px' },
];

onMounted(async () => {
  await loadData();
  if (contactsStore.contacts.length === 0) await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
  if (productsStore.products.length === 0) await productsStore.fetchProducts({ canBePurchased: true, isActive: true, limit: 100 });
});

async function loadData() {
  await purchaseStore.fetchPricelists({
    vendorId: selectedVendorFilter.value || undefined,
    productId: selectedProductFilter.value || undefined,
  });
}

const vendorOptions = computed(() => contactsStore.contacts.filter((c) => c.isVendor).map((c) => ({ id: c.id, displayName: c.name })));
const productOptions = computed(() =>
  productsStore.products
    .filter((p) => p.canBePurchased)
    .map((p) => ({ id: p.id, displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name })),
);

const filteredPrices = computed(() => {
  const q = searchQuery.value.toLowerCase().trim();
  if (!q) return purchaseStore.pricelists;
  return purchaseStore.pricelists.filter(
    (p) => (p.vendorName || '').toLowerCase().includes(q) || (p.productName || '').toLowerCase().includes(q) || (p.productSku || '').toLowerCase().includes(q),
  );
});

function formatMoney(amount: number, currencyCode = 'IDR'): string {
  const curr = (currencyCode || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: curr, maximumFractionDigits: curr === 'IDR' ? 0 : 2 }).format(amount);
  } catch {
    return `${curr} ${amount.toLocaleString('id-ID')}`;
  }
}
const formatDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');

const openCreate = () => open('/purchase/pricelists/new', 'New vendor price', 'mdi-plus-box-outline', 'pricelist-new');
const openEdit = (item: VendorProductPriceDto) => open(`/purchase/pricelists/${item.id}/edit`, `Price ${item.productName}`, 'mdi-tag-text-outline', 'pricelist-edit', item.id);

function openDeleteDialog(item: VendorProductPriceDto) {
  deletingPrice.value = item;
  isDeleteDialogOpen.value = true;
}

async function handleConfirmDelete() {
  if (!deletingPrice.value) return;
  try {
    await purchaseStore.deletePricelist(deletingPrice.value.id);
    isDeleteDialogOpen.value = false;
    deletingPrice.value = null;
    await loadData();
  } catch {
    // Error state is shown by the store
  }
}
</script>

<template>
  <div class="wp-page vendor-pricelists">
    <PageHeader title="Vendor Pricelists" subtitle="Reference purchase prices per vendor, quantity breaks and lead times. Used to fill in prices on RFQs and purchase orders.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">New vendor price</v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-3">
      <v-select
        v-model="selectedVendorFilter"
        :items="vendorOptions"
        item-title="displayName"
        item-value="id"
        label="Vendor"
        density="compact"
        clearable
        hide-details
        @update:model-value="loadData"
      />
      <v-select
        v-model="selectedProductFilter"
        :items="productOptions"
        item-title="displayName"
        item-value="id"
        label="Product"
        density="compact"
        clearable
        hide-details
        @update:model-value="loadData"
      />
      <SearchField v-model="searchQuery" class="wp-grow" placeholder="Search vendor, product or SKU" />
    </div>

    <DataTable
      :rows="filteredPrices"
      :columns="columns"
      :loading="purchaseStore.isLoading"
      :total="filteredPrices.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-tag-text-outline"
      empty-title="No vendor prices yet"
      empty-description="Add reference purchase prices so RFQs and purchase orders are filled in automatically."
      @row-click="openEdit"
    >
      <template #cell:vendorName="{ item }"><span class="wp-strong">{{ item.vendorName }}</span></template>
      <template #cell:productName="{ item }">
        <span v-if="item.productSku" class="wp-muted mr-1">[{{ item.productSku }}]</span>{{ item.productName }}
      </template>
      <template #cell:minQuantity="{ item }"><span class="wp-num">{{ Number(item.minQuantity).toLocaleString('id-ID') }} {{ item.uomName }}</span></template>
      <template #cell:unitPrice="{ item }"><span class="wp-num wp-strong">{{ formatMoney(Number(item.unitPrice), item.currencyCode) }}</span></template>
      <template #cell:leadTimeDays="{ item }">{{ item.leadTimeDays }} days</template>
      <template #cell:validity="{ item }">
        <span class="wp-muted">{{ item.validFrom || item.validTo ? `${formatDate(item.validFrom)} to ${formatDate(item.validTo)}` : 'No end date' }}</span>
      </template>
      <template v-if="canManage" #actions="{ item }">
        <v-btn icon="mdi-pencil-outline" size="small" variant="text" :aria-label="`Edit price of ${item.productName}`" title="Edit" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" :aria-label="`Delete price of ${item.productName}`" title="Delete" @click="openDeleteDialog(item)" />
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isDeleteDialogOpen"
      title="Delete vendor price?"
      :message="`The price of ${deletingPrice?.productName ?? ''} from ${deletingPrice?.vendorName ?? ''} is deleted. Existing RFQs and orders do not change.`"
      confirm-text="Delete"
      color="error"
      icon="mdi-delete-outline"
      @confirm="handleConfirmDelete"
    />
  </div>
</template>

<style scoped>
.vendor-pricelists {
  padding: 20px var(--erp-page-pad);
}
</style>
