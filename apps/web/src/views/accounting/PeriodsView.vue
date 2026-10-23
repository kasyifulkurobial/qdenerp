<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { AccountingPeriodDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import ToneChip from '@/components/common/ToneChip.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { formatDate } from '@/features/accounting/accounting.meta';

const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('accounting.periods.manage'));
const periods = useRequest(() => accountingApi.getPeriods());
onMounted(() => periods.run());

const STATUS = {
  OPEN: { label: 'Terbuka', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  LOCKED: { label: 'Terkunci', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
};

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Periode' },
  { key: 'range', label: 'Rentang', width: '240px' },
  { key: 'entryCount', label: 'Jurnal', width: '100px' },
  { key: 'status', label: 'Status', width: '120px' },
  { key: 'lockedAt', label: 'Dikunci', width: '220px' },
  { key: 'actions', label: '', width: '150px' },
];

// New period: defaults to the current month
const now = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
const name = ref(now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }));
const startDate = ref(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`);
const endDate = ref(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(lastDay)}`);
const saving = ref(false);
const error = ref<string | null>(null);

async function create() {
  error.value = null;
  if (name.value.trim().length < 2 || !startDate.value || !endDate.value || endDate.value < startDate.value) {
    error.value = 'Isi nama periode serta tanggal mulai dan akhir (akhir tidak boleh sebelum mulai).';
    return;
  }
  saving.value = true;
  try {
    periods.data.value = await accountingApi.createPeriod({ name: name.value.trim(), startDate: startDate.value, endDate: endDate.value });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membuat periode';
  } finally {
    saving.value = false;
  }
}

const target = ref<AccountingPeriodDto | null>(null);
const reason = ref('');
const busy = ref(false);
async function toggle() {
  const p = target.value;
  if (!p) return;
  if (p.status === 'LOCKED' && reason.value.trim().length < 5) return;
  busy.value = true;
  error.value = null;
  try {
    periods.data.value = p.status === 'OPEN' ? await accountingApi.lockPeriod(p.id) : await accountingApi.unlockPeriod(p.id, reason.value.trim());
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal mengubah status periode';
  } finally {
    busy.value = false;
    target.value = null;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Periode Akuntansi" subtitle="Periode terkunci menolak posting, pembalikan, pembayaran, dan pembatalan bertanggal di dalamnya, dari modul mana pun. Tanggal di luar periode yang didefinisikan tetap terbuka." />

    <v-alert v-if="error || periods.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error || periods.error.value }}</v-alert>

    <section v-if="canManage" class="wp-card mb-4" aria-label="Periode baru">
      <h2 class="wp-section-title">Periode baru</h2>
      <div class="wp-toolbar">
        <v-text-field v-model="name" label="Nama *" density="compact" variant="outlined" hide-details class="wp-grow" maxlength="60" />
        <v-text-field v-model="startDate" type="date" label="Mulai *" density="compact" variant="outlined" hide-details />
        <v-text-field v-model="endDate" type="date" label="Akhir *" density="compact" variant="outlined" hide-details />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :loading="saving" @click="create">Tambah periode</v-btn>
      </div>
    </section>

    <DataTable
      :columns="columns"
      :rows="periods.data.value ?? []"
      :loading="periods.loading.value"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-calendar-lock-outline"
      empty-title="Belum ada periode"
      empty-description="Buat periode (misalnya bulanan) agar bulan yang sudah ditutup dapat dikunci dari posting."
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:range="{ item }">{{ formatDate(item.startDate) }} – {{ formatDate(item.endDate) }}</template>
      <template #cell:entryCount="{ item }"><span class="wp-num">{{ item.entryCount }}</span></template>
      <template #cell:status="{ item }"><ToneChip :tone="STATUS[item.status as 'OPEN' | 'LOCKED']" /></template>
      <template #cell:lockedAt="{ item }"><span class="wp-muted">{{ item.lockedAt ? `${formatDate(item.lockedAt)}, ${item.lockedByName ?? ''}` : '—' }}</span></template>
      <template #cell:actions="{ item }">
        <v-btn
          v-if="canManage"
          size="small"
          :variant="item.status === 'OPEN' ? 'outlined' : 'text'"
          :color="item.status === 'OPEN' ? 'error' : 'primary'"
          class="text-none"
          :prepend-icon="item.status === 'OPEN' ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'"
          @click="target = item"
        >
          {{ item.status === 'OPEN' ? 'Kunci' : 'Buka kunci' }}
        </v-btn>
      </template>
    </DataTable>

    <ConfirmDialog
      :model-value="target !== null"
      :title="target?.status === 'OPEN' ? `Kunci ${target?.name}?` : `Buka kunci ${target?.name}?`"
      :message="target?.status === 'OPEN'
        ? 'Setelah dikunci, tidak ada dokumen atau jurnal yang dapat diposting, dibalik, atau dibatalkan dengan tanggal di periode ini.'
        : 'Membuka kunci memungkinkan perubahan pada periode yang mungkin sudah dilaporkan. Alasan dicatat di jejak audit.'"
      :confirm-text="target?.status === 'OPEN' ? 'Kunci periode' : 'Buka kunci'"
      :color="target?.status === 'OPEN' ? '#C65E5E' : undefined"
      :icon="target?.status === 'OPEN' ? 'mdi-lock-outline' : 'mdi-lock-open-variant-outline'"
      :loading="busy"
      @update:model-value="(v: boolean) => !v && (target = null)"
      @confirm="toggle"
    >
      <v-textarea v-if="target?.status === 'LOCKED'" v-model="reason" label="Alasan membuka kunci *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 5 ? 'Minimal 5 karakter' : ''" persistent-hint />
    </ConfirmDialog>
  </div>
</template>
