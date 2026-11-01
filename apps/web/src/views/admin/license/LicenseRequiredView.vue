<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { LICENSED_FEATURE_CATALOG } from '@nusa-erp/core-manifest';
import ToneChip from '@/components/common/ToneChip.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { LICENSE_STATE } from '@/features/licensing/licensing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const license = useLicenseStore();
const registry = useModuleRegistryStore();
const open = useTabNavigation('workspace');
onMounted(() => license.load(true));

const moduleId = computed(() => (typeof route.query.module === 'string' ? route.query.module : ''));
const featureKey = computed(() => (typeof route.query.feature === 'string' ? route.query.feature : ''));
// Only same-app paths are followed back
const from = computed(() => (typeof route.query.from === 'string' && route.query.from.startsWith('/') && !route.query.from.startsWith('//') ? route.query.from : '/'));

const feature = computed(() => LICENSED_FEATURE_CATALOG.find((f) => f.key === featureKey.value));
const moduleName = computed(() => registry.getModuleById(moduleId.value || feature.value?.moduleId || '')?.name ?? moduleId.value);
const requirement = computed(() =>
  feature.value
    ? { what: `The ${feature.value.name} feature`, kind: 'the feature entitlement', code: feature.value.key }
    : { what: `The ${moduleName.value} module`, kind: 'the module entitlement', code: moduleId.value },
);
const canSeeLicense = computed(() => auth.hasPermission('licensing.read'));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <section class="wp-card required" aria-labelledby="required-title">
      <v-icon icon="mdi-lock-outline" size="28" color="var(--erp-text-secondary)" class="mb-3" />
      <h1 id="required-title" class="required-title">{{ requirement.what }} requires an Enterprise license</h1>
      <p class="wp-hint mb-4">
        Access requires {{ requirement.kind }} <span class="mono">{{ requirement.code }}</span> on an active Enterprise license.
        Existing data is kept and can be used again once the license includes this entitlement.
      </p>
      <dl class="wp-facts mb-4">
        <div>
          <dt>Current edition</dt>
          <dd class="d-flex align-center ga-2">{{ license.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }} <ToneChip :tone="LICENSE_STATE[license.state]" /></dd>
        </div>
        <div><dt>Requested page</dt><dd class="mono wrap">{{ from }}</dd></div>
      </dl>
      <p v-if="!canSeeLicense" class="wp-hint mb-4">Contact your system administrator to install or renew the license.</p>
      <div class="d-flex flex-wrap ga-2">
        <v-btn v-if="canSeeLicense" color="primary" elevation="0" class="text-none" prepend-icon="mdi-license" @click="open('/admin/license', 'License', 'mdi-license', 'license')">
          License settings
        </v-btn>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" @click="router.push(from)">Try again</v-btn>
        <v-btn variant="text" class="text-none" @click="router.push('/')">Go to Home</v-btn>
      </div>
    </section>
  </div>
</template>

<style scoped>
.required {
  max-width: 720px;
}

.required-title {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--erp-text-primary);
  margin: 0 0 8px;
}

.mono {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
}

.wrap {
  overflow-wrap: anywhere;
}
</style>
