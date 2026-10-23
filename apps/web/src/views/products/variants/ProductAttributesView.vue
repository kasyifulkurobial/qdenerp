<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ProductAttributeDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { variantsApi } from '@/features/products/variants.service';

const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('products.create'));
const list = useRequest(() => variantsApi.getAttributes());
onMounted(() => list.run());

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Atribut', width: '220px' },
  { key: 'values', label: 'Nilai (kode SKU)' },
  { key: 'add', label: 'Tambah nilai', width: '330px' },
];

// New attribute: name + values typed as "Nama:KODE, Nama:KODE"
const name = ref('');
const valuesText = ref('');
const error = ref<string | null>(null);
const saving = ref(false);
const parsed = computed(() =>
  valuesText.value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => {
      const [n, c] = v.split(':').map((x) => x.trim());
      return { name: n!, code: (c || n!).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase() };
    }),
);

async function create() {
  error.value = null;
  if (name.value.trim().length < 2 || parsed.value.length === 0) {
    error.value = 'Isi nama atribut dan minimal satu nilai';
    return;
  }
  saving.value = true;
  try {
    list.data.value = await variantsApi.createAttribute({ name: name.value.trim(), values: parsed.value });
    name.value = valuesText.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membuat atribut';
  } finally {
    saving.value = false;
  }
}

const newValue = ref<Record<string, { name: string; code: string }>>({});
async function addValue(a: ProductAttributeDto) {
  const v = newValue.value[a.id];
  if (!v?.name.trim() || !v.code.trim()) return;
  error.value = null;
  try {
    list.data.value = await variantsApi.addValue(a.id, { name: v.name.trim(), code: v.code.trim() });
    newValue.value[a.id] = { name: '', code: '' };
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menambah nilai';
  }
}
const slot = (id: string) => (newValue.value[id] ??= { name: '', code: '' });
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Atribut Varian" subtitle="Ukuran, warna, bahan, dan sejenisnya. Kode nilai dipakai untuk menyusun SKU varian, mis. KAOS-M-MRH." />
    <v-alert v-if="error || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error || list.error.value }}</v-alert>

    <section v-if="canManage" class="wp-card mb-4" aria-label="Atribut baru">
      <h2 class="wp-section-title">Atribut baru</h2>
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Nama atribut *" placeholder="Ukuran" density="comfortable" variant="outlined" maxlength="60" />
        <v-text-field v-model="valuesText" label="Nilai *" placeholder="S, M, L, XL  atau  Merah:MRH, Biru:BRU" hint="Pisahkan dengan koma; opsional Nama:KODE" persistent-hint density="comfortable" variant="outlined" />
      </div>
      <div class="wp-toolbar mt-3">
        <span class="wp-muted">{{ parsed.map((v) => `${v.name} (${v.code})`).join(', ') }}</span>
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :loading="saving" @click="create">Simpan atribut</v-btn>
      </div>
    </section>

    <DataTable :columns="columns" :rows="list.data.value ?? []" :loading="list.loading.value" hide-pagination :clickable-rows="false" empty-icon="mdi-format-list-checks" empty-title="Belum ada atribut" empty-description="Buat atribut seperti Ukuran atau Warna sebelum membuat template varian.">
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:values="{ item }">
        <span v-for="v in item.values" :key="v.id" class="chip">{{ v.name }} <span class="wp-muted">{{ v.code }}</span></span>
      </template>
      <template #cell:add="{ item }">
        <div v-if="canManage" class="add">
          <input v-model="slot(item.id).name" class="mini" placeholder="Nama" :aria-label="`Nilai baru ${item.name}`" maxlength="60" />
          <input v-model="slot(item.id).code" class="mini code" placeholder="Kode" :aria-label="`Kode nilai baru ${item.name}`" maxlength="10" @keydown.enter="addValue(item)" />
          <v-btn size="small" variant="outlined" color="primary" class="text-none" @click="addValue(item)">Tambah</v-btn>
        </div>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.chip {
  display: inline-block;
  margin: 2px 6px 2px 0;
  padding: 2px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
}

.add {
  display: flex;
  gap: 6px;
  align-items: center;
}

.mini {
  width: 110px;
  padding: 4px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.mini.code {
  width: 70px;
}

.mini:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
</style>
