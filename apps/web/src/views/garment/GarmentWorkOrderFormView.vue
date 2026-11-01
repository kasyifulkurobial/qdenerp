<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CompanyUserDto, GarmentModelDetailDto, GarmentModelListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { garmentApi } from '@/features/garment/garment.service';

const route = useRoute();
const router = useRouter();
const open = useTabNavigation('garment');
const tabBack = useTabBack();
const models = ref<GarmentModelListItemDto[]>([]);
const users = ref<CompanyUserDto[]>([]);
const model = ref<GarmentModelDetailDto | null>(null);
const modelId = ref<string | null>((route.query.modelId as string) || null);
const responsibleId = ref<string | null>(null);
const salesOrderId = ref<string | null>((route.query.salesOrderId as string) || null);
const dueDate = ref('');
const notes = ref('');
const planned = ref<Record<string, number>>({});
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  [models.value, users.value] = await Promise.all([garmentApi.getModels().catch(() => []), garmentApi.getUsers().catch(() => [])]);
});
watch(modelId, async (id) => {
  planned.value = {};
  model.value = id ? await garmentApi.getModel(id).catch(() => null) : null;
  if (salesOrderId.value && !model.value?.salesOrders.some((o) => o.id === salesOrderId.value)) salesOrderId.value = null;
}, { immediate: true });

const variants = computed(() =>
  (model.value?.matrix.cells ?? [])
    .filter((c) => c.productId)
    .map((c) => ({
      productId: c.productId!,
      sku: c.sku,
      label: `${model.value!.matrix.colors.find((x) => x.valueId === c.colorValueId)?.name ?? ''} ${model.value!.matrix.sizes.find((x) => x.valueId === c.sizeValueId)?.name ?? ''}`.trim(),
    })),
);
const total = computed(() => Object.values(planned.value).reduce((s, n) => s + (n || 0), 0));

async function save() {
  error.value = null;
  const lines = Object.entries(planned.value).filter(([, n]) => n > 0).map(([productId, n]) => ({ productId, plannedQuantity: Math.floor(n) }));
  if (!modelId.value || lines.length === 0) {
    error.value = 'Select a model and enter a planned quantity for at least one variant';
    return;
  }
  saving.value = true;
  try {
    const w = await garmentApi.createWorkOrder({ modelId: modelId.value, salesOrderId: salesOrderId.value, responsibleId: responsibleId.value, dueDate: dueDate.value || null, notes: notes.value.trim() || null, lines });
    open(`/garment/work-orders/${w.id}`, w.number, 'mdi-factory', 'work-order', w.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The work order could not be created';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="New work order" subtitle="Planned quantity per variant, optionally linked to a sales order created from this model's matrix.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/garment/work-orders'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="save">Save ({{ total }} pcs)</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <section class="wp-card mb-4">
      <div class="wp-form-grid">
        <v-select v-model="modelId" :items="models.map((m) => ({ value: m.id, title: `${m.code}, ${m.name}` }))" label="Model *" density="comfortable" variant="outlined" />
        <v-select v-model="salesOrderId" :items="(model?.salesOrders ?? []).map((o) => ({ value: o.id, title: o.documentNumber ?? o.id }))" label="Sales order" clearable no-data-text="No orders from this model's matrix yet" :disabled="!model" density="comfortable" variant="outlined" />
        <v-select v-model="responsibleId" :items="users.map((u) => ({ value: u.id, title: u.fullName }))" label="Responsible" clearable density="comfortable" variant="outlined" />
        <AppDatePicker v-model="dueDate" label="Due date" />
      </div>
      <v-textarea v-model="notes" label="Notes" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="2000" />
    </section>
    <section v-if="model" class="wp-card" aria-label="Plan per variant">
      <h2 class="wp-section-title">Plan per variant</h2>
      <table class="wp-table">
        <thead><tr><th>Variant</th><th>SKU</th><th class="wp-num" style="width: 160px">Planned (pcs)</th></tr></thead>
        <tbody>
          <tr v-for="v in variants" :key="v.productId">
            <td class="wp-strong">{{ v.label }}</td>
            <td class="wp-muted">{{ v.sku }}</td>
            <td class="wp-num"><input v-model.number="planned[v.productId]" class="qty" type="number" min="0" step="1" :aria-label="`Planned ${v.label}`" /></td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<style scoped>
.qty {
  width: 96px;
  text-align: left;
  padding: 4px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
}

.qty:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
</style>
