<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PosRegisterDto, PriceListDto, ProductListItemDto, ProductTemplateListItemDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useAuthStore } from '@/stores/auth';
import { productsApiService } from '@/features/products/products.service';
import { variantsApi } from '@/features/products/variants.service';
import { retailApi } from '@/features/retail/retail.service';
import { posApi } from '@/features/pos/api/pos.service';
import { useTabBack } from '@/composables/useTabNavigation';

interface ItemRow {
  key: number;
  target: 'product' | 'template';
  targetId: string | null;
  minQuantity: number;
  rule: 'fixed' | 'discount';
  value: number | null;
}

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const auth = useAuthStore();
const id = computed(() => route.params.id as string | undefined);
const canManage = computed(() => auth.hasPermission('retail.pricelists.manage'));

const existing = ref<PriceListDto | null>(null);
const registers = ref<PosRegisterDto[]>([]);
const templates = ref<ProductTemplateListItemDto[]>([]);
const products = ref<ProductListItemDto[]>([]);
const name = ref('');
const registerId = ref<string | null>(null);
const priority = ref(10);
const startDate = ref('');
const endDate = ref('');
const isActive = ref(true);
let nextKey = 1;
const items = ref<ItemRow[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const [r, t, p] = await Promise.all([posApi.getRegisters().catch(() => []), variantsApi.getTemplates().catch(() => []), productsApiService.getProducts({ isActive: true, limit: 100 })]);
    registers.value = r;
    templates.value = t;
    products.value = p.data;
    if (id.value) {
      const l = await retailApi.getPriceList(id.value);
      existing.value = l;
      name.value = l.name;
      registerId.value = l.registerId;
      priority.value = l.priority;
      startDate.value = l.startDate ?? '';
      endDate.value = l.endDate ?? '';
      isActive.value = l.isActive;
      items.value = (l.items ?? []).map((i) => ({
        key: nextKey++,
        target: i.templateId ? 'template' : 'product',
        targetId: i.templateId ?? i.productId,
        minQuantity: Number(i.minQuantity ?? 1),
        rule: i.fixedPrice !== null ? 'fixed' : 'discount',
        value: Number(i.fixedPrice ?? i.discountPercent),
      }));
      // Keep items pointing at products beyond the first page selectable
      for (const i of l.items ?? []) {
        if (i.productId && !products.value.some((x) => x.id === i.productId)) products.value.push({ id: i.productId, name: i.productName ?? 'Product' } as ProductListItemDto);
      }
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The form data could not be loaded';
  } finally {
    loading.value = false;
  }
});

const productOptions = computed(() => products.value.map((p) => ({ value: p.id, title: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name })));
const templateOptions = computed(() => templates.value.map((t) => ({ value: t.id, title: `${t.name} (all variants)` })));

function addRow() {
  items.value.push({ key: nextKey++, target: 'product', targetId: null, minQuantity: 1, rule: 'fixed', value: null });
}

const problem = computed(() => {
  if (name.value.trim().length < 2) return 'Enter the price list name';
  if (startDate.value && endDate.value && endDate.value < startDate.value) return 'The end date is before the start date';
  for (const i of items.value) {
    if (!i.targetId) return 'Choose a product or template on every line';
    if (i.minQuantity === null || Number.isNaN(i.minQuantity) || i.minQuantity < 0.0001) return 'Enter a valid minimum quantity on every line';
    if (i.value === null || Number.isNaN(i.value)) return 'Enter a fixed price or discount on every line';
    if (i.rule === 'fixed' && i.value < 0) return 'A fixed price cannot be negative';
    if (i.rule === 'discount' && (i.value <= 0 || i.value > 100)) return 'The discount must be between 0 and 100%';
  }
  const keys = items.value.map((i) => `${i.target}:${i.targetId}`);
  if (new Set(keys).size !== keys.length) return 'The same product/template is listed more than once';
  return null;
});

