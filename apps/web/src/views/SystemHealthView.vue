<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAppStore } from '@/stores/app';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import type { SystemHealthResponse } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import ToneChip from '@/components/common/ToneChip.vue';

const appStore = useAppStore();
const registryStore = useModuleRegistryStore();

const health = ref<SystemHealthResponse | null>(null);
const loading = ref(false);
const errorMsg = ref<string | null>(null);

async function refreshHealth() {
  loading.value = true;
  errorMsg.value = null;
  try {
    const res = await fetch(`${appStore.apiBaseUrl}/health`);
    if (res.ok) {
      health.value = await res.json();
    } else {
      errorMsg.value = `Server mengembalikan status ${res.status}: ${res.statusText}`;
    }
  } catch (err) {
    errorMsg.value = (err as Error).message || 'Gagal menghubungi server aplikasi';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  refreshHealth();
});

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'success' | 'warning' | 'error' | 'neutral'): Tone => ({
  label,
  color: kind === 'neutral' ? 'var(--erp-text-secondary)' : `var(--erp-status-${kind})`,
  bg: kind === 'neutral' ? 'var(--erp-disabled-bg)' : `var(--erp-status-${kind}-bg)`,
});

const serviceTone = computed<Tone>(() => {
  if (!health.value) return tone(errorMsg.value ? 'Tidak terhubung' : 'Memeriksa…', errorMsg.value ? 'error' : 'neutral');
  if (health.value.status === 'ok') return tone('Normal', 'success');
  if (health.value.status === 'degraded') return tone('Terganggu', 'warning');
  return tone('Tidak tersedia', 'error');
});

const databaseTone = computed<Tone | null>(() => {
  const status = health.value?.database?.status;
  if (!status) return null;
  if (status === 'connected') return tone('Terhubung', 'success');
  if (status === 'disconnected') return tone('Terputus', 'error');
  return tone('Galat', 'error');
});

const ENVIRONMENTS: Record<string, string> = { development: 'Pengembangan', production: 'Produksi', test: 'Pengujian', staging: 'Uji coba' };
const CATEGORIES: Record<string, string> = { core: 'Inti', sales: 'Penjualan', operations: 'Operasional', system: 'Sistem' };

function formatUptime(seconds: number) {
  const s = Math.floor(seconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return `${days} hari ${hours} jam`;
  if (hours) return `${hours} jam ${minutes} menit`;
  if (minutes) return `${minutes} menit`;
  return `${s} detik`;
}

const installedCount = computed(() => registryStore.modules.filter((m) => m.isInstalled).length);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Modul' },
  { key: 'category', label: 'Kategori', width: '140px' },
  { key: 'edition', label: 'Edisi', width: '130px' },
  { key: 'isInstalled', label: 'Status', width: '150px' },
  { key: 'defaultPath', label: 'Halaman awal', width: '200px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Status sistem" subtitle="Koneksi ke server aplikasi dan database, serta modul yang tersedia di workspace ini.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" :loading="loading" @click="refreshHealth">Periksa ulang</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="errorMsg" type="error" variant="tonal" density="compact" class="mb-4">
      {{ errorMsg }}. Pastikan server aplikasi di {{ appStore.apiBaseUrl }} sedang berjalan.
    </v-alert>

    <section class="wp-card mb-6">
      <dl class="wp-facts">
        <div>
          <dt>Server aplikasi</dt>
          <dd><ToneChip :tone="serviceTone" /></dd>
        </div>
        <div>
          <dt>Database</dt>
          <dd>
            <ToneChip v-if="databaseTone" :tone="databaseTone" />
            <span v-else class="empty">—</span>
            <span v-if="health?.database?.message" class="wp-muted d-block mt-1">{{ health.database.message }}</span>
          </dd>
        </div>
        <div>
          <dt>Waktu respons database</dt>
          <dd>{{ health?.database?.latencyMs != null ? `${health.database.latencyMs} ms` : '—' }}</dd>
        </div>
        <div>
          <dt>Aktif sejak dijalankan</dt>
          <dd>{{ health ? formatUptime(health.uptime) : '—' }}</dd>
        </div>
        <div>
          <dt>Versi</dt>
          <dd>{{ health?.version || '—' }}</dd>
        </div>
        <div>
          <dt>Lingkungan</dt>
          <dd>{{ health ? ENVIRONMENTS[health.environment] ?? health.environment : '—' }}</dd>
        </div>
        <div>
          <dt>Diperiksa pada</dt>
          <dd>{{ health ? new Date(health.timestamp).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'medium' }) : '—' }}</dd>
        </div>
      </dl>
    </section>

    <h2 class="wp-section-title">Modul</h2>
    <p class="wp-hint mb-3">{{ installedCount }} dari {{ registryStore.modules.length }} modul terpasang.</p>
    <DataTable
      :columns="columns"
      :rows="registryStore.modules"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-puzzle-outline"
      empty-title="Belum ada modul"
      empty-description="Daftar modul belum dimuat."
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:category="{ item }">{{ CATEGORIES[item.category] ?? item.category }}</template>
      <template #cell:edition="{ item }">{{ item.edition === 'enterprise' ? 'Enterprise' : 'Community' }}</template>
      <template #cell:isInstalled="{ item }">
        <ToneChip :tone="item.isInstalled ? tone('Terpasang', 'success') : tone('Belum dipasang', 'neutral')" />
      </template>
      <template #cell:defaultPath="{ item }"><span class="wp-muted">{{ item.defaultPath }}</span></template>
    </DataTable>
  </div>
</template>

<style scoped>
.empty {
  color: var(--erp-text-muted);
}
</style>
