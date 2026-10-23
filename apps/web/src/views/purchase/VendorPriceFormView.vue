<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CreateVendorProductPricePayload } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useProductsStore } from '@/stores/products';

/** Full-page create/edit of one vendor price rule (vendor × product × minimum quantity). */
const route = useRoute();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const productsStore = useProductsStore();
const open = useTabNavigation('purchase');

const priceId = computed(() => (typeof route.params.id === 'string' ? route.params.id : null));
const isEditing = computed(() => Boolean(priceId.value));

const vendorId = ref('');
const vendorName = ref('');
const productName = ref('');
const productId = ref('');
const minQuantity = ref<number>(1);
const uomId = ref('');
const unitPrice = ref<number>(0);
const leadTimeDays = ref<number>(1);
const validFrom = ref('');
const validTo = ref('');
const error = ref<string | null>(null);
const saving = ref(false);
const loading = ref(true);
const notFound = ref(false);

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

const vendorOptions = computed(() => contactsStore.contacts.filter((c) => c.isVendor).map((c) => ({ id: c.id, title: c.name })));
const productOptions = computed(() =>
  productsStore.products
    .filter((p) => p.canBePurchased)
    .map((p) => ({ id: p.id, title: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name, baseUomId: p.baseUomId })),
);
const uomOptions = computed(() => productsStore.uoms.map((u) => ({ id: u.id, title: `${u.name} (${u.symbol})` })));

onMounted(async () => {
  await Promise.all([
    contactsStore.contacts.length ? null : contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 }),
    productsStore.products.length ? null : productsStore.fetchProducts({ canBePurchased: true, isActive: true, limit: 100 }),
    productsStore.uoms.length ? null : productsStore.fetchUoms(),
  ]);
  if (priceId.value) {
    // No single-item endpoint: the rule is read from the vendor's price list
    if (!purchaseStore.pricelists.some((p) => p.id === priceId.value)) await purchaseStore.fetchPricelists();
    const item = purchaseStore.pricelists.find((p) => p.id === priceId.value);
    if (!item) notFound.value = true;
    else {
      vendorId.value = item.vendorId;
      vendorName.value = item.vendorName ?? '';
      productName.value = item.productSku ? `[${item.productSku}] ${item.productName}` : item.productName ?? '';
      productId.value = item.productId;
      minQuantity.value = Number(item.minQuantity);
      uomId.value = item.uomId;
      unitPrice.value = Number(item.unitPrice);
      leadTimeDays.value = item.leadTimeDays;
      validFrom.value = item.validFrom ? item.validFrom.substring(0, 10) : '';
      validTo.value = item.validTo ? item.validTo.substring(0, 10) : '';
    }
  } else {
    const base = productsStore.uoms.find((u) => u.isBaseUnit) ?? productsStore.uoms[0];
    uomId.value = base?.id ?? '';
  }
  loading.value = false;
  // Changes count only after the form has its initial values
  setTimeout(() => (isDirty.value = false));
});

watch([vendorId, productId, minQuantity, uomId, unitPrice, leadTimeDays, validFrom, validTo], () => (isDirty.value = true));

function onProduct(id: string) {
  const p = productOptions.value.find((o) => o.id === id);
  if (p?.baseUomId) uomId.value = p.baseUomId;
}

const backToList = () => open('/purchase/pricelists', 'Daftar Harga Vendor', 'mdi-tag-text-outline', 'pricelists');

async function save() {
  error.value = null;
  if (!vendorId.value) return void (error.value = 'Pilih vendor.');
  if (!productId.value) return void (error.value = 'Pilih produk.');
  if (!uomId.value) return void (error.value = 'Pilih satuan.');
  if (Number(minQuantity.value) <= 0) return void (error.value = 'Kuantitas minimal harus lebih dari 0.');
  if (Number(unitPrice.value) < 0) return void (error.value = 'Harga satuan tidak boleh negatif.');
  if (validFrom.value && validTo.value && validTo.value < validFrom.value) return void (error.value = 'Tanggal akhir tidak boleh sebelum tanggal mulai.');

  saving.value = true;
  try {
    const payload: CreateVendorProductPricePayload = {
      vendorId: vendorId.value,
      productId: productId.value,
      minQuantity: Number(minQuantity.value),
      uomId: uomId.value,
      currencyCode: 'IDR',
      unitPrice: Number(unitPrice.value),
      leadTimeDays: Number(leadTimeDays.value) || 1,
      validFrom: validFrom.value || null,
      validTo: validTo.value || null,
      isActive: true,
    };
    if (priceId.value) {
      // The rule's vendor and product are fixed; the update accepts only the price terms
      const { vendorId: _v, productId: _p, ...terms } = payload;
      await purchaseStore.updatePricelist(priceId.value, terms);
    } else {
      await purchaseStore.createPricelist(payload);
    }
    isDirty.value = false;
    backToList();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Harga vendor gagal disimpan.';
  } finally {
    saving.value = false;
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  backToList();
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else backToList();
}
</script>

<template>
  <div class="wp-page price-form">
    <PageHeader
      :title="isEditing ? 'Ubah harga vendor' : 'Harga vendor baru'"
      subtitle="Harga beli acuan per vendor dan produk. Dipakai untuk mengisi harga otomatis pada RFQ dan pesanan pembelian."
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Batal</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">Harga vendor ini tidak ditemukan atau sudah dihapus.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-skeleton-loader v-if="loading" type="article" />

    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Vendor dan produk</h2>
        <div class="wp-form-grid">
          <template v-if="isEditing">
            <v-text-field :model-value="vendorName" label="Vendor" readonly />
            <v-text-field :model-value="productName" label="Produk" readonly />
          </template>
          <template v-else>
            <v-autocomplete v-model="vendorId" :items="vendorOptions" item-value="id" label="Vendor *" />
            <v-autocomplete v-model="productId" :items="productOptions" item-value="id" label="Produk *" @update:model-value="onProduct" />
          </template>
        </div>
        <p v-if="isEditing" class="wp-hint mt-n2">Vendor dan produk tidak dapat diubah; buat harga baru untuk kombinasi lain.</p>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Harga</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="minQuantity" type="number" min="1" label="Kuantitas minimal *" />
          <v-select v-model="uomId" :items="uomOptions" item-value="id" label="Satuan *" />
          <v-text-field v-model.number="unitPrice" type="number" min="0" label="Harga satuan (IDR) *" prefix="Rp" />
          <v-text-field v-model.number="leadTimeDays" type="number" min="1" label="Waktu kirim" suffix="hari" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Masa berlaku</h2>
        <div class="wp-form-grid">
          <v-text-field v-model="validFrom" type="date" label="Berlaku mulai" />
          <v-text-field v-model="validTo" type="date" label="Berlaku sampai" />
        </div>
        <p class="wp-hint mt-n2">Kosongkan keduanya bila harga berlaku tanpa batas waktu.</p>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada harga vendor ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.price-form {
  padding: 20px var(--erp-page-pad);
}

.price-form > * {
  max-width: 960px;
}
</style>
