<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductTemplateDetailDto, VariantDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { variantsApi } from '@/features/products/variants.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const MAX_PER_RUN = 100;
const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('products');

const t = ref<ProductTemplateDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const selected = ref<Record<string, string[]>>({});
const confirmOpen = ref(false);
const busy = ref(false);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    t.value = await variantsApi.getTemplate(route.params.id as string);
    workspace.updateTabTitle(`products:template:${t.value.id}`, t.value.name);
    for (const a of t.value.attributes) selected.value[a.id] ??= [];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat template';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'products-template-detail' && load(), { immediate: true });

/** Explicit selection only: the count is shown before anything is created. */
const combinations = computed(() => (t.value ? t.value.attributes.reduce((n, a) => n * (selected.value[a.id]?.length ?? 0), 1) : 0));
const existingKeys = computed(() => new Set((t.value?.variants ?? []).map((v) => v.values.map((x) => x.valueId).sort().join('.'))));
const newCount = computed(() => {
  if (!t.value || combinations.value === 0 || combinations.value > MAX_PER_RUN) return 0;
  let combos: string[][] = [[]];
  for (const a of t.value.attributes) combos = combos.flatMap((c) => (selected.value[a.id] ?? []).map((v) => [...c, v]));
  return combos.filter((c) => !existingKeys.value.has([...c].sort().join('.'))).length;
});

async function generate() {
  if (!t.value) return;
  busy.value = true;
  error.value = notice.value = null;
  try {
    const res = await variantsApi.generateVariants(t.value.id, { selections: t.value.attributes.map((a) => ({ attributeId: a.id, valueIds: selected.value[a.id] ?? [] })) });
    t.value = res.template;
    notice.value = `${res.created} varian dibuat${res.skipped ? `, ${res.skipped} kombinasi sudah ada dan dilewati` : ''}.`;
    for (const a of t.value.attributes) selected.value[a.id] = [];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membuat varian';
  } finally {
    busy.value = false;
    confirmOpen.value = false;
  }
}

const columns = computed<DataTableColumn[]>(() => [
  { key: 'sku', label: 'SKU', width: '200px' },
  ...(t.value?.attributes ?? []).map((a) => ({ key: `attr:${a.id}`, label: a.name, width: '140px' })),
  { key: 'barcode', label: 'Barcode', width: '160px' },
  { key: 'salePrice', label: 'Harga jual', width: '150px' },
]);
const rows = computed(() => (t.value?.variants ?? []).map((v) => ({ ...v, id: v.productId })));
const valueOf = (v: VariantDto, attributeId: string) => v.values.find((x) => x.attributeId === attributeId)?.valueName ?? '—';
const openVariant = (v: VariantDto) => open(`/products/${v.productId}`, v.name, 'mdi-package-variant-closed', 'rel-variant', v.productId);

const smartButtons = computed<SmartButtonItem[]>(() =>
  t.value
    ? [
        { id: `tpl-retail-${t.value.id}`, icon: 'mdi-view-grid-outline', label: 'Stok & harga (Retail)', count: t.value.variantCount, to: { path: '/retail/catalog', query: { templateId: t.value.id } }, module: 'retail', permission: 'retail.read' },
        { id: `tpl-garment-${t.value.id}`, icon: 'mdi-tshirt-crew-outline', label: 'Model garmen', count: null, to: '/garment/models', module: 'garment', permission: 'garment.read' },
      ]
    : [],
);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !t" :rows="4" :columns="4" />
    <EmptyState v-else-if="error && !t" icon="mdi-alert-circle-outline" title="Template tidak dapat dimuat" :description="error" />
    <template v-else-if="t">
      <PageHeader :title="t.name" :subtitle="`${t.skuPrefix}, ${t.attributeNames.join(' × ')}, harga dasar ${formatIdr(t.salePrice)}, ${t.baseUomName}`" />
      <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

      <section class="wp-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
      </section>

      <section v-if="auth.hasPermission('products.create') && t.isActive" class="wp-card mb-4" aria-label="Buat varian">
        <h2 class="wp-section-title">Buat varian</h2>
        <p class="wp-hint mb-3">Pilih nilai yang benar-benar dijual. Kombinasi yang sudah ada dilewati; maksimal {{ MAX_PER_RUN }} kombinasi per proses.</p>
        <div v-for="a in t.attributes" :key="a.id" class="axis">
          <span class="axis-name">{{ a.name }}</span>
          <div class="axis-values">
            <label v-for="v in a.values" :key="v.id" class="value">
              <input v-model="selected[a.id]" type="checkbox" :value="v.id" />
              {{ v.name }}
            </label>
            <button type="button" class="link-btn" @click="selected[a.id] = a.values.map((v) => v.id)">semua</button>
            <button type="button" class="link-btn" @click="selected[a.id] = []">kosongkan</button>
          </div>
        </div>
        <div class="wp-toolbar mt-3">
          <span :class="combinations > MAX_PER_RUN ? 'wp-negative' : 'wp-muted'">
            {{ combinations > MAX_PER_RUN ? `${combinations} kombinasi melebihi batas ${MAX_PER_RUN}` : `${combinations} kombinasi, ${newCount} varian baru` }}
          </span>
          <v-spacer />
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-shape-plus-outline" :disabled="newCount === 0 || combinations > MAX_PER_RUN" @click="confirmOpen = true">Buat {{ newCount }} varian</v-btn>
        </div>
      </section>

      <h2 class="wp-section-title">Varian ({{ t.variantCount }})</h2>
      <DataTable :columns="columns" :rows="rows" hide-pagination empty-icon="mdi-shape-outline" empty-title="Belum ada varian" empty-description="Pilih nilai atribut di atas lalu buat varian." @row-click="openVariant">
        <template #cell:sku="{ item }"><span class="wp-code">{{ item.sku ?? '—' }}</span><span v-if="!item.isActive" class="wp-muted">, nonaktif</span></template>
        <template v-for="a in t.attributes" :key="a.id" #[`cell:attr:${a.id}`]="{ item }">{{ valueOf(item, a.id) }}</template>
        <template #cell:barcode="{ item }"><span class="wp-muted">{{ item.barcode ?? 'Atur di produk' }}</span></template>
        <template #cell:salePrice="{ item }"><span class="wp-num">{{ formatIdr(item.salePrice) }}</span></template>
      </DataTable>
      <p class="wp-hint mt-2">Klik varian untuk mengubah barcode, harga, atau status di halaman produk.</p>

      <ConfirmDialog
        v-model="confirmOpen"
        :title="`Buat ${newCount} varian?`"
        message="Setiap varian menjadi produk tersendiri dengan SKU dari prefiks dan kode nilai. Varian tidak dihapus otomatis; arsipkan di halaman produk bila tidak dipakai."
        confirm-text="Buat varian"
        icon="mdi-shape-plus-outline"
        :loading="busy"
        @confirm="generate"
      />
    </template>
  </div>
</template>

<style scoped>
.axis {
  display: flex;
  gap: 12px;
  padding: 8px 0;
  border-top: 1px solid var(--erp-divider);
}

.axis-name {
  width: 120px;
  flex-shrink: 0;
  font-weight: 600;
  font-size: 13px;
}

.axis-values {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: center;
}

.value {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  cursor: pointer;
}

.value input {
  accent-color: var(--erp-primary);
}

.link-btn {
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  color: var(--erp-primary-hover);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.link-btn:focus-visible,
.value input:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
