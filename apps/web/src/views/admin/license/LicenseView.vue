<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import FilterToolbar, { type FilterOption } from '@/components/fragments/FilterToolbar.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { licensingApi } from '@/features/licensing/licensing.service';
import { HISTORY_ACTION, LICENSE_STATE, warningType } from '@/features/licensing/licensing.meta';
import { formatDateTime } from '@/features/pos/pos.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const registry = useModuleRegistryStore();
const open = useTabNavigation('workspace');

const status = useRequest(() => licensingApi.getStatus());
const usage = useRequest(() => licensingApi.getUsage());
const history = useRequest((page: number, pageSize: number, action?: string) => licensingApi.getHistory(page, pageSize, action));

const page = ref(1);
const pageSize = ref(10);
const action = ref('all');
const loadHistory = () => history.run(page.value, pageSize.value, action.value === 'all' ? undefined : action.value);

onMounted(() => {
  status.run();
  usage.run();
  loadHistory();
  if (registry.catalog.length === 0 && auth.hasPermission('modules.read')) registry.fetchCatalog();
});

const s = computed(() => status.data.value);
const lic = computed(() => s.value?.license ?? null);
const canManage = computed(() => auth.hasPermission('licensing.manage'));

/** Modules this deployment may use now: every community module plus entitled enterprise modules. */
const accessibleModules = computed(() => registry.catalog.filter((m) => m.isEntitled).map((m) => m.name));

const filters: FilterOption[] = [
  { id: 'all', label: 'Semua' },
  { id: 'LICENSE_ACTIVATED', label: 'Aktivasi' },
  { id: 'LICENSE_RENEWED', label: 'Perpanjangan' },
  { id: 'LICENSE_REPLACED', label: 'Penggantian' },
  { id: 'LICENSE_ACTIVATION_REJECTED', label: 'Ditolak' },
];
const historyColumns: DataTableColumn[] = [
  { key: 'timestamp', label: 'Waktu', width: '180px' },
  { key: 'action', label: 'Kejadian', width: '140px' },
  { key: 'summary', label: 'Keterangan' },
  { key: 'actorName', label: 'Oleh', width: '200px' },
];

const copied = ref(false);
async function copyDeploymentId() {
  if (!s.value) return;
  try {
    await navigator.clipboard.writeText(s.value.deploymentId);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    copied.value = false;
  }
}

const openActivation = () => open('/admin/license/activate', 'Aktivasi Lisensi', 'mdi-key-outline', 'license-activate');

