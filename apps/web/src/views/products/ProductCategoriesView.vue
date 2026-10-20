<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import type { ProductCategoryDto } from '@nusa-erp/core-manifest';
import { useProductsStore } from '@/stores/products';
import { useAuthStore } from '@/stores/auth';

const productsStore = useProductsStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('products.categories.manage'));

// Modal states
const isModalOpen = ref(false);
const editingCategory = ref<ProductCategoryDto | null>(null);
const formName = ref('');
const formCode = ref('');
const formParentId = ref<string | null>(null);
const formErrors = ref<Record<string, string>>({});

// Delete confirmation modal
const isDeleteModalOpen = ref(false);
const categoryToDelete = ref<ProductCategoryDto | null>(null);

function openCreateModal() {
  editingCategory.value = null;
  formName.value = '';
  formCode.value = '';
  formParentId.value = null;
  formErrors.value = {};
  isModalOpen.value = true;
}

function openEditModal(cat: ProductCategoryDto) {
  editingCategory.value = cat;
  formName.value = cat.name;
  formCode.value = cat.code || '';
  formParentId.value = cat.parentId || null;
  formErrors.value = {};
  isModalOpen.value = true;
}

function openDeleteModal(cat: ProductCategoryDto) {
  categoryToDelete.value = cat;
  isDeleteModalOpen.value = true;
}

// Filter potential parents to prevent self-selection
const availableParents = computed(() => {
  if (!editingCategory.value) return productsStore.categories;
  return productsStore.categories.filter((c) => c.id !== editingCategory.value!.id);
});

function validate(): boolean {
  const errs: Record<string, string> = {};
  if (!formName.value.trim()) {
    errs.name = 'Nama kategori wajib diisi';
  }
  formErrors.value = errs;
  return Object.keys(errs).length === 0;
}

async function handleSaveCategory() {
  if (!validate()) return;

  if (editingCategory.value) {
    const res = await productsStore.updateCategory(editingCategory.value.id, {
      name: formName.value.trim(),
      code: formCode.value.trim() || undefined,
      parentId: formParentId.value || null,
    });
    if (res) isModalOpen.value = false;
  } else {
    const res = await productsStore.createCategory({
      name: formName.value.trim(),
      code: formCode.value.trim() || undefined,
      parentId: formParentId.value || undefined,
    });
    if (res) isModalOpen.value = false;
  }
}

async function handleConfirmDelete() {
  if (!categoryToDelete.value) return;
  const success = await productsStore.deleteCategory(categoryToDelete.value.id);
  if (success) {
    isDeleteModalOpen.value = false;
  }
}

onMounted(() => {
  productsStore.fetchCategories();
});
</script>

