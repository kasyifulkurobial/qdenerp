<script setup lang="ts">
import { ref, watch } from 'vue';
import type { PosSessionDto, PosSessionStatus } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { SESSION_STATUS_META, formatDateTime, formatIdr } from '@/features/pos/pos.meta';

const nav = usePosNavigation();
const filter = ref<'all' | PosSessionStatus>('all');
const page = ref(1);
const limit = ref(20);
const list = useRequest(() => posApi.getSessions({ status: filter.value === 'all' ? undefined : filter.value, page: page.value, limit: limit.value }));
watch(filter, () => (page.value = 1));
watch([filter, page, limit], () => list.run(), { immediate: true });

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  ...(Object.keys(SESSION_STATUS_META) as PosSessionStatus[]).map((s) => ({ id: s, label: SESSION_STATUS_META[s].label })),
];
const columns: DataTableColumn[] = [
  { key: 'sessionNumber', label: 'Sesi', width: '190px' },
  { key: 'registerName', label: 'Kasir' },
  { key: 'openedByName', label: 'Dibuka oleh', width: '170px' },
  { key: 'openedAt', label: 'Dibuka', width: '170px' },
  { key: 'closedAt', label: 'Ditutup', width: '170px' },
  { key: 'cashDifference', label: 'Selisih kas', width: '140px' },
  { key: 'status', label: 'Status', width: '140px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Sesi Kasir" subtitle="Riwayat buka–tutup laci. Sesi yang sudah ditutup tidak dapat diubah; selisih kas tercatat dengan alasannya." />
    <FilterToolbar v-model="filter" :options="filters" class="mb-4" />
    <v-alert v-if="list.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ list.error.value }}</v-alert>
    <DataTable
      :columns="columns"
      :rows="list.data.value?.items ?? []"
      :loading="list.loading.value"
      :total="list.data.value?.total ?? 0"
      :page="page"
      :limit="limit"
      empty-icon="mdi-account-clock-outline"
      empty-title="Belum ada sesi"
      empty-description="Sesi dibuka dari layar kasir dengan mencatat kas awal di laci."
      @update:page="page = $event"
      @update:limit="limit = $event"
      @row-click="(row: PosSessionDto) => nav.openSession(row)"
    >
      <template #cell:sessionNumber="{ item }"><span class="wp-code">{{ item.sessionNumber }}</span></template>
      <template #cell:openedByName="{ item }"><span class="wp-muted">{{ item.openedByName ?? '—' }}</span></template>
      <template #cell:openedAt="{ item }">{{ formatDateTime(item.openedAt) }}</template>
      <template #cell:closedAt="{ item }">{{ formatDateTime(item.closedAt) }}</template>
      <template #cell:cashDifference="{ item }">
        <span class="wp-num" :class="{ 'wp-negative': Number(item.cashDifference) !== 0 }">{{ item.cashDifference === null ? '—' : formatIdr(item.cashDifference) }}</span>
      </template>
      <template #cell:status="{ item }"><ToneChip :tone="SESSION_STATUS_META[item.status as PosSessionStatus]" /></template>
    </DataTable>
  </div>
</template>
