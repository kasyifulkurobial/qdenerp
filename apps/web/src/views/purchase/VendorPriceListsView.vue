<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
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

const searchQuery = ref('');
const selectedVendorFilter = ref<string | null>(null);
const selectedProductFilter = ref<string | null>(null);
const isDeleteDialogOpen = ref(false);
const deletingPrice = ref<VendorProductPriceDto | null>(null);

const canManage = computed(() => authStore.hasPermission('purchase.pricelists.manage') || authStore.hasPermission('purchase.manage'));

const columns: DataTableColumn[] = [
  { key: 'vendorName', label: 'Vendor', sortable: true },
  { key: 'productName', label: 'Produk', sortable: true },
  { key: 'minQuantity', label: 'Kuantitas min.', sortable: true, width: '140px' },
  { key: 'unitPrice', label: 'Harga satuan', sortable: true, width: '150px' },
  { key: 'leadTimeDays', label: 'Waktu kirim', width: '110px' },
  { key: 'validity', label: 'Masa berlaku', width: '220px' },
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

const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const formatDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');

const openCreate = () => open('/purchase/pricelists/new', 'Harga vendor baru', 'mdi-plus-box-outline', 'pricelist-new');
const openEdit = (item: VendorProductPriceDto) => open(`/purchase/pricelists/${item.id}/edit`, `Harga ${item.productName}`, 'mdi-tag-text-outline', 'pricelist-edit', item.id);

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
    <PageHeader title="Daftar Harga Vendor" subtitle="Harga beli acuan per vendor, batas kuantitas, dan waktu kirim. Dipakai untuk mengisi harga RFQ dan pesanan pembelian.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">Harga vendor baru</v-btn>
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
        label="Produk"
        density="compact"
        clearable
        hide-details
        @update:model-value="loadData"
      />
      <SearchField v-model="searchQuery" class="wp-grow" placeholder="Cari vendor, produk, atau SKU" />
    </div>

    <DataTable
      :rows="filteredPrices"
      :columns="columns"
      :loading="purchaseStore.isLoading"
      :total="filteredPrices.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-tag-text-outline"
      empty-title="Belum ada harga vendor"
      empty-description="Tambahkan harga beli acuan agar RFQ dan pesanan pembelian terisi otomatis."
      @row-click="openEdit"
    >
      <template #cell:vendorName="{ item }"><span class="wp-strong">{{ item.vendorName }}</span></template>
      <template #cell:productName="{ item }">
        <span v-if="item.productSku" class="wp-muted mr-1">[{{ item.productSku }}]</span>{{ item.productName }}
      </template>
      <template #cell:minQuantity="{ item }"><span class="wp-num">{{ Number(item.minQuantity).toLocaleString('id-ID') }} {{ item.uomName }}</span></template>
      <template #cell:unitPrice="{ item }"><span class="wp-num wp-strong">{{ idr.format(Number(item.unitPrice)) }}</span></template>
      <template #cell:leadTimeDays="{ item }">{{ item.leadTimeDays }} hari</template>
      <template #cell:validity="{ item }">
        <span class="wp-muted">{{ item.validFrom || item.validTo ? `${formatDate(item.validFrom)} s/d ${formatDate(item.validTo)}` : 'Tanpa batas waktu' }}</span>
      </template>
      <template v-if="canManage" #actions="{ item }">
        <v-btn icon="mdi-pencil-outline" size="small" variant="text" :aria-label="`Ubah harga ${item.productName}`" title="Ubah" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" :aria-label="`Hapus harga ${item.productName}`" title="Hapus" @click="openDeleteDialog(item)" />
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isDeleteDialogOpen"
      title="Hapus harga vendor?"
      :message="`Harga ${deletingPrice?.productName ?? ''} dari ${deletingPrice?.vendorName ?? ''} dihapus. RFQ dan pesanan yang sudah ada tidak berubah.`"
      confirm-text="Hapus"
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