<template>
  <div class="categories-page w-100">
    <!-- Header -->
    <div class="page-header d-flex flex-wrap align-center justify-space-between ga-4 px-6 py-4">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <v-icon icon="mdi-shape-outline" size="24" color="#79A88B" />
          <h1 class="page-title mb-0">Kategori Produk</h1>
          <span class="total-badge">{{ productsStore.categories.length }} kategori</span>
        </div>
        <p class="page-subtitle mb-0">
          Struktur klasifikasi hierarkis untuk pengelompokan produk dan pelaporan
        </p>
      </div>

      <div class="d-flex align-center ga-3">
        <button
          v-if="canManage"
          type="button"
          class="btn-primary-create"
          @click="openCreateModal"
        >
          <v-icon icon="mdi-plus" size="18" class="mr-1" />
          <span>Kategori Baru</span>
        </button>
      </div>
    </div>

    <!-- Table Content -->
    <div class="content-body px-6 py-4">
      <div v-if="productsStore.categories.length === 0" class="empty-state text-center py-12">
        <v-icon icon="mdi-shape-outline" size="48" color="#CBD5E1" />
        <h3 class="empty-title mt-3 mb-1">Belum ada kategori produk</h3>
        <p class="empty-desc mb-4">Mulai dengan membuat kategori utama seperti Furniture, Elektronik, atau Layanan.</p>
        <button
          v-if="canManage"
          type="button"
          class="btn-primary-create"
          @click="openCreateModal"
        >
          <v-icon icon="mdi-plus" size="18" class="mr-1" />
          <span>Tambah Kategori</span>
        </button>
      </div>

      <div v-else class="erp-table-wrapper">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Nama Kategori</th>
              <th>Kode Kategori</th>
              <th>Kategori Induk</th>
              <th class="text-center">Jumlah Produk</th>
              <th>Status</th>
              <th v-if="canManage" class="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="cat in productsStore.categories" :key="cat.id">
              <td>
                <div class="d-flex align-center ga-2">
                  <v-icon icon="mdi-folder-outline" size="18" color="#79A88B" />
                  <span class="font-weight-bold">{{ cat.name }}</span>
                </div>
              </td>
              <td>
                <span class="code-badge font-mono">{{ cat.code || '-' }}</span>
              </td>
              <td>
                <span v-if="cat.parentName" class="parent-chip">
                  <v-icon icon="mdi-subdirectory-arrow-right" size="14" class="mr-1" />
                  <span>{{ cat.parentName }}</span>
                </span>
                <span v-else class="text-secondary text-caption font-italic">
                  (Kategori Utama)
                </span>
              </td>
              <td class="text-center">
                <span class="count-badge">
                  {{ cat.productCount || 0 }} produk
                </span>
              </td>
              <td>
                <span class="status-chip" :class="{ 'is-active': cat.isActive }">
                  {{ cat.isActive ? 'Aktif' : 'Non-aktif' }}
                </span>
              </td>
              <td v-if="canManage" class="text-right">
                <div class="d-flex align-center justify-end ga-1">
                  <button
                    type="button"
                    class="table-action-btn"
                    title="Ubah Kategori"
                    @click="openEditModal(cat)"
                  >
                    <v-icon icon="mdi-pencil-outline" size="16" />
                  </button>
                  <button
                    type="button"
                    class="table-action-btn is-delete"
                    :title="cat.productCount && cat.productCount > 0 ? 'Tidak dapat dihapus karena memiliki produk' : 'Hapus Kategori'"
                    @click="openDeleteModal(cat)"
                  >
                    <v-icon icon="mdi-trash-can-outline" size="16" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Create/Edit Category Modal -->
    <v-dialog v-model="isModalOpen" max-width="500" persistent>
      <div class="cat-modal-card">
        <div class="modal-header d-flex align-center justify-space-between px-6 py-4">
          <h3 class="modal-title mb-0">
            {{ editingCategory ? 'Ubah Kategori Produk' : 'Tambah Kategori Produk' }}
          </h3>
          <button type="button" class="btn-close" @click="isModalOpen = false">
            <v-icon icon="mdi-close" size="20" />
          </button>
        </div>

        <div class="modal-body px-6 py-4">
          <div class="form-group mb-4">
            <label class="form-label" for="inp-cat-name">Nama Kategori *</label>
            <input
              id="inp-cat-name"
              v-model="formName"
              type="text"
              class="erp-input"
              :class="{ 'has-error': formErrors.name }"
              placeholder="misal: Furniture, Elektronik, Seragam"
            />
            <span v-if="formErrors.name" class="field-error-msg">{{ formErrors.name }}</span>
          </div>

          <div class="form-group mb-4">
            <label class="form-label" for="inp-cat-code">Kode Kategori (Opsional)</label>
            <input
              id="inp-cat-code"
              v-model="formCode"
              type="text"
              class="erp-input font-mono"
              placeholder="misal: FURN, ELEC"
            />
          </div>

          <div class="form-group mb-2">
            <label class="form-label" for="sel-cat-parent">Kategori Induk (Opsional)</label>
            <select
              id="sel-cat-parent"
              v-model="formParentId"
              class="erp-select"
            >
              <option :value="null">-- Tidak Ada (Kategori Induk Utama) --</option>
              <option
                v-for="parent in availableParents"
                :key="parent.id"
                :value="parent.id"
              >
                {{ parent.name }} {{ parent.code ? `(${parent.code})` : '' }}
              </option>
            </select>
          </div>
        </div>

        <div class="modal-footer d-flex align-center justify-end ga-3 px-6 py-4">
          <button type="button" class="btn-cancel" @click="isModalOpen = false">Batal</button>
          <button type="button" class="btn-save" :disabled="productsStore.isSaving" @click="handleSaveCategory">
            <span>{{ editingCategory ? 'Simpan Perubahan' : 'Buat Kategori' }}</span>
          </button>
        </div>
      </div>
    </v-dialog>

    <!-- Delete Confirmation Modal -->
    <v-dialog v-model="isDeleteModalOpen" max-width="460" persistent>
      <div class="delete-modal-card p-6 text-center">
        <div class="delete-icon-badge mx-auto mb-4">
          <v-icon icon="mdi-alert-outline" size="28" color="#DC2626" />
        </div>
        <h3 class="modal-title mb-2">Hapus Kategori Produk?</h3>
        <p class="modal-desc mb-4">
          Apakah Anda yakin ingin menghapus kategori <strong>{{ categoryToDelete?.name }}</strong>?
          Tindakan ini tidak dapat dibatalkan.
        </p>

        <div v-if="categoryToDelete && categoryToDelete.productCount && categoryToDelete.productCount > 0" class="warning-alert p-3 mb-4 rounded text-left">
          <v-icon icon="mdi-alert-circle" size="18" color="#DC2626" class="mr-1" />
          <span class="text-caption font-weight-medium">
            Kategori ini masih memiliki {{ categoryToDelete.productCount }} produk tertaut. Server akan menolak penghapusan sampai produk dipindahkan.
          </span>
        </div>

        <div class="d-flex justify-center ga-3 mt-4">
          <button type="button" class="btn-cancel" @click="isDeleteModalOpen = false">Batal</button>
          <button
            type="button"
            class="btn-delete"
            :disabled="productsStore.isSaving"
            @click="handleConfirmDelete"
          >
            Hapus Kategori
          </button>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<style scoped>
