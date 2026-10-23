<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const route = useRoute();
const productsStore = useProductsStore();
const workspace = useWorkspaceStore();
const open = useTabNavigation('products');

const categoryId = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(categoryId.value));

const name = ref('');
const code = ref('');
const parentId = ref<string | null>(null);
const loadedName = ref('');
const loading = ref(false);
const notFound = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

// A category cannot be its own parent
const parentOptions = computed(() =>
  productsStore.categories
    .filter((c) => c.id !== categoryId.value)
    .map((c) => ({ id: c.id, title: c.code ? `${c.name} (${c.code})` : c.name })),
);

onMounted(async () => {
  loading.value = true;
  await productsStore.fetchCategories();
  if (isEdit.value) {
    const cat = productsStore.categories.find((c) => c.id === categoryId.value);
    if (cat) {
      name.value = cat.name;
      code.value = cat.code || '';
      parentId.value = cat.parentId || null;
      loadedName.value = cat.name;
      workspace.updateTabTitle(`products:category-edit:${cat.id}`, `Ubah ${cat.name}`);
    } else {
      notFound.value = true;
    }
  }
  loading.value = false;
  setTimeout(() => (isDirty.value = false));
});

watch([name, code, parentId], () => (isDirty.value = true));

function back() {
  open('/products/categories', 'Kategori Produk', 'mdi-shape-outline', 'categories');
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Nama kategori wajib diisi';
  if (Object.keys(errors.value).length) return;

  const saved = isEdit.value
    ? await productsStore.updateCategory(categoryId.value!, {
        name: name.value.trim(),
        code: code.value.trim() || undefined,
        parentId: parentId.value || null,
      })
    : await productsStore.createCategory({
        name: name.value.trim(),
        code: code.value.trim() || undefined,
        parentId: parentId.value || undefined,
      });

  if (!saved) {
    error.value = productsStore.error || 'Gagal menyimpan kategori';
    return;
  }
  isDirty.value = false;
  back();
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else back();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  back();
}
</script>

<template>
  <div class="wp-page category-form">
    <PageHeader :title="isEdit ? `Ubah kategori ${loadedName}`.trim() : 'Kategori baru'" subtitle="Kategori dapat memiliki induk untuk membentuk struktur bertingkat.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="productsStore.isSaving" @click="discard">Batal</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="productsStore.isSaving"
          :disabled="loading || notFound"
          @click="save"
        >
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">Kategori ini tidak ditemukan atau sudah dihapus.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Nama kategori *" :error-messages="errors.name" maxlength="120" />
        <v-text-field v-model="code" label="Kode" hint="Opsional, misalnya FURN atau ELEC" persistent-hint />
      </div>
      <v-select
        v-model="parentId"
        :items="parentOptions"
        item-title="title"
        item-value="id"
        label="Kategori induk"
        hint="Kosongkan untuk menjadikan kategori utama"
        persistent-hint
        clearable
        class="mt-2"
      />
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada kategori ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.category-form {
  padding: 20px var(--erp-page-pad);
}

.category-form > * {
  max-width: 880px;
}
</style>
