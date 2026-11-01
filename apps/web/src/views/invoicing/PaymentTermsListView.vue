<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { PaymentTermDto } from '@nusa-erp/core-manifest';
import { paymentTermsApi } from '@/features/invoicing/payment-terms.api';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const router = useRouter();
const workspace = useWorkspaceStore();

const terms = ref<PaymentTermDto[]>([]);
const loading = ref(false);
const search = ref('');
const deleteDialogOpen = ref(false);
const termToDelete = ref<PaymentTermDto | null>(null);

const columns = [
  { key: 'name', label: 'Term Name', sortable: true },
  { key: 'lines', label: 'Due Terms / Installments' },
  { key: 'note', label: 'Description / Note' },
  { key: 'sequence', label: 'Sequence', sortable: true },
  { key: 'status', label: 'Status' },
  { key: 'actions', label: 'Actions' },
];

const filteredTerms = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return terms.value;
  return terms.value.filter((t) => t.name.toLowerCase().includes(q) || (t.note && t.note.toLowerCase().includes(q)));
});

async function loadData() {
  loading.value = true;
  try {
    terms.value = await paymentTermsApi.list(true);
  } finally {
    loading.value = false;
  }
}

function openNew() {
  workspace.openTab({
    moduleId: 'invoicing',
    viewId: 'payment-term-new',
    title: 'New Payment Term',
    icon: 'mdi-plus',
    path: '/invoicing/payment-terms/new',
  });
  router.push('/invoicing/payment-terms/new');
}

function openEdit(term: PaymentTermDto) {
  workspace.openTab({
    moduleId: 'invoicing',
    viewId: `payment-term-${term.id}`,
    title: term.name,
    icon: 'mdi-calendar-clock',
    path: `/invoicing/payment-terms/${term.id}`,
  });
  router.push(`/invoicing/payment-terms/${term.id}`);
}

function confirmDelete(term: PaymentTermDto) {
  termToDelete.value = term;
  deleteDialogOpen.value = true;
}

async function executeDelete() {
  if (!termToDelete.value) return;
  try {
    await paymentTermsApi.delete(termToDelete.value.id);
    deleteDialogOpen.value = false;
    termToDelete.value = null;
    await loadData();
  } catch (err: any) {
    alert(err?.message || 'Failed to delete payment term');
  }
}

function formatLinesSummary(term: PaymentTermDto): string {
  if (!term.lines?.length) return 'Immediate';
  return term.lines
    .map((l) => {
      const type = l.valueType === 'PERCENT' ? `${parseFloat(l.value)}%` : l.valueType === 'FIXED' ? `Fixed ${l.value}` : 'Balance';
      const days = l.days === 0 ? 'Immediate' : `${l.days} days`;
      const eom = l.endOfMonth ? ' (End of Month)' : '';
      return `${type} in ${days}${eom}`;
    })
    .join(' → ');
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="Payment Terms" subtitle="Configured installment schedules, due dates, and commercial credit terms">
      <template #actions>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNew">
          New Payment Term
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search payment terms..." />
    </div>

    <DataTable :columns="columns" :rows="filteredTerms" :loading="loading">
      <template #cell:name="{ item }">
        <a href="#" class="wp-link font-weight-medium" @click.prevent="openEdit(item)">
          {{ item.name }}
        </a>
      </template>
      <template #cell:lines="{ item }">
        <span class="text-caption">{{ formatLinesSummary(item) }}</span>
      </template>
      <template #cell:note="{ item }">
        <span class="text-muted text-caption">{{ item.note || '—' }}</span>
      </template>
      <template #cell:sequence="{ item }">
        <span class="wp-num">{{ item.sequence }}</span>
      </template>
      <template #cell:status="{ item }">
        <ErpStatusChip :status="item.isActive ? 'ACTIVE' : 'INACTIVE'" />
      </template>
      <template #cell:actions="{ item }">
        <v-btn icon="mdi-pencil" size="small" variant="text" title="Edit payment term" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" title="Delete payment term" @click="confirmDelete(item)" />
      </template>
    </DataTable>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Payment Term"
      :message="`Are you sure you want to delete payment term '${termToDelete?.name}'?`"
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
