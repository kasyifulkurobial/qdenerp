<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useTabBack } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';

const router = useRouter();
const nav = useInventoryNavigation();
const tabBack = useTabBack();
const lookups = useInventoryLookups();

const productId = ref<string | null>(null);
const newValue = ref<number | null>(null);
const reason = ref('');
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(() => lookups.load());

async function save() {
  error.value = null;
  if (!productId.value) return void (error.value = 'Choose the product');
  if (newValue.value === null || !(Number(newValue.value) >= 0)) return void (error.value = 'Enter what the stock on hand is worth');
  if (reason.value.trim().length < 5) return void (error.value = 'The reason needs at least 5 characters');
  saving.value = true;
  try {
    await inventoryApi.createRevaluation({ productId: productId.value, newValue: Number(newValue.value), reason: reason.value.trim() });
    nav.open('/inventory/valuation?tab=revaluations', 'Valuation', 'mdi-calculator-variant-outline', 'valuation');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not revalue the stock';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <PageHeader title="Revalue Stock" subtitle="Set what the whole stock on hand of a product is worth. The difference is posted to the inventory revaluation account and the average cost follows. Only for products at average cost.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.back())">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-check" :loading="saving" @click="save">Revalue</v-btn>
      </template>
    </PageHeader>
    <section class="form-container">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-card variant="flat" border class="pa-6">
        <v-row dense>
          <v-col cols="12" md="6"><v-autocomplete v-model="productId" :items="lookups.productOptions.value" label="Product *" density="comfortable" variant="outlined" @update:search="lookups.searchProducts" /></v-col>
          <v-col cols="12" md="6"><v-text-field v-model.number="newValue" type="number" min="0" step="0.01" label="Value of the stock on hand *" density="comfortable" variant="outlined" prefix="Rp" /></v-col>
          <v-col cols="12"><v-text-field v-model="reason" label="Reason *" density="comfortable" variant="outlined" maxlength="255" /></v-col>
        </v-row>
      </v-card>
    </section>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}
.form-container {
  max-width: 960px;
}
</style>