function daysText(days: number | null): string {
  if (days === null) return '';
  if (days > 0) return `${days} hari lagi`;
  if (days === 0) return 'berakhir hari ini';
  return `berakhir ${-days} hari lalu`;
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Lisensi" subtitle="Edisi dan lisensi instalasi ini. Lisensi diverifikasi oleh server secara offline, tanpa koneksi internet.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-key-outline" @click="openActivation">
          {{ lic ? 'Perbarui Lisensi' : 'Aktifkan Lisensi Enterprise' }}
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="status.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ status.error.value }}</v-alert>
    <v-skeleton-loader v-if="status.loading.value && !s" type="article" class="mb-4" />

    <template v-if="s">
      <div v-if="s.warnings.length" class="d-flex flex-column ga-2 mb-4">
        <v-alert v-for="w in s.warnings" :key="w.code + w.message" :type="warningType(w.code)" variant="tonal" density="compact">{{ w.message }}</v-alert>
      </div>

      <section class="wp-card mb-4" aria-labelledby="edition-title">
        <div class="edition-head">
          <h2 id="edition-title" class="edition-name">{{ s.edition === 'ENTERPRISE' ? 'Enterprise Edition' : 'Community Edition' }}</h2>
          <ToneChip :tone="LICENSE_STATE[s.state]" />
        </div>
        <p v-if="!lic" class="wp-hint mb-4">
          Belum ada lisensi Enterprise yang terpasang. Seluruh modul Community dapat digunakan tanpa batas jumlah pengguna atau perusahaan.
        </p>
        <dl class="wp-facts">
          <template v-if="lic">
            <div><dt>Organisasi</dt><dd>{{ lic.licensedOrganization }}</dd></div>
            <div><dt>ID lisensi</dt><dd class="mono">{{ lic.licenseId }}</dd></div>
            <div><dt>Berlaku sejak</dt><dd>{{ formatDate(lic.validFrom) }}</dd></div>
            <div>
              <dt>Berakhir</dt>
              <dd>{{ formatDate(lic.expiresAt) }} <span class="wp-muted">({{ daysText(s.daysRemaining) }})</span></dd>
            </div>
            <div>
              <dt>Masa tenggang</dt>
              <dd>{{ lic.gracePeriodDays ? `${lic.gracePeriodDays} hari, hingga ${formatDate(lic.graceEndsAt)}` : 'Tidak ada' }}</dd>
            </div>
            <div><dt>Diaktifkan</dt><dd>{{ formatDateTime(lic.activatedAt) }}<span v-if="lic.activatedBy" class="wp-muted"> oleh {{ lic.activatedBy }}</span></dd></div>
          </template>
          <div class="deployment">
            <dt>Deployment ID</dt>
            <dd class="d-flex align-center ga-1">
              <span class="mono">{{ s.deploymentId }}</span>
              <v-btn size="x-small" variant="text" :icon="copied ? 'mdi-check' : 'mdi-content-copy'" :aria-label="copied ? 'Disalin' : 'Salin Deployment ID'" @click="copyDeploymentId" />
            </dd>
          </div>
          <div v-if="lic"><dt>Kunci penanda tangan</dt><dd class="mono">{{ lic.keyId }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4" aria-labelledby="entitlements-title">
        <h2 id="entitlements-title" class="wp-section-title">Hak Enterprise</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Hak</th>
                <th>Kode</th>
                <th>Lisensi</th>
                <th>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in s.enterpriseModules" :key="m.id">
                <td class="wp-strong">Modul {{ m.name }}</td>
                <td class="mono">{{ m.id }}</td>
                <td><span :class="m.entitled ? 'wp-ok' : 'wp-muted'">{{ m.entitled ? 'Termasuk' : 'Tidak termasuk' }}</span></td>
                <td class="wp-muted">{{ m.installed ? 'Terpasang' : 'Belum dipasang' }}{{ m.installed && !m.entitled ? ', data tetap tersimpan' : '' }}</td>
              </tr>
              <tr v-for="f in s.enterpriseFeatures" :key="f.key">
                <td class="wp-strong">Fitur {{ f.name }}</td>
                <td class="mono">{{ f.key }}</td>
                <td><span :class="f.entitled ? 'wp-ok' : 'wp-muted'">{{ f.entitled ? 'Termasuk' : 'Tidak termasuk' }}</span></td>
                <td class="wp-muted">{{ f.description }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="accessibleModules.length" class="wp-hint mt-3">Modul yang dapat digunakan saat ini: {{ accessibleModules.join(', ') }}.</p>
      </section>

      <section class="wp-card mb-4" aria-labelledby="usage-title">
        <h2 id="usage-title" class="wp-section-title">Batas Penggunaan</h2>
        <v-alert v-if="usage.error.value" type="error" variant="tonal" density="compact" class="mb-3">{{ usage.error.value }}</v-alert>
        <div v-if="usage.data.value" class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Sumber daya</th>
                <th class="wp-num">Digunakan</th>
                <th class="wp-num">Batas</th>
                <th class="wp-num">Sisa</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in usage.data.value.items" :key="u.key">
                <td class="wp-strong">{{ u.label }}</td>
                <td class="wp-num" :class="{ 'wp-negative': u.overLimit }">{{ u.used }}</td>
                <td class="wp-num">{{ u.limit ?? 'Tanpa batas' }}</td>
                <td class="wp-num">{{ u.remaining ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="wp-hint mt-3">
          {{ usage.data.value?.limitsApply
            ? 'Dihitung untuk seluruh instalasi. Pengguna dan perusahaan nonaktif tidak dihitung. Jika batas tercapai, data yang ada tetap dapat digunakan; hanya penambahan atau pengaktifan kembali yang ditolak.'
            : 'Edisi Community tidak membatasi jumlah pengguna dan perusahaan.' }}
        </p>
      </section>

      <section class="wp-card" aria-labelledby="history-title">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-3">
          <h2 id="history-title" class="wp-section-title mb-0">Riwayat Lisensi</h2>
          <FilterToolbar v-model="action" :options="filters" @change="page = 1; loadHistory()" />
        </div>
        <v-alert v-if="history.error.value" type="error" variant="tonal" density="compact" class="mb-3">{{ history.error.value }}</v-alert>
        <DataTable
          :columns="historyColumns"
          :rows="history.data.value?.items ?? []"
          :loading="history.loading.value"
          :total="history.data.value?.total ?? 0"
          :page="page"
          :limit="pageSize"
          empty-icon="mdi-history"
          empty-title="Belum ada riwayat"
          empty-description="Aktivasi, perpanjangan, dan upaya yang ditolak tercatat di sini."
          @update:page="(p: number) => { page = p; loadHistory(); }"
          @update:limit="(l: number) => { pageSize = l; page = 1; loadHistory(); }"
        >
          <template #cell:timestamp="{ item }"><span class="wp-muted">{{ formatDateTime(item.timestamp) }}</span></template>
          <template #cell:action="{ item }"><ToneChip :tone="HISTORY_ACTION[item.action] ?? { label: item.action, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }" /></template>
          <template #cell:summary="{ item }">{{ item.summary || '—' }}</template>
          <template #cell:actorName="{ item }"><span class="wp-muted">{{ item.actorName ?? 'Sistem' }}</span></template>
        </DataTable>
      </section>
    </template>
  </div>
</template>

<style scoped>
.edition-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 16px;
}

.edition-name {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--erp-text-primary);
  margin: 0;
}

.mono {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
  letter-spacing: 0;
}

.deployment dd {
  min-width: 0;
}

.deployment .mono {
  overflow-wrap: anywhere;
}
</style>
