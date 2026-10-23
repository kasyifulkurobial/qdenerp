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
    { label: 'Penjualan bersih hari ini', value: formatIdr(d.todayNetSales), hint: 'Transaksi selesai, sebelum retur', path: auth.hasPermission('pos.reports.read') ? '/pos/reporting' : '/pos/orders' },
    { label: 'Transaksi hari ini', value: String(d.todayOrders), hint: 'Selesai atau diretur', path: '/pos/orders' },
    { label: 'Sesi kasir aktif', value: String(d.openSessions), hint: 'Dibuka atau sedang ditutup', path: '/pos/sessions' },
    { label: 'Menunggu verifikasi', value: String(d.pendingVerifications), hint: 'Transfer/QRIS belum dikonfirmasi', path: '/pos/orders?status=DRAFT', alert: d.pendingVerifications > 0 },
  ];
});

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Kasir' },
  { key: 'warehouseName', label: 'Gudang / lokasi', width: '240px' },
  { key: 'cashJournalCode', label: 'Jurnal kas', width: '110px' },
  { key: 'session', label: 'Sesi', width: '260px' },
  { key: 'action', label: '', width: '150px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Ringkasan POS" subtitle="Penjualan kasir hari ini (WIB). Angka penjualan bukan dana yang sudah mengendap di bank.">
      <template #actions>
        <v-btn v-if="auth.hasPermission('pos.sell')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-register" @click="router.push('/pos/register')">Buka Kasir</v-btn>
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

    <h2 class="wp-section-title">Kasir aktif</h2>
    <DataTable
      :columns="columns"
      :rows="overview.data.value?.registers ?? []"
      :loading="overview.loading.value"
      hide-pagination
      :clickable-rows="auth.hasPermission('pos.sell')"
      empty-icon="mdi-cash-register"
      empty-title="Belum ada kasir"
      empty-description="Buat kasir di Konfigurasi POS: pilih gudang, lokasi stok, dan jurnal kas laci."
      @row-click="(r: PosRegisterDto) => nav.enterRegister(r.id)"
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span> <span class="wp-muted">{{ item.code }}</span></template>
      <template #cell:warehouseName="{ item }">{{ item.warehouseName }} <span class="wp-muted">· {{ item.stockLocationCode }}</span></template>
      <template #cell:session="{ item }">
        <template v-if="item.activeSession">
          <ToneChip :tone="SESSION_STATUS_META[item.activeSession.status as 'OPEN' | 'CLOSING']" />
          <span class="wp-muted"> {{ item.activeSession.openedByName }}</span>
        </template>
        <span v-else class="wp-muted">Belum dibuka</span>
      </template>
      <template #cell:action="{ item }">
        <v-btn v-if="auth.hasPermission('pos.sell')" size="small" variant="outlined" color="primary" class="text-none" @click.stop="nav.enterRegister(item.id)">
          {{ item.activeSession ? 'Lanjutkan' : 'Buka sesi' }}
        </v-btn>
      </template>
    </DataTable>
  </div>
</template>
