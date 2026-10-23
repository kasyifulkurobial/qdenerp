<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import type { ProductCategoryDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const open = useTabNavigation('products');

const canManage = computed(() => authStore.hasPermission('products.categories.manage'));

const loading = ref(false);
const search = ref('');
const page = ref(1);
const limit = ref(20);
const actionError = ref<string | null>(null);

const isDeleteOpen = ref(false);
const categoryToDelete = ref<ProductCategoryDto | null>(null);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Nama kategori' },
  { key: 'code', label: 'Kode', width: '140px' },
  { key: 'parentName', label: 'Kategori induk' },
  { key: 'productCount', label: 'Produk', width: '100px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  const rows = productsStore.categories;
  if (!term) return rows;
  return rows.filter(
    (c) => c.name.toLowerCase().includes(term) || (c.code ?? '').toLowerCase().includes(term) || (c.parentName ?? '').toLowerCase().includes(term),
  );
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * limit.value, page.value * limit.value));
watch(search, () => (page.value = 1));

function openNew() {
  open('/products/categories/new', 'Kategori Baru', 'mdi-shape-plus-outline', 'category-new');
}

function openEdit(cat: ProductCategoryDto) {
  open(`/products/categories/${cat.id}/edit`, `Ubah ${cat.name}`, 'mdi-pencil-outline', 'category-edit', cat.id);
}

function askDelete(cat: ProductCategoryDto) {
  actionError.value = null;
  categoryToDelete.value = cat;
  isDeleteOpen.value = true;
}

const deleteMessage = computed(() => {
  const cat = categoryToDelete.value;
  if (!cat) return '';
  const base = `Kategori "${cat.name}" akan dihapus. Tindakan ini tidak dapat dibatalkan.`;
  return cat.productCount
    ? `${base} Kategori ini masih memiliki ${cat.productCount} produk; penghapusan akan ditolak sampai produk dipindahkan ke kategori lain.`
    : base;
});

async function confirmDelete() {
  if (!categoryToDelete.value) return;
  const ok = await productsStore.deleteCategory(categoryToDelete.value.id);
  isDeleteOpen.value = false;
  if (!ok) actionError.value = productsStore.error || 'Gagal menghapus kategori';
  categoryToDelete.value = null;
}

onMounted(async () => {
  loading.value = true;
  await productsStore.fetchCategories();
  loading.value = false;
});
</script>

<template>
  <div class="wp-page categories-page">
    <PageHeader title="Kategori produk" subtitle="Pengelompokan produk bertingkat untuk pencarian dan laporan.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" class="text-none" prepend-icon="mdi-plus" @click="openNew">Kategori Baru</v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-4">
      <SearchField v-model="search" placeholder="Cari nama, kode, atau induk…" />
    </div>

    <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
      {{ actionError }}
    </v-alert>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="loading"
      :total="filtered.length"
      :page="page"
      :limit="limit"
      :clickable-rows="canManage"
      empty-icon="mdi-shape-outline"
      :empty-title="search ? 'Tidak ada kategori yang cocok' : 'Belum ada kategori produk'"
      :empty-description="search ? 'Ubah kata kunci pencarian.' : 'Buat kategori untuk mengelompokkan produk, misalnya Furniture atau Layanan.'"
      :empty-action-label="canManage && !search ? 'Buat Kategori' : undefined"
      @empty-action="openNew"
      @update:page="page = $event"
      @update:limit="limit = $event; page = 1"
      @row-click="openEdit"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:code="{ item }"><span :class="item.code ? 'wp-code' : 'wp-muted'">{{ item.code || '—' }}</span></template>
      <template #cell:parentName="{ item }">
        <span v-if="item.parentName">{{ item.parentName }}</span>
        <span v-else class="wp-muted">Kategori utama</span>
      </template>
      <template #cell:productCount="{ item }"><span class="wp-num">{{ item.productCount || 0 }}</span></template>
      <template #cell:isActive="{ item }"><ErpStatusChip :status="item.isActive ? 'active' : 'inactive'" /></template>

      <template v-if="canManage" #actions="{ item }">
        <v-tooltip text="Ubah kategori" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Ubah kategori" @click="openEdit(item)" />
          </template>
        </v-tooltip>
        <v-tooltip :text="item.productCount ? 'Hapus kategori (masih memiliki produk)' : 'Hapus kategori'" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-trash-can-outline" size="small" variant="text" color="error" aria-label="Hapus kategori" @click="askDelete(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="isDeleteOpen"
      title="Hapus kategori produk?"
      :message="deleteMessage"
      confirm-text="Hapus kategori"
      color="error"
      icon="mdi-trash-can-outline"
      :loading="productsStore.isSaving"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.categories-page {
  padding: 20px var(--erp-page-pad);
}
</style>
