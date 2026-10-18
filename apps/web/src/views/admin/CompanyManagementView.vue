<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useAppStore } from '@/stores/app';

const authStore = useAuthStore();
const appStore = useAppStore();

interface CompanyRow {
  id: string;
  code: string;
  name: string;
  currency: string;
  country: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  _count?: {
    memberships: number;
  };
}

const companies = ref<CompanyRow[]>([]);
const isLoading = ref(true);
const errorMessage = ref<string | null>(null);
const successMessage = ref<string | null>(null);

// Create Company Dialog State
const isCreateDialogOpen = ref(false);
const isSubmitting = ref(false);
const formCode = ref('');
const formName = ref('');
const formCurrency = ref('IDR');
const formCountry = ref('ID');

async function fetchCompanies() {
  isLoading.value = true;
  errorMessage.value = null;

  try {
    const res = await fetch(`${appStore.apiBaseUrl}/companies`, {
      credentials: 'include',
    });

    if (res.ok) {
      companies.value = await res.json();
    } else {
      errorMessage.value = 'Gagal memuat daftar perusahaan. Periksa izin akses Anda.';
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal terhubung ke API.';
  } finally {
    isLoading.value = false;
  }
}

async function handleCreateCompany() {
  if (!formCode.value || !formName.value) {
    errorMessage.value = 'Kode dan nama perusahaan wajib diisi.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const res = await fetch(`${appStore.apiBaseUrl}/companies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        code: formCode.value.trim().toUpperCase(),
        name: formName.value.trim(),
        currency: formCurrency.value.trim().toUpperCase(),
        country: formCountry.value.trim().toUpperCase(),
      }),
    });

    const body = await res.json();

    if (!res.ok) {
      const msg = Array.isArray(body?.message)
        ? body.message.join(', ')
        : body?.message || 'Gagal menambahkan perusahaan';
      errorMessage.value = msg;
      return;
    }

    successMessage.value = `Entitas ${formName.value} berhasil ditambahkan.`;
    isCreateDialogOpen.value = false;
    formCode.value = '';
    formName.value = '';
    await fetchCompanies();
    // Update authStore session so company switcher immediately reflects the new company
    await authStore.fetchMe();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan perusahaan.';
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(() => {
  fetchCompanies();
});
</script>

<template>
  <div class="company-management-view pa-4 pa-md-6">
    <!-- Header Section -->
    <div class="d-flex flex-wrap align-center justify-space-between mb-5 ga-4">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <v-icon icon="mdi-domain" size="24" color="var(--erp-text-primary)" />
          <h1 class="page-title mb-0">Manajemen Entitas Bisnis</h1>
        </div>
        <p class="page-subtitle mb-0">
          Struktur multi-perusahaan, cabang operasional, dan konfigurasi mata uang dalam satu tenant
        </p>
      </div>

      <div class="d-flex align-center ga-2">
        <button
          type="button"
          class="btn-refresh d-inline-flex align-center ga-1 cursor-pointer"
          :disabled="isLoading"
          @click="fetchCompanies()"
        >
          <v-icon icon="mdi-refresh" size="18" :class="{ 'spin-icon': isLoading }" />
          <span>Segarkan</span>
        </button>

        <button
          v-if="authStore.hasPermission('companies.manage')"
          type="button"
          class="btn-add-company d-inline-flex align-center ga-1 cursor-pointer"
          @click="isCreateDialogOpen = true"
        >
          <v-icon icon="mdi-plus" size="18" />
          <span>Tambah Entitas</span>
        </button>
      </div>
    </div>

    <!-- Alert Notifications -->
    <v-alert
      v-if="errorMessage"
      type="error"
      variant="tonal"
      density="comfortable"
      class="mb-4 text-caption rounded-lg"
      closable
      @click:close="errorMessage = null"
    >
      {{ errorMessage }}
    </v-alert>

    <v-alert
      v-if="successMessage"
      type="success"
      variant="tonal"
      density="comfortable"
      class="mb-4 text-caption rounded-lg"
      closable
      @click:close="successMessage = null"
    >
      {{ successMessage }}
    </v-alert>

    <!-- Table Card -->
    <div class="table-card">
      <v-table density="comfortable" hover>
        <thead>
          <tr>
            <th class="table-header">Kode</th>
            <th class="table-header">Nama Entitas</th>
            <th class="table-header">Mata Uang & Negara</th>
            <th class="table-header">Tipe Entitas</th>
            <th class="table-header">Anggota Terdaftar</th>
            <th class="table-header">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="isLoading">
            <td colspan="6" class="text-center py-6">
              <v-progress-circular indeterminate size="24" width="2" color="var(--erp-primary)" class="mr-2" />
              <span class="text-caption text-muted">Memuat data entitas bisnis...</span>
            </td>
          </tr>

          <tr v-else-if="companies.length === 0">
            <td colspan="6" class="text-center py-8 text-muted text-caption">
              Belum ada entitas perusahaan terdaftar di tenant ini.
            </td>
          </tr>

          <tr v-for="c in companies" :key="c.id">
            <!-- Code -->
            <td>
              <span class="company-code-badge font-weight-bold">{{ c.code }}</span>
            </td>

            <!-- Name -->
            <td>
              <div class="font-weight-semibold text-caption text-primary-dark">
                {{ c.name }}
              </div>
            </td>

            <!-- Currency & Country -->
            <td>
              <span class="currency-badge text-caption">
                {{ c.currency }} &bull; {{ c.country }}
              </span>
            </td>

            <!-- Type -->
            <td>
              <span class="type-badge" :class="c.isDefault ? 'type-hq' : 'type-branch'">
                {{ c.isDefault ? 'Kantor Pusat' : 'Cabang Operasional' }}
              </span>
            </td>

            <!-- Member Count -->
            <td class="text-caption font-weight-medium">
              <v-icon icon="mdi-account-multiple-outline" size="14" class="mr-1 text-muted" />
              {{ c._count?.memberships ?? '-' }} Anggota
            </td>

            <!-- Status -->
            <td>
              <span class="badge-status" :class="c.isActive ? 'status-active' : 'status-inactive'">
                {{ c.isActive ? 'Aktif' : 'Nonaktif' }}
              </span>
            </td>
          </tr>
        </tbody>
      </v-table>
    </div>

    <!-- Create Company Dialog Modal -->
    <v-dialog v-model="isCreateDialogOpen" max-width="500" transition="fade-transition">
      <div class="dialog-card pa-6">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-domain-plus" size="22" color="var(--erp-text-primary)" />
            <h2 class="dialog-title mb-0">Tambah Entitas Bisnis Baru</h2>
          </div>
          <button type="button" class="btn-close cursor-pointer" @click="isCreateDialogOpen = false">
            <v-icon icon="mdi-close" size="18" />
          </button>
        </div>

        <form @submit.prevent="handleCreateCompany">
          <div class="mb-3">
            <label class="form-label mb-1">Kode Unik Perusahaan (Maks. 10 Karakter)</label>
            <input
              v-model="formCode"
              type="text"
              required
              maxlength="10"
              placeholder="Contoh: SBY01, BDG, BALI"
              class="form-control text-uppercase"
            />
          </div>

          <div class="mb-3">
            <label class="form-label mb-1">Nama Resmi Perusahaan</label>
            <input
              v-model="formName"
              type="text"
              required
              placeholder="Contoh: Cabang Surabaya Gubeng"
              class="form-control"
            />
          </div>

          <div class="row d-flex ga-3 mb-5">
            <div class="flex-grow-1">
              <label class="form-label mb-1">Mata Uang Pembukuan</label>
              <input
                v-model="formCurrency"
                type="text"
                required
                maxlength="3"
                placeholder="IDR"
                class="form-control text-uppercase"
              />
            </div>
            <div class="flex-grow-1">
              <label class="form-label mb-1">Kode Negara</label>
              <input
                v-model="formCountry"
                type="text"
                required
                maxlength="2"
                placeholder="ID"
                class="form-control text-uppercase"
              />
            </div>
          </div>

          <!-- Action Buttons -->
          <div class="d-flex justify-end ga-2 pt-2 border-t">
            <button
              type="button"
              class="btn-cancel px-4 py-2 cursor-pointer"
              @click="isCreateDialogOpen = false"
            >
              Batal
            </button>
            <button
              type="submit"
              class="btn-save px-4 py-2 cursor-pointer font-weight-semibold"
              :disabled="isSubmitting"
            >
              {{ isSubmitting ? 'Menyimpan...' : 'Simpan Entitas' }}
            </button>
          </div>
        </form>
      </div>
    </v-dialog>
  </div>
