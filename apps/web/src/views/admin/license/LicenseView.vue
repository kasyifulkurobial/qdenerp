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
  { id: 'all', label: 'All' },
  { id: 'LICENSE_ACTIVATED', label: 'Activation' },
  { id: 'LICENSE_RENEWED', label: 'Renewal' },
  { id: 'LICENSE_REPLACED', label: 'Replacement' },
  { id: 'LICENSE_ACTIVATION_REJECTED', label: 'Rejected' },
];
const historyColumns: DataTableColumn[] = [
  { key: 'timestamp', label: 'Time', width: '180px' },
  { key: 'action', label: 'Event', width: '140px' },
  { key: 'summary', label: 'Details' },
  { key: 'actorName', label: 'By', width: '200px' },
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

const openActivation = () => open('/admin/license/activate', 'License activation', 'mdi-key-outline', 'license-activate');

function daysText(days: number | null): string {
  if (days === null) return '';
  if (days > 0) return `${days} days left`;
  if (days === 0) return 'expires today';
  return `expired ${-days} days ago`;
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="License" subtitle="Edition and license of this installation. The server verifies the license offline, without an internet connection.">
      <template #actions>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-key-outline" @click="openActivation">
          {{ lic ? 'Update license' : 'Activate Enterprise license' }}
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
          No Enterprise license is installed. Every Community module can be used without limits on users or companies.
        </p>
        <dl class="wp-facts">
          <template v-if="lic">
            <div><dt>Organization</dt><dd>{{ lic.licensedOrganization }}</dd></div>
            <div><dt>License ID</dt><dd class="mono">{{ lic.licenseId }}</dd></div>
            <div><dt>Valid from</dt><dd>{{ formatDate(lic.validFrom) }}</dd></div>
            <div>
              <dt>Expires</dt>
              <dd>{{ formatDate(lic.expiresAt) }} <span class="wp-muted">({{ daysText(s.daysRemaining) }})</span></dd>
            </div>
            <div>
              <dt>Grace period</dt>
              <dd>{{ lic.gracePeriodDays ? `${lic.gracePeriodDays} days, until ${formatDate(lic.graceEndsAt)}` : 'None' }}</dd>
            </div>
            <div><dt>Activated</dt><dd>{{ formatDateTime(lic.activatedAt) }}<span v-if="lic.activatedBy" class="wp-muted"> by {{ lic.activatedBy }}</span></dd></div>
          </template>
          <div class="deployment">
            <dt>Deployment ID</dt>
            <dd class="d-flex align-center ga-1">
              <span class="mono">{{ s.deploymentId }}</span>
              <v-btn size="x-small" variant="text" :icon="copied ? 'mdi-check' : 'mdi-content-copy'" :aria-label="copied ? 'Copied' : 'Copy Deployment ID'" @click="copyDeploymentId" />
            </dd>
          </div>
          <div v-if="lic"><dt>Signing key</dt><dd class="mono">{{ lic.keyId }}</dd></div>
        </dl>
      </section>

      <section class="wp-card mb-4" aria-labelledby="entitlements-title">
        <h2 id="entitlements-title" class="wp-section-title">Enterprise entitlements</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Entitlement</th>
                <th>Code</th>
                <th>License</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in s.enterpriseModules" :key="m.id">
                <td class="wp-strong">{{ m.name }} module</td>
                <td class="mono">{{ m.id }}</td>
                <td><span :class="m.entitled ? 'wp-ok' : 'wp-muted'">{{ m.entitled ? 'Included' : 'Not included' }}</span></td>
                <td class="wp-muted">{{ m.installed ? 'Installed' : 'Not installed' }}{{ m.installed && !m.entitled ? ', data is kept' : '' }}</td>
              </tr>
              <tr v-for="f in s.enterpriseFeatures" :key="f.key">
                <td class="wp-strong">{{ f.name }} feature</td>
                <td class="mono">{{ f.key }}</td>
                <td><span :class="f.entitled ? 'wp-ok' : 'wp-muted'">{{ f.entitled ? 'Included' : 'Not included' }}</span></td>
                <td class="wp-muted">{{ f.description }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="accessibleModules.length" class="wp-hint mt-3">Modules available now: {{ accessibleModules.join(', ') }}.</p>
      </section>

      <section class="wp-card mb-4" aria-labelledby="usage-title">
        <h2 id="usage-title" class="wp-section-title">Usage limits</h2>
        <v-alert v-if="usage.error.value" type="error" variant="tonal" density="compact" class="mb-3">{{ usage.error.value }}</v-alert>
        <div v-if="usage.data.value" class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Resource</th>
                <th class="wp-num">Used</th>
                <th class="wp-num">Limit</th>
                <th class="wp-num">Remaining</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in usage.data.value.items" :key="u.key">
                <td class="wp-strong">{{ u.label }}</td>
                <td class="wp-num" :class="{ 'wp-negative': u.overLimit }">{{ u.used }}</td>
                <td class="wp-num">{{ u.limit ?? 'Unlimited' }}</td>
                <td class="wp-num">{{ u.remaining ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="wp-hint mt-3">
          {{ usage.data.value?.limitsApply
            ? 'Counted for the whole installation. Inactive users and companies are not counted. When a limit is reached, existing data stays usable; only adding or reactivating is refused.'
            : 'The Community edition does not limit the number of users and companies.' }}
        </p>
      </section>

      <section class="wp-card" aria-labelledby="history-title">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-3">
          <h2 id="history-title" class="wp-section-title mb-0">License history</h2>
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
          empty-title="No history yet"
          empty-description="Activations, renewals and rejected attempts are recorded here."
          @update:page="(p: number) => { page = p; loadHistory(); }"
          @update:limit="(l: number) => { pageSize = l; page = 1; loadHistory(); }"
        >
          <template #cell:timestamp="{ item }"><span class="wp-muted">{{ formatDateTime(item.timestamp) }}</span></template>
          <template #cell:action="{ item }"><ToneChip :tone="HISTORY_ACTION[item.action] ?? { label: item.action, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }" /></template>
          <template #cell:summary="{ item }">{{ item.summary || '—' }}</template>
          <template #cell:actorName="{ item }"><span class="wp-muted">{{ item.actorName ?? 'System' }}</span></template>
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
