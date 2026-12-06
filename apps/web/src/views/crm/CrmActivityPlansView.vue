<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { crmApiService, type CrmActivityPlan } from '@/features/crm/api/crm.service';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

/** Activity plans (Odoo: mail.activity.plan): a named sequence of follow-up activities launched on a lead or opportunity. */
const authStore = useAuthStore();
const open = useTabNavigation('crm');
const canManage = computed(() => authStore.hasPermission('crm.manage'));

const plans = ref<CrmActivityPlan[]>([]);
const loading = ref(false);
const search = ref('');
const error = ref<string | null>(null);

const deleteOpen = ref(false);
const toDelete = ref<CrmActivityPlan | null>(null);
const deleting = ref(false);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Activity plan' },
  { key: 'steps', label: 'Activities', width: '140px' },
  { key: 'status', label: 'Status', width: '140px' },
];

const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? plans.value.filter((p) => p.name.toLowerCase().includes(q)) : plans.value;
});

async function load() {
  loading.value = true;
  error.value = null;
  try {
    plans.value = (await crmApiService.listActivityPlans({ limit: 100 })).data;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load activity plans.';
  } finally {
    loading.value = false;
  }
}

function openNew() {
  open('/crm/activity-plans/new', 'New activity plan', 'mdi-plus-box-outline', 'crm-activity-plan-new');
}

function openEdit(plan: CrmActivityPlan) {
  if (!canManage.value) return;
  open(`/crm/activity-plans/${plan.id}/edit`, `Edit ${plan.name}`, 'mdi-pencil-outline', 'crm-activity-plan-edit', plan.id);
}

function askDelete(plan: CrmActivityPlan) {
  toDelete.value = plan;
  deleteOpen.value = true;
}

async function confirmDelete() {
  if (!toDelete.value) return;
  deleting.value = true;
  try {
    await crmApiService.deleteActivityPlan(toDelete.value.id);
    deleteOpen.value = false;
    toDelete.value = null;
    await load();
  } catch (e) {
    deleteOpen.value = false;
    error.value = e instanceof Error ? e.message : 'Could not delete the activity plan.';
  } finally {
    deleting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="wp-page plans-page">
    <PageHeader title="Activity Plans" subtitle="Ready-made sequences of follow-up activities that can be launched on a lead or opportunity.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">New activity plan</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <div class="plans-toolbar">
      <SearchField v-model="search" placeholder="Search activity plans..." />
    </div>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="loading"
      :total="rows.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-clipboard-list-outline"
      empty-title="No activity plans yet"
      empty-description="Create a plan such as 'Follow up after demo' to schedule several activities in one click."
      :empty-action-label="canManage ? 'New activity plan' : undefined"
      @empty-action="openNew"
      @row-click="openEdit"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:steps="{ item }"><span class="wp-num">{{ item.templates.length }}</span></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'INACTIVE'" /></template>
      <template v-if="canManage" #actions="{ item }">
        <v-btn icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit activity plan" title="Edit activity plan" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" aria-label="Delete activity plan" title="Delete activity plan" @click="askDelete(item)" />
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="deleteOpen"
      title="Delete activity plan?"
      :message="`The activity plan '${toDelete?.name}' and its activity templates will be removed.`"
      confirm-text="Delete"
      color="error"
      :loading="deleting"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.plans-page {
  padding: 16px 24px;
}
.plans-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
</style>
