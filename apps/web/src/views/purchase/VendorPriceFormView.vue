<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CreateVendorProductPricePayload } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useProductsStore } from '@/stores/products';

/** Full-page create/edit of one vendor price rule (vendor × product × minimum quantity). */
const route = useRoute();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const productsStore = useProductsStore();
const open = useTabNavigation('purchase');
const tabBack = useTabBack();

const priceId = computed(() => (typeof route.params.id === 'string' ? route.params.id : null));
const isEditing = computed(() => Boolean(priceId.value));

const CURRENCY_OPTIONS = ['IDR', 'USD', 'SGD', 'EUR', 'JPY', 'CNY', 'MYR'];
const vendorId = ref('');
const vendorName = ref('');
const productName = ref('');
const productId = ref('');
const minQuantity = ref<number>(1);
const uomId = ref('');
const currencyCode = ref<string>('IDR');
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
      currencyCode.value = item.currencyCode || 'IDR';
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

watch([vendorId, productId, minQuantity, uomId, currencyCode, unitPrice, leadTimeDays, validFrom, validTo], () => (isDirty.value = true));

function onProduct(id: string) {
  const p = productOptions.value.find((o) => o.id === id);
  if (p?.baseUomId) uomId.value = p.baseUomId;
}

const backToList = () => open('/purchase/pricelists', 'Vendor Pricelists', 'mdi-tag-text-outline', 'pricelists');

async function save() {
  error.value = null;
  if (!vendorId.value) return void (error.value = 'Select a vendor.');
  if (!productId.value) return void (error.value = 'Select a product.');
  if (!uomId.value) return void (error.value = 'Select a unit.');
  if (Number(minQuantity.value) <= 0) return void (error.value = 'The minimum quantity must be greater than 0.');
  if (Number(unitPrice.value) < 0) return void (error.value = 'The unit price cannot be negative.');
  if (validFrom.value && validTo.value && validTo.value < validFrom.value) return void (error.value = 'The end date cannot be before the start date.');

  saving.value = true;
  try {
    const parsedLeadTime = Number(leadTimeDays.value);
    const payload: CreateVendorProductPricePayload = {
      vendorId: vendorId.value,
      productId: productId.value,
      minQuantity: Number(minQuantity.value),
      uomId: uomId.value,
      currencyCode: currencyCode.value || 'IDR',
      unitPrice: Number(unitPrice.value),
      leadTimeDays: Number.isFinite(parsedLeadTime) && parsedLeadTime >= 0 ? parsedLeadTime : 0,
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
    error.value = e instanceof Error ? e.message : 'The vendor price could not be saved.';
  } finally {
    saving.value = false;
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  tabBack(backToList);
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else tabBack(backToList);
}
</script>

<template>
  <div class="wp-page price-form">
    <PageHeader
      :title="isEditing ? 'Edit vendor price' : 'New vendor price'"
      subtitle="Reference purchase price per vendor and product. Used to fill in prices on RFQs and purchase orders automatically."
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This vendor price was not found or has been deleted.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-skeleton-loader v-if="loading" type="article" />

    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Vendor and product</h2>
        <div class="wp-form-grid">
          <template v-if="isEditing">
            <v-text-field :model-value="vendorName" label="Vendor" readonly />
            <v-text-field :model-value="productName" label="Product" readonly />
          </template>
          <template v-else>
            <v-autocomplete v-model="vendorId" :items="vendorOptions" item-value="id" label="Vendor *" />
            <v-autocomplete v-model="productId" :items="productOptions" item-value="id" label="Product *" @update:model-value="onProduct" />
          </template>
        </div>
        <p v-if="isEditing" class="wp-hint mt-n2">Vendor and product cannot be changed; create a new price for another combination.</p>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Price</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="minQuantity" type="number" min="0.0001" label="Minimum quantity *" />
          <v-select v-model="uomId" :items="uomOptions" item-value="id" label="Unit *" />
          <v-select v-model="currencyCode" :items="CURRENCY_OPTIONS" label="Currency *" />
          <v-text-field v-model.number="unitPrice" type="number" min="0" :label="`Unit price (${currencyCode}) *`" />
          <v-text-field v-model.number="leadTimeDays" type="number" min="0" label="Lead time" suffix="days" />
        </div>
      </section>

      <section class="wp-doc-section">
        <h2 class="wp-doc-section-title">Validity</h2>
        <div class="wp-form-grid">
          <AppDatePicker v-model="validFrom" label="Valid from" />
          <AppDatePicker v-model="validTo" label="Valid to" />
        </div>
        <p class="wp-hint mt-n2">Leave both empty when the price has no end date.</p>
      </section>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes to this vendor price are not saved."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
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
