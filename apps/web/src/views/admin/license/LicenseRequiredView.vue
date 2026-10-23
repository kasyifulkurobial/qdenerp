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
    ? { what: `Fitur ${feature.value.name}`, kind: 'hak fitur', code: feature.value.key }
    : { what: `Modul ${moduleName.value}`, kind: 'hak modul', code: moduleId.value },
);
const canSeeLicense = computed(() => auth.hasPermission('licensing.read'));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <section class="wp-card required" aria-labelledby="required-title">
      <v-icon icon="mdi-lock-outline" size="28" color="var(--erp-text-secondary)" class="mb-3" />
      <h1 id="required-title" class="required-title">{{ requirement.what }} memerlukan lisensi Enterprise</h1>
      <p class="wp-hint mb-4">
        Akses memerlukan {{ requirement.kind }} <span class="mono">{{ requirement.code }}</span> pada lisensi Enterprise yang aktif.
        Data yang sudah ada tetap tersimpan dan dapat digunakan kembali setelah lisensi mencakup hak ini.
      </p>
      <dl class="wp-facts mb-4">
        <div>
          <dt>Edisi saat ini</dt>
          <dd class="d-flex align-center ga-2">{{ license.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }} <ToneChip :tone="LICENSE_STATE[license.state]" /></dd>
        </div>
        <div><dt>Halaman yang dibuka</dt><dd class="mono wrap">{{ from }}</dd></div>
      </dl>
      <p v-if="!canSeeLicense" class="wp-hint mb-4">Hubungi administrator sistem untuk memasang atau memperpanjang lisensi.</p>
      <div class="d-flex flex-wrap ga-2">
        <v-btn v-if="canSeeLicense" color="primary" elevation="0" class="text-none" prepend-icon="mdi-license" @click="open('/admin/license', 'Lisensi', 'mdi-license', 'license')">
          Pengaturan Lisensi
        </v-btn>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-refresh" @click="router.push(from)">Coba Lagi</v-btn>
        <v-btn variant="text" class="text-none" @click="router.push('/')">Ke Beranda</v-btn>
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