</template>

<style scoped>
.page-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.btn-refresh {
  height: 36px;
  padding: 0 14px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-secondary);
  transition: all 0.2s ease;
}

.btn-refresh:hover:not(:disabled) {
  background-color: #EDF2EC;
  color: var(--erp-text-primary);
}

.btn-add-company {
  height: 36px;
  padding: 0 16px;
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  font-weight: 600;
  transition: background-color 0.2s ease;
}

.btn-add-company:hover {
  background-color: #689278;
}

.table-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  overflow: hidden;
  box-shadow: 0 2px 10px rgba(52, 76, 64, 0.03);
}

.table-header {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  background-color: #F8FAF7;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.company-code-badge {
  display: inline-block;
  padding: 2px 8px;
  background-color: #EAF3EB;
  color: var(--erp-primary);
  border-radius: 4px;
  font-size: 12px;
  border: 1px solid #D5E4D8;
}

.currency-badge {
  color: var(--erp-text-secondary);
  font-weight: 500;
}

.type-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.type-hq {
  background-color: #EDF2EC;
  color: #2D4C3A;
  border: 1px solid #D5E4D8;
}

.type-branch {
  background-color: #F4F6F4;
  color: var(--erp-text-secondary);
  border: 1px solid #E2E8E2;
}

.badge-status {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
}

.status-active {
  background-color: #E6F4EA;
  color: #137333;
}

.status-inactive {
  background-color: #FCE8E6;
  color: #C5221F;
}

.dialog-card {
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-lg);
}

.dialog-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--erp-text-primary);
}

.btn-close {
  background: transparent;
  border: none;
  color: var(--erp-text-secondary);
}

.form-label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--erp-text-primary);
}

.form-control {
  width: 100%;
  padding: 8px 12px;
  background-color: #FAFAF6;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 14px;
  color: var(--erp-text-primary);
  outline: none;
}

.form-control:focus {
  border-color: var(--erp-primary);
  background-color: #FFFFFF;
}

.text-uppercase {
  text-transform: uppercase;
}

.border-t {
  border-top: 1px solid var(--erp-border);
}

.btn-cancel {
  background: transparent;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.btn-save {
  background-color: var(--erp-primary);
  color: #FFFFFF;
  border: none;
  border-radius: var(--erp-radius-md);
  font-size: 13px;
}

.spin-icon {
  animation: spin 1s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .spin-icon {
    animation: none;
  }
}

@keyframes spin {
  100% {
    transform: rotate(360deg);
  }
}
</style>
