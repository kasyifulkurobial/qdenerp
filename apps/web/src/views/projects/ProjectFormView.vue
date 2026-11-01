<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CompanyUserDto, ContactListItemDto, ProjectDetailDto, ProjectStatus } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { projectsApi } from '@/features/projects/projects.service';
import { PROJECT_STATUS } from '@/features/projects/projects.meta';
import { salesApiService } from '@/features/sales/api/sales.service';

const route = useRoute();
const router = useRouter();
const registry = useModuleRegistryStore();
const open = useTabNavigation('service-projects');
const tabBack = useTabBack();
const id = computed(() => route.params.id as string | undefined);
const existing = ref<ProjectDetailDto | null>(null);
const customers = ref<ContactListItemDto[]>([]);
const users = ref<CompanyUserDto[]>([]);
const salesOrders = ref<Array<{ id: string; documentNumber: string; customerId: string }>>([]);

const customerId = ref<string | null>(null);
const title = ref('');
const description = ref('');
const status = ref<ProjectStatus>('DRAFT');
const startDate = ref('');
const dueDate = ref('');
const ownerId = ref<string | null>(null);
const salesOrderId = ref<string | null>(null);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const [c, u] = await Promise.all([contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }), projectsApi.getUsers()]);
    customers.value = c.data;
    users.value = u;
    // Optional Sales link: only when Sales is installed
    if (registry.isModuleInstalled('sales')) {
      const [q, o] = await Promise.all([salesApiService.getQuotations({ limit: 100 }).catch(() => null), salesApiService.getOrders({ limit: 100 }).catch(() => null)]);
      salesOrders.value = [...(q?.data ?? []), ...(o?.data ?? [])].map((x) => ({ id: x.id, documentNumber: x.documentNumber, customerId: x.customerId }));
    }
    if (id.value) {
      const p = await projectsApi.getProject(id.value);
      existing.value = p;
      customerId.value = p.customerId;
      title.value = p.title;
      description.value = p.description ?? '';
      status.value = p.status;
      startDate.value = p.startDate ?? '';
      dueDate.value = p.dueDate ?? '';
      ownerId.value = p.ownerId;
      salesOrderId.value = p.salesOrderId;
      if (p.salesOrderId && !salesOrders.value.some((s) => s.id === p.salesOrderId)) salesOrders.value.push({ id: p.salesOrderId, documentNumber: p.salesOrderNumber ?? '', customerId: p.customerId });
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The form data could not be loaded';
  } finally {
    loading.value = false;
  }
});

const soOptions = computed(() => salesOrders.value.filter((s) => s.customerId === customerId.value).map((s) => ({ value: s.id, title: s.documentNumber })));

async function save() {
  error.value = null;
  if (!customerId.value || title.value.trim().length < 3) {
    error.value = 'Select a customer and enter a title (at least 3 characters)';
    return;
  }
  saving.value = true;
  const payload = {
    customerId: customerId.value,
    title: title.value.trim(),
    description: description.value.trim() || null,
    status: status.value,
    startDate: startDate.value || null,
    dueDate: dueDate.value || null,
    ownerId: ownerId.value,
    salesOrderId: salesOrderId.value,
    version: existing.value?.version,
  };
  try {
    const p = existing.value ? await projectsApi.updateProject(existing.value.id, payload) : await projectsApi.createProject(payload);
    open(`/projects/${p.id}`, p.title, 'mdi-briefcase-outline', 'project', p.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The project could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.number}` : 'New project'" subtitle="The responsible person must be a user of this company. A linked sales order must belong to the same customer.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => (existing ? open(`/projects/${existing.id}`, existing.title, 'mdi-briefcase-outline', 'project', existing.id) : router.push('/projects')))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-autocomplete v-model="customerId" :items="customers.map((c) => ({ value: c.id, title: c.name }))" label="Customer *" density="comfortable" variant="outlined" @update:model-value="salesOrderId = null" />
          <v-text-field v-model="title" label="Title *" density="comfortable" variant="outlined" maxlength="200" />
          <v-select v-model="status" :items="(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((s) => ({ value: s, title: PROJECT_STATUS[s].label }))" label="Status" density="comfortable" variant="outlined" />
          <v-select v-model="ownerId" :items="users.map((u) => ({ value: u.id, title: u.fullName }))" label="Responsible" clearable density="comfortable" variant="outlined" />
          <AppDatePicker v-model="startDate" label="Start date" />
          <AppDatePicker v-model="dueDate" label="Due date" />
          <v-select v-if="registry.isModuleInstalled('sales')" v-model="salesOrderId" :items="soOptions" label="Linked sales order" clearable no-data-text="No orders for this customer" density="comfortable" variant="outlined" />
        </div>
        <v-textarea v-model="description" label="Description" rows="3" auto-grow density="comfortable" variant="outlined" maxlength="5000" />
      </section>
    </template>
  </div>
</template>
