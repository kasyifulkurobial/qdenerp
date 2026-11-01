<script setup lang="ts">
// avoid-ai-design-ignore-file: K7 — (focus-visible: Vuetify controls, .wp-stat/.link in styles/workspace-pages.css, global rule in tokens.css)
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import type { PosRegisterDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { SESSION_STATUS_META, formatIdr } from '@/features/pos/pos.meta';

const router = useRouter();
const auth = useAuthStore();
const nav = usePosNavigation();
const overview = useRequest(() => posApi.getOverview());
onMounted(() => overview.run());

const tiles = computed(() => {
  const d = overview.data.value;
  if (!d) return [];
  return [
    { label: 'Net sales today', value: formatIdr(d.todayNetSales), hint: 'Completed orders, before refunds', path: auth.hasPermission('pos.reports.read') ? '/pos/reporting' : '/pos/orders' },
    { label: 'Orders today', value: String(d.todayOrders), hint: 'Completed or refunded', path: '/pos/orders' },
    { label: 'Active sessions', value: String(d.openSessions), hint: 'Open or closing', path: '/pos/sessions' },
    { label: 'Awaiting confirmation', value: String(d.pendingVerifications), hint: 'Bank transfer/QRIS not confirmed yet', path: '/pos/orders?status=DRAFT', alert: d.pendingVerifications > 0 },
  ];
});

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Register' },
  { key: 'warehouseName', label: 'Warehouse / location', width: '240px' },
  { key: 'cashJournalCode', label: 'Cash journal', width: '110px' },
  { key: 'session', label: 'Session', width: '260px' },
  { key: 'action', label: '', width: '150px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Overview" subtitle="Register sales today (WIB). Sales figures are not money that has settled in the bank.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('pos.sell')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-register" @click="router.push('/pos/register')">Open register</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="overview.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ overview.error.value }}</v-alert>

    <div class="wp-stat-strip mb-6" :aria-busy="overview.loading.value">
      <template v-if="overview.loading.value && !overview.data.value">
        <div v-for="n in 4" :key="n" class="wp-stat" />
      </template>
      <button v-for="tile in tiles" :key="tile.label" type="button" class="wp-stat" @click="router.push(tile.path)">
        <span class="wp-stat-value" :class="{ alert: tile.alert }">{{ tile.value }}</span>
        <span class="wp-stat-label">{{ tile.label }}</span>
        <span class="wp-stat-hint">{{ tile.hint }}</span>
      </button>
    </div>

    <h2 class="wp-section-title">Registers</h2>
    <DataTable
      :columns="columns"
      :rows="overview.data.value?.registers ?? []"
      :loading="overview.loading.value"
      hide-pagination
      :clickable-rows="auth.hasPermission('pos.sell')"
      empty-icon="mdi-cash-register"
      empty-title="No registers yet"
      empty-description="Create a register in POS Configuration: choose the warehouse, stock location and drawer cash journal."
      @row-click="(r: PosRegisterDto) => nav.enterRegister(r.id)"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span> <span class="wp-muted">{{ item.code }}</span></template>
      <template #cell:warehouseName="{ item }">{{ item.warehouseName }} <span class="wp-muted">· {{ item.stockLocationCode }}</span></template>
      <template #cell:session="{ item }">
        <template v-if="item.activeSession">
          <ToneChip :tone="SESSION_STATUS_META[item.activeSession.status as 'OPEN' | 'CLOSING']" />
          <span class="wp-muted"> {{ item.activeSession.openedByName }}</span>
        </template>
        <span v-else class="wp-muted">Not opened</span>
      </template>
      <template #cell:action="{ item }">
        <v-btn v-if="auth.hasPermission('pos.sell')" size="small" variant="outlined" color="primary" class="text-none" @click.stop="nav.enterRegister(item.id)">
          {{ item.activeSession ? 'Continue' : 'Open session' }}
        </v-btn>
      </template>
    </DataTable>
  </div>
</template>
