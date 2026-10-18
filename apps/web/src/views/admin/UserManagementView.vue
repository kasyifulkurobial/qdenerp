<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useAppStore } from '@/stores/app';

const authStore = useAuthStore();
const appStore = useAppStore();

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  memberships: Array<{
    id: string;
    companyId: string;
    companyCode: string;
    companyName: string;
    isDefault: boolean;
    isActive: boolean;
    roles: Array<{ id: string; code: string; name: string }>;
  }>;
}

interface CompanyItem {
  id: string;
  code: string;
  name: string;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description?: string;
}

const users = ref<UserRow[]>([]);
const availableCompanies = ref<CompanyItem[]>([]);
const availableRoles = ref<RoleItem[]>([]);
const isLoading = ref(true);
const errorMessage = ref<string | null>(null);
const successMessage = ref<string | null>(null);

// Create User Modal state
const isCreateDialogOpen = ref(false);
const isSubmitting = ref(false);
const formEmail = ref('');
const formFullName = ref('');
const formPassword = ref('');
const formCompanyIds = ref<string[]>([]);
const formRoleCodes = ref<string[]>(['employee']);

async function fetchData() {
  isLoading.value = true;
  errorMessage.value = null;

  try {
    const [usersRes, compRes, rolesRes] = await Promise.all([
      fetch(`${appStore.apiBaseUrl}/users`, { credentials: 'include' }),
      fetch(`${appStore.apiBaseUrl}/companies`, { credentials: 'include' }),
      fetch(`${appStore.apiBaseUrl}/roles`, { credentials: 'include' }),
    ]);

    if (usersRes.ok) {
      users.value = await usersRes.json();
    } else {
      errorMessage.value = 'Gagal memuat daftar pengguna. Periksa izin akses Anda.';
    }

    if (compRes.ok) {
      availableCompanies.value = await compRes.json();
      if (formCompanyIds.value.length === 0 && availableCompanies.value.length > 0) {
        formCompanyIds.value = [availableCompanies.value[0]!.id];
      }
    }

    if (rolesRes.ok) {
      availableRoles.value = await rolesRes.json();
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal terhubung ke API.';
  } finally {
    isLoading.value = false;
  }
}

async function handleCreateUser() {
  if (!formEmail.value || !formFullName.value || !formPassword.value) {
    errorMessage.value = 'Mohon lengkapi semua data wajib pengguna.';
    return;
  }

  if (formCompanyIds.value.length === 0) {
    errorMessage.value = 'Pilih setidaknya satu perusahaan untuk pengguna.';
    return;
  }

  if (formRoleCodes.value.length === 0) {
    errorMessage.value = 'Pilih setidaknya satu role hak akses.';
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = null;

  try {
    const res = await fetch(`${appStore.apiBaseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        email: formEmail.value.trim(),
        fullName: formFullName.value.trim(),
        password: formPassword.value,
        companyIds: formCompanyIds.value,
        roleCodes: formRoleCodes.value,
      }),
    });

    const body = await res.json();

    if (!res.ok) {
      const msg = Array.isArray(body?.message) ? body.message.join(', ') : body?.message || 'Gagal membuat pengguna';
      errorMessage.value = msg;
      return;
    }

    successMessage.value = `Pengguna ${formFullName.value} berhasil didaftarkan.`;
    isCreateDialogOpen.value = false;
    formEmail.value = '';
    formFullName.value = '';
    formPassword.value = '';
    await fetchData();
  } catch (err: any) {
    errorMessage.value = err.message || 'Gagal menyimpan pengguna.';
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(() => {
  fetchData();
});
</script>

<template>
  <div class="user-management-view pa-4 pa-md-6">
    <!-- Header Section -->
    <div class="d-flex flex-wrap align-center justify-space-between mb-5 ga-4">
      <div>
        <div class="d-flex align-center ga-2 mb-1">
          <v-icon icon="mdi-account-group-outline" size="24" color="var(--erp-text-primary)" />
          <h1 class="page-title mb-0">Manajemen Pengguna</h1>
        </div>
        <p class="page-subtitle mb-0">
          Kelola kredensial akun, keanggotaan perusahaan, dan penugasan peran keamanan sistem
        </p>
      </div>

      <div class="d-flex align-center ga-2">
        <button
          type="button"
          class="btn-refresh d-inline-flex align-center ga-1 cursor-pointer"
          :disabled="isLoading"
          @click="fetchData()"
        >
          <v-icon icon="mdi-refresh" size="18" :class="{ 'spin-icon': isLoading }" />
          <span>Segarkan</span>
        </button>

        <button
          v-if="authStore.hasPermission('users.manage')"
          type="button"
          class="btn-add-user d-inline-flex align-center ga-1 cursor-pointer"
          @click="isCreateDialogOpen = true"
        >
          <v-icon icon="mdi-plus" size="18" />
          <span>Tambah Pengguna</span>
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

    <!-- Users Table Card -->
    <div class="table-card">
      <v-table density="comfortable" hover>
        <thead>
          <tr>
            <th class="table-header">Pengguna</th>
            <th class="table-header">Keanggotaan Perusahaan</th>
            <th class="table-header">Peran Akses (Role)</th>
            <th class="table-header">Status</th>
            <th class="table-header">Login Terakhir</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="isLoading">
            <td colspan="5" class="text-center py-6">
              <v-progress-circular indeterminate size="24" width="2" color="var(--erp-primary)" class="mr-2" />
              <span class="text-caption text-muted">Memuat data pengguna...</span>
            </td>
          </tr>

          <tr v-else-if="users.length === 0">
            <td colspan="5" class="text-center py-8 text-muted text-caption">
              Belum ada data pengguna yang terdaftar di tenant ini.
            </td>
          </tr>

          <tr v-for="u in users" :key="u.id">
            <!-- User Info -->
            <td class="py-3">
              <div class="d-flex align-center ga-3">
                <div class="user-avatar d-flex align-center justify-center font-weight-bold">
                  {{ u.fullName.charAt(0).toUpperCase() }}
                </div>
                <div>
                  <div class="font-weight-semibold text-caption text-primary-dark">
                    {{ u.fullName }}
                  </div>
                  <div class="text-caption text-muted">
                    {{ u.email }}
                  </div>
                </div>
              </div>
            </td>

            <!-- Companies -->
            <td>
              <div class="d-flex flex-wrap ga-1">
                <span
                  v-for="m in u.memberships"
                  :key="m.companyId"
                  class="badge-chip company-chip"
                >
                  <v-icon icon="mdi-domain" size="12" class="mr-1" />
                  {{ m.companyCode }}
                </span>
              </div>
            </td>

            <!-- Roles -->
            <td>
              <div class="d-flex flex-wrap ga-1">
                <template v-for="m in u.memberships" :key="m.id">
                  <span
                    v-for="r in m.roles"
                    :key="r.id"
                    class="badge-chip role-chip"
                    :class="{ 'role-admin': r.code === 'system-admin' }"
                  >
                    {{ r.name }}
                  </span>
                </template>
              </div>
            </td>

            <!-- Status -->
            <td>
              <span class="badge-status" :class="u.isActive ? 'status-active' : 'status-inactive'">
                {{ u.isActive ? 'Aktif' : 'Nonaktif' }}
              </span>
            </td>

            <!-- Last Login -->
            <td class="text-caption text-muted">
              {{ u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('id-ID') : 'Belum pernah' }}
            </td>
          </tr>
        </tbody>
      </v-table>
    </div>

    <!-- Create User Dialog Modal -->
    <v-dialog v-model="isCreateDialogOpen" max-width="560" transition="fade-transition">
      <div class="dialog-card pa-6">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-2">
            <v-icon icon="mdi-account-plus-outline" size="22" color="var(--erp-text-primary)" />
            <h2 class="dialog-title mb-0">Tambah Pengguna Baru</h2>
          </div>
          <button type="button" class="btn-close cursor-pointer" @click="isCreateDialogOpen = false">
            <v-icon icon="mdi-close" size="18" />
          </button>
        </div>

        <form @submit.prevent="handleCreateUser">
          <div class="mb-3">
            <label class="form-label mb-1">Email Resmi</label>
            <input
              v-model="formEmail"
              type="email"
              required
              placeholder="nama@perusahaan.co.id"
              class="form-control"
            />
          </div>

          <div class="mb-3">
            <label class="form-label mb-1">Nama Lengkap</label>
            <input
              v-model="formFullName"
              type="text"
              required
              placeholder="Contoh: Budi Santoso"
              class="form-control"
            />
          </div>

          <div class="mb-3">
            <label class="form-label mb-1">Password Sementara</label>
            <input
              v-model="formPassword"
              type="password"
              required
              minlength="6"
              placeholder="Minimal 6 karakter"
              class="form-control"
            />
          </div>

          <!-- Select Companies -->
          <div class="mb-3">
            <label class="form-label mb-1">Entitas Perusahaan</label>
            <div class="checkbox-group pa-2 rounded-lg border">
              <label
                v-for="c in availableCompanies"
                :key="c.id"
                class="d-flex align-center ga-2 py-1 px-2 cursor-pointer text-caption"
              >
                <input
                  v-model="formCompanyIds"
                  type="checkbox"
                  :value="c.id"
                />
                <span class="font-weight-medium">[{{ c.code }}] {{ c.name }}</span>
              </label>
            </div>
          </div>

          <!-- Select Roles -->
          <div class="mb-5">
            <label class="form-label mb-1">Penugasan Peran (Role)</label>
            <div class="checkbox-group pa-2 rounded-lg border">
              <label
                v-for="r in availableRoles"
                :key="r.id"
                class="d-flex align-center ga-2 py-1 px-2 cursor-pointer text-caption"
              >
                <input
                  v-model="formRoleCodes"
                  type="checkbox"
                  :value="r.code"
                />
                <div>
                  <div class="font-weight-medium">{{ r.name }}</div>
                  <div class="text-caption text-muted">{{ r.description }}</div>
                </div>
              </label>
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
              {{ isSubmitting ? 'Menyimpan...' : 'Simpan Pengguna' }}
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

.btn-add-user {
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

.btn-add-user:hover {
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

.user-avatar {
  width: 34px;
  height: 34px;
  background-color: #EAF3EB;
  color: var(--erp-primary);
  border-radius: 50%;
  font-size: 14px;
  border: 1px solid #D5E4D8;
}

.text-primary-dark {
  color: var(--erp-text-primary);
}

.badge-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
}

.company-chip {
  background-color: #EDF2EC;
  color: var(--erp-text-primary);
  border: 1px solid #DCE5DB;
}

.role-chip {
  background-color: #F0F4F1;
  color: #344C40;
  border: 1px solid #E0E7E1;
}

.role-admin {
  background-color: #E8F0EC;
  color: #2D4C3A;
  border-color: #79A88B;
  font-weight: 600;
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

.checkbox-group {
  background-color: #FAFAF6;
  max-height: 140px;
  overflow-y: auto;
}

.border {
  border: 1px solid var(--erp-border);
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
