<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { SalesTeamDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const router = useRouter();
const workspace = useWorkspaceStore();

const teams = ref<SalesTeamDto[]>([]);
const loading = ref(false);
const search = ref('');
const deleteDialogOpen = ref(false);
const teamToDelete = ref<SalesTeamDto | null>(null);

const columns = [
  { key: 'name', label: 'Sales Team', sortable: true },
  { key: 'leader', label: 'Team Leader' },
  { key: 'members', label: 'Members' },
  { key: 'target', label: 'Invoicing Target' },
  { key: 'status', label: 'Status' },
  { key: 'actions', label: 'Actions' },
];

const filteredTeams = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return teams.value;
  return teams.value.filter((t) => t.name.toLowerCase().includes(q) || (t.leaderName && t.leaderName.toLowerCase().includes(q)));
});

async function loadData() {
  loading.value = true;
  try {
    teams.value = await commercialApi.listSalesTeams(true);
  } finally {
    loading.value = false;
  }
}

function openNew() {
  workspace.openTab({
    moduleId: 'crm',
    viewId: 'sales-team-new',
    title: 'New Sales Team',
    icon: 'mdi-plus',
    path: '/crm/sales-teams/new',
  });
  router.push('/crm/sales-teams/new');
}

function openEdit(team: SalesTeamDto) {
  workspace.openTab({
    moduleId: 'crm',
    viewId: `sales-team-${team.id}`,
    title: team.name,
    icon: 'mdi-account-group',
    path: `/crm/sales-teams/${team.id}`,
  });
  router.push(`/crm/sales-teams/${team.id}`);
}

function confirmDelete(team: SalesTeamDto) {
  teamToDelete.value = team;
  deleteDialogOpen.value = true;
}

async function executeDelete() {
  if (!teamToDelete.value) return;
  try {
    await commercialApi.deleteSalesTeam(teamToDelete.value.id);
    deleteDialogOpen.value = false;
    teamToDelete.value = null;
    await loadData();
  } catch (err: any) {
    alert(err?.message || 'Failed to delete sales team');
  }
}

function formatTarget(target: string): string {
  const num = parseFloat(target) || 0;
  return `Rp ${num.toLocaleString('id-ID')}`;
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="Sales Teams" subtitle="Manage commercial teams, team leaders, targets, and members">
      <template #actions>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">
          New Sales Team
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search sales teams or leaders..." />
    </div>

    <DataTable :columns="columns" :rows="filteredTeams" :loading="loading">
      <template #cell:name="{ item }">
        <a href="#" class="wp-link font-weight-medium" @click.prevent="openEdit(item)">
          {{ item.name }}
        </a>
      </template>
      <template #cell:leader="{ item }">
        <span>{{ item.leaderName || '—' }}</span>
      </template>
      <template #cell:members="{ item }">
        <span class="text-caption">{{ item.memberCount || 0 }} members</span>
      </template>
      <template #cell:target="{ item }">
        <span class="wp-num">{{ formatTarget(item.invoicingTarget) }}</span>
      </template>
      <template #cell:status="{ item }">
        <ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'INACTIVE'" />
      </template>
      <template #cell:actions="{ item }">
        <v-btn icon="mdi-pencil" size="small" variant="text" title="Edit sales team" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" title="Delete sales team" @click="confirmDelete(item)" />
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Sales Team"
      :message="`Are you sure you want to delete sales team '${teamToDelete?.name}'?`"
      confirm-text="Delete"
      confirm-tone="danger"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
}
.wp-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
.wp-link {
  color: var(--erp-link);
  text-decoration: none;
}
.wp-link:hover {
  text-decoration: underline;
}
</style>
