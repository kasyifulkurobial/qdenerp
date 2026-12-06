<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { crmApiService, type CrmRecurringPlan } from '@/features/crm/api/crm.service';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

/** Recurring plans (Odoo: crm.recurring.plan): the billing periods offered for an opportunity's recurring revenue. */
const authStore = useAuthStore();
const canManage = computed(() => authStore.hasPermission('crm.manage'));

const plans = ref<CrmRecurringPlan[]>([]);
const loading = ref(false);
const search = ref('');
const loadError = ref<string | null>(null);

const dialogOpen = ref(false);
const editId = ref<string | null>(null);
const form = ref({ name: '', numberOfMonths: 1, sequence: 10, isActive: true });
const formError = ref<string | null>(null);
const saving = ref(false);

const deleteOpen = ref(false);
const toDelete = ref<CrmRecurringPlan | null>(null);
const deleting = ref(false);

const columns: DataTableColumn[] = [
  { key: 'sequence', label: 'Sequence', width: '110px' },
  { key: 'name', label: 'Recurring plan' },
  { key: 'numberOfMonths', label: 'Number of months', width: '180px' },
  { key: 'status', label: 'Status', width: '140px' },
];

const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  const list = q ? plans.value.filter((p) => p.name.toLowerCase().includes(q)) : plans.value;
  return [...list].sort((a, b) => a.sequence - b.sequence);
});

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const res = await crmApiService.listRecurringPlans({ limit: 100 });
    plans.value = res.data;
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Could not load recurring plans.';
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  editId.value = null;
  form.value = { name: '', numberOfMonths: 1, sequence: (plans.value.reduce((m, p) => Math.max(m, p.sequence), 0) || 0) + 10, isActive: true };
  formError.value = null;
  dialogOpen.value = true;
}

function openEdit(plan: CrmRecurringPlan) {
  if (!canManage.value) return;
  editId.value = plan.id;
  form.value = { name: plan.name, numberOfMonths: plan.numberOfMonths, sequence: plan.sequence, isActive: plan.isActive };
  formError.value = null;
  dialogOpen.value = true;
}

async function save() {
  const months = Math.floor(Number(form.value.numberOfMonths));
  if (!form.value.name.trim()) return void (formError.value = 'Enter the plan name');
  if (!Number.isFinite(months) || months < 1) return void (formError.value = 'The number of months must be at least 1');
  saving.value = true;
  formError.value = null;
  const payload = {
    name: form.value.name.trim(),
    numberOfMonths: months,
    sequence: Math.floor(Number(form.value.sequence) || 0),
    isActive: form.value.isActive,
  };
  try {
    if (editId.value) await crmApiService.updateRecurringPlan(editId.value, payload);
    else await crmApiService.createRecurringPlan(payload);
    dialogOpen.value = false;
    await load();
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Could not save the recurring plan.';
  } finally {
    saving.value = false;
  }
}

function askDelete(plan: CrmRecurringPlan) {
  toDelete.value = plan;
  deleteOpen.value = true;
}

async function confirmDelete() {
  if (!toDelete.value) return;
  deleting.value = true;
  try {
    await crmApiService.deleteRecurringPlan(toDelete.value.id);
    deleteOpen.value = false;
    toDelete.value = null;
    await load();
  } catch (e) {
    deleteOpen.value = false;
    loadError.value = e instanceof Error ? e.message : 'Could not delete the recurring plan.';
  } finally {
    deleting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="Recurring Plans" subtitle="Billing periods an opportunity's recurring revenue can be expressed in.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">New recurring plan</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="loadError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="loadError = null">
      {{ loadError }}
    </v-alert>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search recurring plans..." />
    </div>

    <DataTable
      :columns="columns"
      :rows="rows"
      :loading="loading"
      :total="rows.length"
      hide-pagination
      :clickable-rows="canManage"
      empty-icon="mdi-calendar-sync-outline"
      empty-title="No recurring plans yet"
      empty-description="Add plans such as Monthly or Yearly to quantify recurring revenue on opportunities."
      :empty-action-label="canManage ? 'New recurring plan' : undefined"
      @empty-action="openCreate"
      @row-click="openEdit"
    >
      <template #cell:sequence="{ item }"><span class="wp-num">{{ item.sequence }}</span></template>
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:numberOfMonths="{ item }"><span class="wp-num">{{ item.numberOfMonths }}</span></template>
      <template #cell:status="{ item }"><ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'INACTIVE'" /></template>
      <template v-if="canManage" #actions="{ item }">
        <v-btn icon="mdi-pencil-outline" size="small" variant="text" aria-label="Edit recurring plan" title="Edit recurring plan" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" aria-label="Delete recurring plan" title="Delete recurring plan" @click="askDelete(item)" />
      </template>
    </DataTable>

    <v-dialog v-model="dialogOpen" max-width="440">
      <v-card class="pa-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">{{ editId ? 'Edit recurring plan' : 'New recurring plan' }}</h3>
        <v-alert v-if="formError" type="error" variant="tonal" density="compact" class="mb-3" closable @click:close="formError = null">{{ formError }}</v-alert>
        <form @submit.prevent="save">
          <v-text-field v-model="form.name" label="Recurring plan *" placeholder="e.g. Monthly, Quarterly, Yearly" maxlength="80" variant="outlined" density="compact" class="mb-3" autofocus />
          <v-text-field v-model.number="form.numberOfMonths" label="Number of months *" type="number" min="1" variant="outlined" density="compact" class="mb-3" />
          <v-text-field v-model.number="form.sequence" label="Sequence" type="number" variant="outlined" density="compact" class="mb-3" />
          <v-switch v-model="form.isActive" label="Active" color="primary" density="compact" hide-details class="mb-3" />
          <div class="d-flex justify-end gap-2">
            <v-btn variant="outlined" :disabled="saving" @click="dialogOpen = false">Cancel</v-btn>
            <v-btn color="primary" variant="flat" type="submit" :loading="saving">Save</v-btn>
          </div>
        </form>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="deleteOpen"
      title="Delete recurring plan?"
      :message="`The recurring plan '${toDelete?.name}' will be removed. Plans in use cannot be deleted; deactivate them instead.`"
      confirm-text="Delete"
      color="error"
      :loading="deleting"
      @confirm="confirmDelete"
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
</style>