async function save() {
  error.value = problem.value;
  if (problem.value) return;
  saving.value = true;
  const payload = {
    name: name.value.trim(),
    registerId: registerId.value,
    priority: priority.value,
    startDate: startDate.value || null,
    endDate: endDate.value || null,
    isActive: isActive.value,
    version: existing.value?.version,
    items: items.value.map((i) => ({
      productId: i.target === 'product' ? i.targetId : null,
      templateId: i.target === 'template' ? i.targetId : null,
      minQuantity: Math.max(0.0001, Number(i.minQuantity) || 1),
      fixedPrice: i.rule === 'fixed' ? i.value : null,
      discountPercent: i.rule === 'discount' ? i.value : null,
    })),
  };
  try {
    if (existing.value) await retailApi.updatePriceList(existing.value.id, payload);
    else await retailApi.createPriceList(payload);
    router.push('/retail/price-lists');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The price list could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? existing.name : 'New price list'" subtitle="Active lists with the same scope and priority cannot have overlapping periods, so the applicable price is always unambiguous.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/retail/price-lists'))">Discard</v-btn>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card mb-4" aria-label="Price list settings">
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Name *" density="comfortable" variant="outlined" maxlength="120" :disabled="!canManage" />
          <v-select v-model="registerId" :items="registers.map((r) => ({ value: r.id, title: r.name }))" label="Applies to register" clearable hint="Empty = all registers" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
          <v-text-field v-model.number="priority" type="number" min="0" max="999" label="Priority *" hint="Higher wins within the same scope" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
          <AppDatePicker v-model="startDate" label="Start" :disabled="!canManage" />
          <AppDatePicker v-model="endDate" label="End" :disabled="!canManage" />
          <v-switch v-model="isActive" label="Active" color="primary" inset hide-details :disabled="!canManage" />
        </div>
      </section>
      <section class="wp-card" aria-label="Price lines">
        <h2 class="wp-section-title">Price lines</h2>
        <div class="wp-table-scroll">
          <table class="wp-table editor">
            <thead>
              <tr>
                <th style="width: 130px">Applies to</th>
                <th>Product / template</th>
                <th style="width: 110px">Min. Qty</th>
                <th style="width: 140px">Rule</th>
                <th class="wp-num" style="width: 160px">Value</th>
                <th style="width: 48px" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="i in items" :key="i.key">
                <td><v-select v-model="i.target" :items="[{ value: 'product', title: 'Product' }, { value: 'template', title: 'Template' }]" density="compact" variant="outlined" hide-details aria-label="Target type" :disabled="!canManage" @update:model-value="i.targetId = null" /></td>
                <td><v-autocomplete v-model="i.targetId" :items="i.target === 'product' ? productOptions : templateOptions" density="compact" variant="outlined" hide-details aria-label="Product or template" :disabled="!canManage" /></td>
                <td><v-text-field v-model.number="i.minQuantity" type="number" min="1" step="1" density="compact" variant="outlined" hide-details aria-label="Min. Quantity" class="num-input" :disabled="!canManage" /></td>
                <td><v-select v-model="i.rule" :items="[{ value: 'fixed', title: 'Fixed price' }, { value: 'discount', title: 'Discount %' }]" density="compact" variant="outlined" hide-details aria-label="Rule" :disabled="!canManage" /></td>
                <td><v-text-field v-model.number="i.value" type="number" min="0" step="0.01" :suffix="i.rule === 'discount' ? '%' : ''" density="compact" variant="outlined" hide-details aria-label="Value" class="num-input" :disabled="!canManage" /></td>
                <td><v-btn v-if="canManage" icon="mdi-close" size="small" variant="text" aria-label="Remove line" @click="items = items.filter((x) => x.key !== i.key)" /></td>
              </tr>
              <tr v-if="items.length === 0"><td colspan="6" class="wp-muted">No lines yet. A list without lines does not change any price.</td></tr>
            </tbody>
          </table>
        </div>
        <v-btn v-if="canManage" variant="text" color="primary" size="small" class="text-none mt-2" prepend-icon="mdi-plus" @click="addRow">Add line</v-btn>
        <p class="wp-hint mt-2">Discounts are calculated from the product's master sales price per base unit (2 decimals). The product list shows the first 100 active products.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.editor {
  min-width: 760px;
}

.editor th,
.editor td {
  padding: 6px 8px;
}

.num-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}
</style>