.categories-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.page-header {
  border-bottom: 1px solid var(--erp-border);
  background-color: var(--erp-surface);
}

.page-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.total-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: var(--erp-primary-soft);
  color: var(--erp-primary);
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.btn-primary-create {
  display: flex;
  align-items: center;
  padding: 8px 18px;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.erp-table-wrapper {
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  overflow-x: auto;
  background-color: #FFFFFF;
}

.erp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.erp-table thead tr {
  background-color: #FAFAF6;
  border-bottom: 1px solid var(--erp-border);
}

.erp-table th {
  padding: 10px 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.erp-table td {
  padding: 10px 14px;
  border-bottom: 1px solid #F0F0EB;
  color: var(--erp-text-primary);
  vertical-align: middle;
}

.code-badge {
  font-size: 11px;
  padding: 2px 6px;
  background-color: #F1F5F9;
  border-radius: 4px;
  color: #334155;
}

.parent-chip {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.count-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
  background-color: #F8FAF8;
  color: #475569;
  border: 1px solid var(--erp-border);
}

.status-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: #DCFCE7;
  color: #15803D;
}

.table-action-btn {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--erp-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.table-action-btn:hover {
  background-color: #F1F5F9;
  color: var(--erp-text-primary);
  border-color: var(--erp-border);
}

.table-action-btn.is-delete:hover {
  color: #DC2626;
  background-color: #FEE2E2;
}

.cat-modal-card,
.delete-modal-card {
  background-color: #FFFFFF;
  border-radius: 8px;
  border: 1px solid var(--erp-border);
  box-shadow: 0 10px 25px rgba(52, 76, 64, 0.08);
  color: var(--erp-text-primary);
}

.modal-header {
  border-bottom: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.modal-title {
  font-size: 15px;
  font-weight: 700;
}

.modal-footer {
  border-top: 1px solid var(--erp-border);
  background-color: #FAFAF6;
}

.btn-close {
  background: transparent;
  border: none;
  cursor: pointer;
  color: var(--erp-text-secondary);
}

.form-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 4px;
}

.erp-input,
.erp-select {
  width: 100%;
  padding: 8px 12px;
  font-size: 13px;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  background-color: #FFFFFF;
}

.erp-input:focus,
.erp-select:focus {
  outline: none;
  border-color: var(--erp-primary);
}

.field-error-msg {
  display: block;
  font-size: 11px;
  color: #DC2626;
  margin-top: 3px;
}

.btn-cancel {
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  background: transparent;
  border: 1px solid var(--erp-border);
  border-radius: 6px;
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.btn-save {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.delete-icon-badge {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background-color: #FEE2E2;
  display: flex;
  align-items: center;
  justify-content: center;
}

.warning-alert {
  background-color: #FEF2F2;
  border: 1px solid #FCA5A5;
  color: #991B1B;
}

.btn-delete {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  background-color: #DC2626;
  color: #FFFFFF;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.font-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>
