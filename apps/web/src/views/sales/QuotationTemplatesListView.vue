<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { salesApiService } from '@/features/sales/api/sales.service';
import type { QuotationTemplateDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';

function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}

const router = useRouter();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

const loading = ref(false);
const templates = ref<QuotationTemplateDto[]>([]);
const search = ref('');
const deleteDialogOpen = ref(false);
const templateToDelete = ref<QuotationTemplateDto | null>(null);
const isDeleting = ref(false);

const canManage = authStore.hasPermission('sales.manage') || authStore.hasPermission('sales.create');

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Template Name', sortable: true },
  { key: 'validityDays', label: 'Validity (Days)', width: '150px' },
  { key: 'linesCount', label: 'Lines Count', width: '130px' },
  { key: 'isActive', label: 'Status', width: '120px' },
  { key: 'updatedAt', label: 'Last Updated', width: '160px' },
  { key: 'actions', label: 'Actions', width: '120px', align: 'right' },
];

async function loadData() {
  loading.value = true;
  try {
    const data = await salesApiService.getQuotationTemplates();
    templates.value = data;
  } catch (err: any) {
    console.error('Failed to load quotation templates:', err);
  } finally {
    loading.value = false;
  }
}

const filteredTemplates = ref<QuotationTemplateDto[]>([]);

function updateFiltered() {
  if (!search.value.trim()) {
    filteredTemplates.value = templates.value;
  } else {
    const q = search.value.toLowerCase().trim();
    filteredTemplates.value = templates.value.filter((t) =>
      t.name.toLowerCase().includes(q) || (t.notes && t.notes.toLowerCase().includes(q)),
    );
  }
}

function handleSearch(val: string) {
  search.value = val;
  updateFiltered();
}

function navigateToNew() {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotation-template-new',
    title: 'New Quotation Template',
    icon: 'mdi-file-table-box-outline',
    path: '/sales/quotation-templates/new',
    closable: true,
  });
  router.push('/sales/quotation-templates/new');
}

function openDetail(item: QuotationTemplateDto) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'quotation-template-detail',
    recordId: item.id,
    title: item.name,
    icon: 'mdi-file-table-box-outline',
    path: `/sales/quotation-templates/${item.id}`,
    closable: true,
  });
  router.push(`/sales/quotation-templates/${item.id}`);
}

function confirmDelete(item: QuotationTemplateDto) {
  templateToDelete.value = item;
  deleteDialogOpen.value = true;
}

async function executeDelete() {
  if (!templateToDelete.value) return;
  isDeleting.value = true;
  try {
    await salesApiService.deleteQuotationTemplate(templateToDelete.value.id);
    deleteDialogOpen.value = false;
    templateToDelete.value = null;
    await loadData();
    updateFiltered();
  } catch (err: any) {
    console.error('Failed to delete template:', err);
  } finally {
    isDeleting.value = false;
  }
}

onMounted(async () => {
  await loadData();
  updateFiltered();
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Quotation Templates"
      subtitle="Standardized preset line structures, product packages, and default terms for faster sales quotation generation."
    >
      <template #actions>
        <v-btn
          v-if="canManage"
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-plus"
          @click="navigateToNew"
        >
          New Template
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar mb-4">
      <SearchField
        :model-value="search"
        placeholder="Search quotation templates..."
        @update:model-value="handleSearch"
      />
    </div>

    <DataTable
      :columns="columns"
      :rows="filteredTemplates"
      :loading="loading"
      row-clickable
      empty-icon="mdi-file-table-box-outline"
      empty-title="No quotation templates found"
      empty-description="Create quotation templates to standardize package offerings and accelerate sales drafting."
      @row-click="openDetail"
    >
      <template #cell:name="{ item }">
        <div class="d-flex align-center gap-2">
          <span class="font-weight-bold text-primary">{{ item.name }}</span>
        </div>
      </template>

      <template #cell:validityDays="{ item }">
        <span>{{ item.validityDays }} days</span>
      </template>

      <template #cell:linesCount="{ item }">
        <v-chip size="small" variant="tonal" color="primary">
          {{ item.linesCount ?? (item.lines ? item.lines.length : 0) }} lines
        </v-chip>
      </template>

      <template #cell:isActive="{ item }">
        <v-chip
          size="small"
          :color="item.isActive ? 'success' : 'grey'"
          variant="flat"
        >
          {{ item.isActive ? 'Active' : 'Archived' }}
        </v-chip>
      </template>

      <template #cell:updatedAt="{ item }">
        <span class="text-caption text-muted">{{ formatDate(item.updatedAt) }}</span>
      </template>

      <template #cell:actions="{ item }">
        <div class="d-flex justify-end gap-1">
          <v-tooltip text="Edit template" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                icon="mdi-pencil-outline"
                variant="text"
                size="small"
                color="primary"
                @click.stop="openDetail(item)"
              />
            </template>
          </v-tooltip>
          <v-tooltip v-if="canManage" text="Delete template" location="top">
            <template #activator="{ props: tip }">
              <v-btn
                v-bind="tip"
                icon="mdi-delete-outline"
                variant="text"
                size="small"
                color="error"
                @click.stop="confirmDelete(item)"
              />
            </template>
          </v-tooltip>
        </div>
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Quotation Template"
      :message="`Are you sure you want to delete template '${templateToDelete?.name}'? This action cannot be undone.`"
      confirm-text="Delete"
      confirm-color="error"
      icon="mdi-trash-can-outline"
      :loading="isDeleting"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.wp-page {
  width: 100%;
}
.wp-toolbar {
  display: flex;
  align-items: center;
}
.gap-1 {
  gap: 4px;
}
.gap-2 {
  gap: 8px;
}
</style>
