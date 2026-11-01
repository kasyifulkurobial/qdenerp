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
      errorMsg.value = `The server returned status ${res.status}: ${res.statusText}`;
    }
  } catch (err) {
    errorMsg.value = (err as Error).message || 'Could not reach the application server';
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
  if (!health.value) return tone(errorMsg.value ? 'Not connected' : 'Checking…', errorMsg.value ? 'error' : 'neutral');
  if (health.value.status === 'ok') return tone('Normal', 'success');
  if (health.value.status === 'degraded') return tone('Degraded', 'warning');
  return tone('Unavailable', 'error');
});

const databaseTone = computed<Tone | null>(() => {
  const status = health.value?.database?.status;
  if (!status) return null;
  if (status === 'connected') return tone('Connected', 'success');
  if (status === 'disconnected') return tone('Disconnected', 'error');
  return tone('Error', 'error');
});

const ENVIRONMENTS: Record<string, string> = { development: 'Development', production: 'Production', test: 'Test', staging: 'Staging' };
const CATEGORIES: Record<string, string> = { core: 'Core', sales: 'Sales', supply_chain: 'Supply chain', operations: 'Operations', finance: 'Finance', system: 'System' };

function formatUptime(seconds: number) {
  const s = Math.floor(seconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return `${days} d ${hours} h`;
  if (hours) return `${hours} h ${minutes} min`;
  if (minutes) return `${minutes} min`;
  return `${s} s`;
}

const installedCount = computed(() => registryStore.modules.filter((m) => m.isInstalled).length);

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Module' },
  { key: 'category', label: 'Category', width: '140px' },
  { key: 'edition', label: 'Edition', width: '130px' },
  { key: 'isInstalled', label: 'Status', width: '150px' },
  { key: 'defaultPath', label: 'Start page', width: '200px' },
];
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="System status" subtitle="Connection to the application server and database, and the modules available in this workspace.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" :loading="loading" @click="refreshHealth">Check again</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="errorMsg" type="error" variant="tonal" density="compact" class="mb-4">
      {{ errorMsg }}. Make sure the application server at {{ appStore.apiBaseUrl }} is running.
    </v-alert>

    <section class="wp-card mb-6">
      <dl class="wp-facts">
        <div>
          <dt>Application server</dt>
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
          <dt>Database response time</dt>
          <dd>{{ health?.database?.latencyMs != null ? `${health.database.latencyMs} ms` : '—' }}</dd>
        </div>
        <div>
          <dt>Uptime</dt>
          <dd>{{ health ? formatUptime(health.uptime) : '—' }}</dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>{{ health?.version || '—' }}</dd>
        </div>
        <div>
          <dt>Environment</dt>
          <dd>{{ health ? ENVIRONMENTS[health.environment] ?? health.environment : '—' }}</dd>
        </div>
        <div>
          <dt>Checked at</dt>
          <dd>{{ health ? new Date(health.timestamp).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' }) : '—' }}</dd>
        </div>
      </dl>
    </section>

    <h2 class="wp-section-title">Modules</h2>
    <p class="wp-hint mb-3">{{ installedCount }} of {{ registryStore.modules.length }} modules installed.</p>
    <DataTable
      :columns="columns"
      :rows="registryStore.modules"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-puzzle-outline"
      empty-title="No modules yet"
      empty-description="The module list has not loaded yet."
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:category="{ item }">{{ CATEGORIES[item.category] ?? item.category }}</template>
      <template #cell:edition="{ item }">{{ item.edition === 'enterprise' ? 'Enterprise' : 'Community' }}</template>
      <template #cell:isInstalled="{ item }">
        <ToneChip :tone="item.isInstalled ? tone('Installed', 'success') : tone('Not installed', 'neutral')" />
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
