<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { apiClient } from '@/lib/api-client';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';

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

const authStore = useAuthStore();
const openTab = useTabNavigation('workspace');

const list = useRequest(() => apiClient.get<UserRow[]>('/users'));
const filter = ref<'all' | 'active' | 'inactive'>('all');
const search = ref('');
const page = ref(1);
const limit = ref(20);
/** Set by the user form after a successful save (router history state). */
const notice = ref<string | null>(typeof window.history.state?.notice === 'string' ? window.history.state.notice : null);

onMounted(() => {
  if (notice.value) window.history.replaceState({ ...window.history.state, notice: undefined }, '');
  list.run();
});
watch([filter, search], () => (page.value = 1));

const filterOptions: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'active', label: 'Aktif' },
  { id: 'inactive', label: 'Nonaktif' },
];

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase();
  return (list.data.value ?? []).filter((u) => {
    if (filter.value === 'active' && !u.isActive) return false;
    if (filter.value === 'inactive' && u.isActive) return false;
    return !term || u.fullName.toLowerCase().includes(term) || u.email.toLowerCase().includes(term);
  });
});
const pageRows = computed(() => filtered.value.slice((page.value - 1) * limit.value, page.value * limit.value));

const columns: DataTableColumn[] = [
  { key: 'fullName', label: 'Pengguna' },
  { key: 'memberships', label: 'Entitas dan peran' },
  { key: 'isActive', label: 'Status', width: '110px' },
  { key: 'lastLoginAt', label: 'Login terakhir', width: '180px' },
];

const canManage = computed(() => authStore.hasPermission('users.manage'));
const openNew = () => openTab('/admin/users/new', 'Pengguna Baru', 'mdi-account-plus-outline', 'user-new');
const roleNames = (roles: Array<{ name: string }>) => roles.map((r) => r.name).join(', ') || 'Tanpa peran';
const formatDate = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Pengguna" subtitle="Akun login, keanggotaan entitas, dan peran akses setiap pengguna.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" :loading="list.loading.value" @click="list.run()">Segarkan</v-btn>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="openNew">Pengguna Baru</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>

    <FilterToolbar v-model="filter" :options="filterOptions" class="mb-4">
      <template #append>
        <SearchField v-model="search" placeholder="Cari nama atau e-mail…" />
      </template>
    </FilterToolbar>

    <DataTable
      :columns="columns"
      :rows="pageRows"
      :loading="list.loading.value"
      :total="filtered.length"
      :page="page"
      :limit="limit"
      :clickable-rows="false"
      empty-icon="mdi-account-group-outline"
      :empty-title="search || filter !== 'all' ? 'Tidak ada pengguna yang cocok' : 'Belum ada pengguna'"
      :empty-description="search || filter !== 'all' ? 'Ubah kata kunci atau filter status.' : 'Tambahkan pengguna agar tim dapat masuk ke Nusa ERP.'"
      :empty-action-label="canManage && !search && filter === 'all' ? 'Pengguna Baru' : undefined"
      @empty-action="openNew"
      @update:page="page = $event"
      @update:limit="limit = $event"
    >
      <template #cell:fullName="{ item }">
        <div class="wp-strong">{{ item.fullName }}</div>
        <div class="wp-muted">{{ item.email }}</div>
      </template>
      <template #cell:memberships="{ item }">
        <div v-if="item.memberships.length === 0" class="wp-muted">Belum terdaftar di entitas mana pun</div>
        <div v-for="m in item.memberships" :key="m.id" class="membership">
          <span class="wp-code">{{ m.companyCode }}</span>
          <span v-if="m.isDefault" class="wp-muted">(utama)</span>
          <span class="roles">{{ roleNames(m.roles) }}</span>
        </div>
      </template>
      <template #cell:isActive="{ item }">
        <ErpStatusChip :status="item.isActive ? 'active' : 'inactive'" />
      </template>
      <template #cell:lastLoginAt="{ item }">
        <span class="wp-num">{{ item.lastLoginAt ? formatDate(item.lastLoginAt) : 'Belum pernah' }}</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.membership {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
}

.membership + .membership {
  margin-top: 2px;
}

.roles {
  color: var(--erp-text-secondary);
}
</style>
