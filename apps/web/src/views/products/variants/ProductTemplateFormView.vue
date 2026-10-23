<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { ProductAttributeDto, UomDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { productsApiService } from '@/features/products/products.service';
import { variantsApi } from '@/features/products/variants.service';

const router = useRouter();
const open = useTabNavigation('products');
const attributes = ref<ProductAttributeDto[]>([]);
const uoms = ref<UomDto[]>([]);
const categories = ref<Array<{ id: string; name: string }>>([]);

const name = ref('');
const skuPrefix = ref('');
const productType = ref<'GOODS' | 'SERVICE'>('GOODS');
const baseUomId = ref<string | null>(null);
const categoryId = ref<string | null>(null);
const salePrice = ref<number>(0);
const purchasePrice = ref<number>(0);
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
    error.value = err instanceof Error ? err.message : 'Gagal memuat data formulir';
  } finally {
    loading.value = false;
  }
});

const problem = computed(() => {
  if (name.value.trim().length < 2) return 'Isi nama template';
  if (!/^[A-Za-z0-9]{2,20}$/.test(skuPrefix.value)) return 'Prefiks SKU 2–20 huruf/angka';
  if (!baseUomId.value) return 'Pilih satuan dasar';
  if (attributeIds.value.length < 1 || attributeIds.value.length > 3) return 'Pilih 1–3 atribut varian';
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
      attributeIds: attributeIds.value,
    });
    open(`/products/templates/${t.id}`, t.name, 'mdi-shape-plus-outline', 'template', t.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membuat template';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Template Varian Baru" subtitle="Template menyimpan nama, satuan, kategori, dan harga dasar. Varian dibuat setelahnya dengan memilih nilai atribut secara eksplisit.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.push('/products/templates')">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card mb-4" aria-label="Template">
        <div class="wp-form-grid">
          <v-text-field v-model="name" label="Nama *" placeholder="Kaos Polo" density="comfortable" variant="outlined" maxlength="200" />
          <v-text-field v-model="skuPrefix" label="Prefiks SKU *" placeholder="KPOLO" hint="SKU varian: PREFIKS-KODE-KODE" persistent-hint density="comfortable" variant="outlined" maxlength="20" />
          <v-select v-model="productType" :items="[{ value: 'GOODS', title: 'Barang (berstok)' }, { value: 'SERVICE', title: 'Jasa' }]" label="Tipe *" density="comfortable" variant="outlined" />
          <v-select v-model="baseUomId" :items="uoms.filter((u) => u.isActive).map((u) => ({ value: u.id, title: `${u.name} (${u.symbol})` }))" label="Satuan dasar *" density="comfortable" variant="outlined" />
          <v-select v-model="categoryId" :items="categories.map((c) => ({ value: c.id, title: c.name }))" label="Kategori" clearable density="comfortable" variant="outlined" />
          <v-text-field v-model.number="salePrice" type="number" min="0" step="0.01" label="Harga jual dasar" density="comfortable" variant="outlined" />
          <v-text-field v-model.number="purchasePrice" type="number" min="0" step="0.01" label="Harga beli dasar" density="comfortable" variant="outlined" />
        </div>
      </section>
      <section class="wp-card" aria-label="Atribut varian">
        <h2 class="wp-section-title">Atribut varian (1–3)</h2>
        <p v-if="attributes.length === 0" class="wp-hint">Belum ada atribut. Buat dulu di halaman Atribut Varian.</p>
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
