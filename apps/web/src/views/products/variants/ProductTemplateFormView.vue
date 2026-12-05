<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { ProductAttributeDto, UomDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { productsApiService } from '@/features/products/products.service';
import { variantsApi } from '@/features/products/variants.service';

const router = useRouter();
const open = useTabNavigation('products');
const tabBack = useTabBack();
const attributes = ref<ProductAttributeDto[]>([]);
const uoms = ref<UomDto[]>([]);
const categories = ref<Array<{ id: string; name: string; completeName?: string }>>([]);

const name = ref('');
const skuPrefix = ref('');
const productType = ref<'GOODS' | 'SERVICE'>('GOODS');
const baseUomId = ref<string | null>(null);
const categoryId = ref<string | null>(null);
const salePrice = ref<number>(0);
const purchasePrice = ref<number>(0);
const salesInvoicePolicy = ref<'ORDERED' | 'DELIVERED'>('ORDERED');
const purchasePolicy = ref<'ORDERED' | 'RECEIVED'>('ORDERED');
const trackingMethod = ref<'NONE' | 'LOT' | 'SERIAL'>('NONE');
const attributeIds = ref<string[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const [a, u, c] = await Promise.all([variantsApi.getAttributes(), productsApiService.getUoms(), productsApiService.getCategories().catch(() => [])]);
    attributes.value = a;
    uoms.value = u;
    categories.value = (c as Array<{ id: string; name: string }>) ?? [];
    baseUomId.value = u.find((x) => x.symbol === 'pcs')?.id ?? u[0]?.id ?? null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load the form data';
  } finally {
    loading.value = false;
  }
});

const problem = computed(() => {
  if (name.value.trim().length < 2) return 'Enter the template name';
  if (!/^[A-Za-z0-9]{2,20}$/.test(skuPrefix.value)) return 'SKU prefix: 2–20 letters or digits';
  if (!baseUomId.value) return 'Select the base unit';
  if (attributeIds.value.length < 1 || attributeIds.value.length > 3) return 'Select 1–3 variant attributes';
  return null;
});

async function save() {
  error.value = problem.value;
  if (problem.value) return;
  saving.value = true;
  try {
    const t = await variantsApi.createTemplate({
      name: name.value.trim(),
      skuPrefix: skuPrefix.value.toUpperCase(),
      productType: productType.value,
      baseUomId: baseUomId.value!,
      categoryId: categoryId.value,
      salePrice: salePrice.value || 0,
      purchasePrice: purchasePrice.value || 0,
      salesInvoicePolicy: salesInvoicePolicy.value,
      purchasePolicy: purchasePolicy.value,
      trackingMethod: productType.value === 'GOODS' ? trackingMethod.value : 'NONE',
      attributeIds: attributeIds.value,
    });
    open(`/products/templates/${t.id}`, t.name, 'mdi-shape-plus-outline', 'template', t.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not create the template';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="New variant template" subtitle="A template holds the name, unit, category and base prices. Variants are created afterwards by selecting attribute values explicitly.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/products/templates'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card mb-4" aria-label="Template">
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Name *" placeholder="Polo shirt" density="comfortable" variant="outlined" maxlength="200" />
          <v-text-field v-model="skuPrefix" label="SKU prefix *" placeholder="POLO" hint="Variant SKU: PREFIX-CODE-CODE" persistent-hint density="comfortable" variant="outlined" maxlength="20" />
          <v-select v-model="productType" :items="[{ value: 'GOODS', title: 'Goods (stocked)' }, { value: 'SERVICE', title: 'Service' }]" label="Type *" density="comfortable" variant="outlined" />
          <v-select v-model="baseUomId" :items="uoms.filter((u) => u.isActive).map((u) => ({ value: u.id, title: `${u.name} (${u.symbol})` }))" label="Base unit *" density="comfortable" variant="outlined" />
          <v-select v-model="categoryId" :items="categories.map((c) => ({ value: c.id, title: c.completeName || c.name }))" label="Category" clearable density="comfortable" variant="outlined" />
          <v-text-field v-model.number="salePrice" type="number" min="0" step="0.01" label="Base sales price" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="purchasePrice" type="number" min="0" step="0.01" label="Base purchase price" density="comfortable" variant="outlined" />
          <v-select
            v-if="productType === 'GOODS'"
            v-model="salesInvoicePolicy"
            :items="[{ value: 'ORDERED', title: 'Ordered quantities' }, { value: 'DELIVERED', title: 'Delivered quantities' }]"
            label="Sales invoicing policy"
            density="comfortable"
            variant="outlined"
          />
          <v-select
            v-if="productType === 'GOODS'"
            v-model="purchasePolicy"
            :items="[{ value: 'ORDERED', title: 'Ordered quantities' }, { value: 'RECEIVED', title: 'Received quantities' }]"
            label="Purchase billing policy"
            density="comfortable"
            variant="outlined"
          />
          <v-select
            v-if="productType === 'GOODS'"
            v-model="trackingMethod"
            :items="[{ value: 'NONE', title: 'No tracking' }, { value: 'LOT', title: 'By unique lots' }, { value: 'SERIAL', title: 'By unique serial number' }]"
            label="Inventory tracking"
            density="comfortable"
            variant="outlined"
          />
        </div>
      </section>
      <section class="wp-card" aria-label="Variant attributes">
        <h2 class="wp-section-title">Variant attributes (1–3)</h2>
        <p v-if="attributes.length === 0" class="wp-hint">No attributes yet. Create them first on the Variant Attributes page.</p>
        <v-checkbox
          v-for="a in attributes"
          :key="a.id"
          v-model="attributeIds"
          :value="a.id"
          :label="`${a.name} — ${a.values.map((v) => v.name).join(', ')}`"
          density="compact"
          hide-details
          color="primary"
          :disabled="!attributeIds.includes(a.id) && attributeIds.length >= 3"
        />
      </section>
    </template>
  </div>
</template>
